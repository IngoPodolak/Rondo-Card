"""Schedules for heating, shades and lights.

A plan belongs to a room or a single device. Each weekday has a list of points, a point is
a clock time or a time relative to the sun, plus a value that holds until the next point.
Everything runs here, so the browser may be closed and a restart is caught up.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import date, datetime, time, timedelta
import logging
from typing import Any

import voluptuous as vol

from homeassistant.const import ATTR_ENTITY_ID, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import CALLBACK_TYPE, Context, Event, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import (
    EventStateChangedData,
    async_call_later,
    async_track_point_in_utc_time,
    async_track_state_change_event,
)
from homeassistant.helpers.sun import get_astral_event_date
from homeassistant.util import dt as dt_util

from .const import SIGNAL

_LOGGER = logging.getLogger(__name__)
DOMAINS = {"heat": ("climate", "water_heater"), "cover": ("cover",), "light": ("light",)}
GONE = (STATE_UNAVAILABLE, STATE_UNKNOWN)
ENTRANCE = ("garage", "gate", "door")
SETTLE = 300  # A condition has to hold this long before heating reacts to it
LATE = timedelta(hours=2)
HOUSE = {"offset": 0.0, "mode": "home", "temps": {"away": 18.0, "night": 17.0, "holiday": 16.0}}


def _one_time(point: dict[str, Any]) -> dict[str, Any]:
    if ("t" in point) == ("sun" in point):
        raise vol.Invalid("a point needs either a clock time or the sun")
    return point


POINT = vol.All(
    vol.Schema(
        {
            vol.Optional("t"): vol.All(vol.Coerce(int), vol.Range(min=0, max=1439)),
            vol.Optional("sun"): vol.In(["rise", "set"]),
            vol.Optional("o"): vol.All(vol.Coerce(int), vol.Range(min=-360, max=360)),
            vol.Required("v"): vol.Any("off", vol.All(vol.Coerce(float), vol.Range(min=0, max=100))),
            vol.Optional("tilt"): vol.All(vol.Coerce(int), vol.Range(min=0, max=100)),
            vol.Optional("fan"): vol.All(str, vol.Length(max=40)),
        }
    ),
    _one_time,
)


def _plan(plan: dict[str, Any]) -> dict[str, Any]:
    days = [day for program in plan["programs"] for day in program["days"]]
    if len(days) != len(set(days)):
        raise vol.Invalid("a weekday belongs to two programs")
    if any(entity.split(".")[0] not in DOMAINS[plan["kind"]] for entity in plan["entities"]):
        raise vol.Invalid("a device does not fit this kind of schedule")
    return plan


PLAN = vol.All(
    vol.Schema(
        {
            vol.Required("id"): vol.All(str, vol.Length(min=3, max=200)),
            vol.Required("kind"): vol.In(list(DOMAINS)),
            vol.Optional("area"): str,
            vol.Required("entities"): vol.All(cv.entity_ids, vol.Length(min=1, max=50)),
            vol.Optional("enabled", default=True): bool,
            vol.Required("programs"): vol.All(
                [
                    vol.Schema(
                        {
                            vol.Required("days"): [vol.All(int, vol.Range(min=0, max=6))],
                            vol.Required("points"): vol.All([POINT], vol.Length(min=1, max=24)),
                        }
                    )
                ],
                vol.Length(min=1, max=7),
            ),
            vol.Optional("conditions"): [
                vol.Schema(
                    {
                        vol.Required("entity"): cv.entity_id,
                        vol.Optional("above"): vol.Coerce(float),
                        vol.Optional("below"): vol.Coerce(float),
                        vol.Optional("state"): str,
                        vol.Optional("attribute"): str,
                    }
                )
            ],
            vol.Optional("windows"): cv.entity_ids,
        }
    ),
    _plan,
)


class Plans:
    """Run all schedules."""

    def __init__(
        self,
        hass: HomeAssistant,
        data: dict[str, dict[str, Any]],
        run: dict[str, dict[str, Any]],
        house: dict[str, Any],
        save: CALLBACK_TYPE,
    ) -> None:
        """Set up without starting."""
        self.hass = hass
        self.data = data
        self.run = run
        self.house = house
        self._save = save
        self._timers: dict[str, CALLBACK_TYPE] = {}
        self._settle: dict[str, CALLBACK_TYPE] = {}
        self._watch: CALLBACK_TYPE | None = None
        self._ours: dict[str, float] = {}
        self._started = False
        self.context: Callable[[], Context] = Context

    # ---------- When ----------
    def _weekday(self, day: date) -> int:
        """Return the weekday. A public holiday counts as Sunday if a workday sensor knows about it today."""
        if day.weekday() < 5 and day == dt_util.now().date():
            for state in self.hass.states.async_all("binary_sensor"):
                if state.entity_id.startswith("binary_sensor.workday") and state.state == "off":
                    return 6
        return day.weekday()

    def events(self, plan: dict[str, Any], day: date) -> list[tuple[datetime, dict[str, Any]]]:
        """Return the points of one day in order of time."""
        weekday = self._weekday(day)
        points = next((p["points"] for p in plan["programs"] if weekday in p["days"]), [])
        out: list[tuple[datetime, dict[str, Any]]] = []
        for point in points:
            if "t" in point:
                at = datetime.combine(day, time(point["t"] // 60, point["t"] % 60), dt_util.get_default_time_zone())
            else:
                sun = get_astral_event_date(self.hass, "sunrise" if point["sun"] == "rise" else "sunset", day)
                if sun is None:
                    continue
                at = sun + timedelta(minutes=point.get("o", 0))
            out.append((dt_util.as_utc(at), point))
        return sorted(out, key=lambda event: event[0])

    def current(self, plan: dict[str, Any], now: datetime) -> tuple[datetime, dict[str, Any]] | None:
        """Return the point that holds now."""
        today = dt_util.as_local(now).date()
        for back in range(8):
            past = [event for event in self.events(plan, today - timedelta(days=back)) if event[0] <= now]
            if past:
                return past[-1]
        return None

    def next(self, plan: dict[str, Any], now: datetime) -> tuple[datetime, dict[str, Any]] | None:
        """Return the next point."""
        today = dt_util.as_local(now).date()
        for ahead in range(-1, 9):
            for event in self.events(plan, today + timedelta(days=ahead)):
                if event[0] > now:
                    return event
        return None

    # ---------- Life ----------
    @callback
    def start(self) -> None:
        """Start, and catch up what a restart has missed."""
        self._started = True
        now = dt_util.utcnow()
        for plan_id, plan in self.data.items():
            event = self.current(plan, now) if self._active(plan_id) else None
            if event and event[0].isoformat() != self.run.get(plan_id, {}).get("applied") and (
                plan["kind"] == "heat" or now - event[0] < LATE
            ):
                self._go(plan_id, event)
            self._arm(plan_id)
        self._observe()

    @callback
    def stop(self) -> None:
        """Stop all timers."""
        for timers in (self._timers, self._settle):
            for cancel in timers.values():
                cancel()
            timers.clear()
        if self._watch:
            self._watch()
            self._watch = None
        self._started = False

    def _active(self, plan_id: str) -> bool:
        if not self.data[plan_id]["enabled"]:
            return False
        pause = dt_util.parse_datetime(self.run.get(plan_id, {}).get("pause") or "")
        return pause is None or pause <= dt_util.utcnow()

    @callback
    def _arm(self, plan_id: str) -> None:
        if cancel := self._timers.pop(plan_id, None):
            cancel()
        plan = self.data.get(plan_id)
        if not self._started or plan is None or not plan["enabled"]:
            return
        now = dt_util.utcnow()
        event = self.next(plan, now)
        pause = dt_util.parse_datetime(self.run.get(plan_id, {}).get("pause") or "")
        resume = pause is not None and pause > now and (event is None or pause <= event[0])
        if event is None and not resume:
            return
        at = pause if resume else event[0]

        @callback
        def _fire(_now: datetime) -> None:
            self._timers.pop(plan_id, None)
            if plan_id not in self.data:
                return
            if resume:
                self.run[plan_id].pop("pause", None)
                # Shades and lights wait for their next point, a room should be warm again
                held = self.current(self.data[plan_id], dt_util.utcnow())
                if held and self.data[plan_id]["kind"] == "heat":
                    self._go(plan_id, held)
            elif self._active(plan_id):
                self._go(plan_id, event)
            self._arm(plan_id)
            self.changed()

        self._timers[plan_id] = async_track_point_in_utc_time(self.hass, _fire, at)

    @callback
    def changed(self) -> None:
        """Store and tell the cards."""
        self._save()
        async_dispatcher_send(self.hass, SIGNAL)

    # ---------- Changes ----------
    @callback
    def put(self, plans: list[dict[str, Any]], remove: list[str]) -> None:
        """Save plans that were edited."""
        for plan_id in remove:
            self.data.pop(plan_id, None)
            self.run.pop(plan_id, None)
            self._arm(plan_id)
        for plan in plans:
            before = self.data.get(plan["id"])
            self.data[plan["id"]] = plan
            self._renew(plan["id"], before is None or before != plan)
        self._observe()
        self.changed()

    @callback
    def set_state(self, plan_id: str, enabled: bool | None = None, pause: str | None | object = ...) -> None:
        """Switch a plan on or off, or let it rest for a while."""
        if plan_id not in self.data:
            raise HomeAssistantError("Unknown schedule")
        if enabled is not None:
            self.data[plan_id] = {**self.data[plan_id], "enabled": enabled}
            self.run.setdefault(plan_id, {}).pop("pause", None)
        if pause is not ...:
            run = self.run.setdefault(plan_id, {})
            run.pop("pause", None)
            if pause:
                run["pause"] = pause
        self._renew(plan_id, True)
        self._observe()
        self.changed()

    @callback
    def _renew(self, plan_id: str, touched: bool) -> None:
        plan = self.data[plan_id]
        event = self.current(plan, dt_util.utcnow())
        if touched and event and self._active(plan_id):
            if plan["kind"] == "heat":
                self._go(plan_id, event)
            else:
                # A new plan for shades must not move anything before its next point
                self.run.setdefault(plan_id, {})["applied"] = event[0].isoformat()
        self._arm(plan_id)

    @callback
    def set_house(self, change: dict[str, Any]) -> None:
        """Change what holds for the whole house."""
        self.house.update(change)
        self._again(lambda plan: plan["kind"] == "heat")
        self.changed()

    @callback
    def _again(self, wanted: Callable[[dict[str, Any]], bool]) -> None:
        for plan_id, plan in self.data.items():
            if wanted(plan) and self._active(plan_id) and (event := self.current(plan, dt_util.utcnow())):
                self._go(plan_id, event)

    # ---------- Conditions ----------
    def _met(self, plan: dict[str, Any]) -> bool:
        """Check the conditions. A missing reading never blocks."""
        for cond in plan.get("conditions", []):
            state = self.hass.states.get(cond["entity"])
            if state is None or state.state in GONE:
                continue
            value = state.attributes.get(cond["attribute"]) if "attribute" in cond else state.state
            if "state" in cond and str(value) != cond["state"]:
                return False
            if "above" in cond or "below" in cond:
                try:
                    number = float(value)  # type: ignore[arg-type]
                except (TypeError, ValueError):
                    continue
                if number <= cond.get("above", float("-inf")) or number >= cond.get("below", float("inf")):
                    return False
        return True

    def _open(self, plan: dict[str, Any]) -> bool:
        return any((s := self.hass.states.get(w)) is not None and s.state in ("on", "open") for w in plan.get("windows", []))

    def temperature(self, value: float) -> float:
        """Return the target including what holds for the whole house."""
        if (mode := self.house["mode"]) != "home":
            return float(self.house["temps"][mode])
        return value + self.house["offset"]

    def blocked(self, plan_id: str) -> str | None:
        """Say why a plan does nothing right now."""
        plan, run = self.data[plan_id], self.run.get(plan_id, {})
        if not plan["enabled"]:
            return "off"
        if not self._active(plan_id):
            return "pause"
        if run.get("manual"):
            return "manual"
        if run.get("window"):
            return "window"
        return None if self._met(plan) else "condition"

    # ---------- What ----------
    @callback
    def _go(self, plan_id: str, event: tuple[datetime, dict[str, Any]]) -> None:
        self.hass.async_create_task(self._apply(plan_id, event), f"rondo plan {plan_id}")

    async def _apply(self, plan_id: str, event: tuple[datetime, dict[str, Any]]) -> None:
        plan = self.data.get(plan_id)
        if plan is None:
            return
        run = self.run.setdefault(plan_id, {})
        run["applied"] = event[0].isoformat()
        run.pop("window", None)
        point, met = event[1], self._met(plan)
        if plan["kind"] == "heat":
            run["met"] = met
            self._thaw(run, event[0])
        elif not met:
            self.changed()
            return
        # A device with a plan of its own does not follow the plan of its room
        own = {e for i, p in self.data.items() if i != plan_id and p["enabled"] and "area" not in p for e in p["entities"]}
        for entity_id in plan["entities"]:
            if "area" in plan and entity_id in own:
                continue
            state = self.hass.states.get(entity_id)
            if state is None or state.state in GONE:
                if entity_id not in run.setdefault("missed", []):
                    run["missed"].append(entity_id)
                continue
            try:
                await getattr(self, f"_{plan['kind']}")(plan, run, entity_id, point, met)
            except (HomeAssistantError, ValueError, vol.Invalid) as err:
                _LOGGER.warning("Schedule for %s could not be carried out: %s", entity_id, err)
        self.changed()

    async def _call(self, domain: str, service: str, entity_id: str, **data: Any) -> None:
        self._ours[entity_id] = self.hass.loop.time()
        await self.hass.services.async_call(
            domain, service, {ATTR_ENTITY_ID: entity_id, **data}, blocking=True, context=self.context()
        )

    @staticmethod
    def _thaw(run: dict[str, Any], at: datetime) -> None:
        """Heating that somebody switched off by hand stays off until the next morning."""
        local = dt_util.as_local(at)
        for entity_id, since in list(run.get("manual", {}).items()):
            day = dt_util.as_local(dt_util.parse_datetime(since) or at)
            morning = (day.date() if day.hour < 4 else day.date() + timedelta(days=1))
            if local >= datetime.combine(morning, time(4), local.tzinfo):
                del run["manual"][entity_id]

    async def _heat(self, plan: dict[str, Any], run: dict[str, Any], entity_id: str, point: dict[str, Any], met: bool) -> None:
        state = self.hass.states.get(entity_id)
        assert state is not None
        if entity_id in run.get("manual", {}):
            return
        domain, modes = entity_id.split(".")[0], state.attributes.get("hvac_modes") or []
        if point["v"] == "off" or not met:
            if state.state != "off":
                run.setdefault("mode", {})[entity_id] = state.state
                if domain != "climate":
                    await self._call(domain, "turn_off", entity_id)
                elif "off" in modes:
                    await self._call(domain, "set_hvac_mode", entity_id, hvac_mode="off")
                else:
                    await self._call(domain, "set_temperature", entity_id, temperature=state.attributes.get("min_temp", 7))
            return
        if state.state == "off":
            if domain == "climate":
                mode = run.get("mode", {}).get(entity_id)
                if mode not in modes:
                    mode = next((m for m in ("heat", "heat_cool", "auto", *modes) if m in modes and m != "off"), None)
                if mode:
                    await self._call(domain, "set_hvac_mode", entity_id, hvac_mode=mode)
            else:
                await self._call(domain, "turn_on", entity_id)
        low, high = state.attributes.get("min_temp", 7), state.attributes.get("max_temp", 95)
        target = min(high, max(low, self.temperature(float(point["v"]))))
        if state.state == "off" or state.attributes.get("temperature") != target:
            await self._call(domain, "set_temperature", entity_id, temperature=target)
        fan = point.get("fan")
        if fan and fan in (state.attributes.get("fan_modes") or []) and state.attributes.get("fan_mode") != fan:
            await self._call(domain, "set_fan_mode", entity_id, fan_mode=fan)

    async def _cover(self, plan: dict[str, Any], run: dict[str, Any], entity_id: str, point: dict[str, Any], met: bool) -> None:
        state = self.hass.states.get(entity_id)
        assert state is not None
        if state.attributes.get("device_class") in ENTRANCE:
            return
        value = 0 if point["v"] == "off" else round(point["v"])
        position, features = state.attributes.get("current_position"), state.attributes.get("supported_features", 0)
        # Nobody gets locked out: an open door or window keeps the shade up until it is closed
        if self._open(plan) and value < (position if position is not None else 100):
            run["window"] = True
            return
        if value >= 98 or (not features & 4 and value >= 50):
            await self._call("cover", "open_cover", entity_id)
        elif value <= 2 or not features & 4:
            await self._call("cover", "close_cover", entity_id)
        else:
            await self._call("cover", "set_cover_position", entity_id, position=value)
        if "tilt" in point and features & 128:
            self.hass.async_create_background_task(self._tilt(entity_id, point["tilt"]), f"rondo tilt {entity_id}")

    async def _tilt(self, entity_id: str, tilt: int) -> None:
        """Turn the slats once the blind has arrived."""
        await asyncio.sleep(4)
        for _ in range(60):
            state = self.hass.states.get(entity_id)
            if state is None or state.state not in ("opening", "closing"):
                break
            await asyncio.sleep(2)
        await self._call("cover", "set_cover_tilt_position", entity_id, tilt_position=tilt)

    async def _light(self, plan: dict[str, Any], run: dict[str, Any], entity_id: str, point: dict[str, Any], met: bool) -> None:
        state = self.hass.states.get(entity_id)
        assert state is not None
        value = 0 if point["v"] == "off" else round(point["v"])
        if value < 1:
            await self._call("light", "turn_off", entity_id)
        elif any(mode != "onoff" for mode in state.attributes.get("supported_color_modes") or []):
            await self._call("light", "turn_on", entity_id, brightness_pct=value)
        else:
            await self._call("light", "turn_on", entity_id)

    # ---------- Reacting to the house ----------
    @callback
    def _observe(self) -> None:
        if self._watch:
            self._watch()
            self._watch = None
        ids = {
            entity
            for plan in self.data.values()
            if plan["enabled"]
            for entity in (*plan["entities"], *plan.get("windows", []), *(c["entity"] for c in plan.get("conditions", [])))
        }
        if ids and self._started:
            self._watch = async_track_state_change_event(self.hass, list(ids), self._seen)

    @callback
    def _seen(self, event: Event[EventStateChangedData]) -> None:
        entity_id, old, new = event.data["entity_id"], event.data["old_state"], event.data["new_state"]
        if new is None:
            return
        for plan_id, plan in list(self.data.items()):
            if not self._active(plan_id):
                continue
            run = self.run.setdefault(plan_id, {})
            if entity_id in plan["entities"]:
                self._device(plan_id, plan, run, entity_id, old.state if old else None, new.state)
            if entity_id in plan.get("windows", []) and run.get("window") and not self._open(plan):
                if held := self.current(plan, dt_util.utcnow()):
                    self._go(plan_id, held)
            if any(cond["entity"] == entity_id for cond in plan.get("conditions", [])) and plan["kind"] == "heat":
                if self._met(plan) == run.get("met", True):
                    if cancel := self._settle.pop(plan_id, None):
                        cancel()
                elif plan_id not in self._settle:
                    self._settle[plan_id] = async_call_later(self.hass, SETTLE, self._settled(plan_id))

    def _settled(self, plan_id: str) -> Callable[[datetime], None]:
        @callback
        def _run(_now: datetime) -> None:
            self._settle.pop(plan_id, None)
            if plan_id in self.data and self._active(plan_id) and (held := self.current(self.data[plan_id], dt_util.utcnow())):
                self._go(plan_id, held)

        return _run

    @callback
    def _device(self, plan_id: str, plan: dict[str, Any], run: dict[str, Any], entity_id: str, old: str | None, new: str) -> None:
        if new in GONE:
            return
        if entity_id in run.get("missed", []):
            run["missed"].remove(entity_id)
            held = self.current(plan, dt_util.utcnow())
            if held and (plan["kind"] == "heat" or dt_util.utcnow() - held[0] < LATE):
                self._go(plan_id, held)
            return
        if plan["kind"] != "heat" or old in (None, *GONE):
            return
        ours = self.hass.loop.time() - self._ours.get(entity_id, -999) < 30
        if new == "off" and old != "off" and not ours:
            run.setdefault("manual", {})[entity_id] = dt_util.utcnow().isoformat()
            run.setdefault("mode", {})[entity_id] = old
            self.changed()
        elif new != "off" and entity_id in run.get("manual", {}):
            del run["manual"][entity_id]
            self.changed()

    # ---------- For the cards ----------
    @callback
    def content(self) -> dict[str, Any]:
        """Return every plan with what it does now and next."""
        now, out = dt_util.utcnow(), {}
        for plan_id, plan in self.data.items():
            held, coming = self.current(plan, now), self.next(plan, now)
            out[plan_id] = {
                **plan,
                "state": {
                    "now": held[1]["v"] if held else None,
                    "next": {"at": coming[0].isoformat(), "v": coming[1]["v"]} if coming else None,
                    "pause": self.run.get(plan_id, {}).get("pause"),
                    "blocked": self.blocked(plan_id),
                },
            }
        return out

    @callback
    def sun(self) -> dict[str, int]:
        """Return today's sunrise and sunset as minutes of the day."""
        out, today = {}, dt_util.now().date()
        for key, name in (("rise", "sunrise"), ("set", "sunset")):
            if at := get_astral_event_date(self.hass, name, today):
                local = dt_util.as_local(at)
                out[key] = local.hour * 60 + local.minute
        return out
