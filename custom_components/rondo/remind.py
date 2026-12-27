"""Reminders: ready-made ones to switch on, plus own ones.

Everything is worked out here, so a reminder that is answered on one screen disappears on all.
Each reminder that applies has a key that names the occasion. What was answered is kept by key,
the next occasion has another key and comes up again.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import date, datetime, time, timedelta
import logging
import re
from typing import Any

import voluptuous as vol

from homeassistant.const import STATE_ON, STATE_UNAVAILABLE, STATE_UNKNOWN, EntityCategory
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, State, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import (
    area_registry as ar,
    config_validation as cv,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import (
    EventStateChangedData,
    async_track_state_change_event,
    async_track_utc_time_change,
)
from homeassistant.util import dt as dt_util

from .const import SIGNAL

_LOGGER = logging.getLogger(__name__)
GONE = (STATE_UNAVAILABLE, STATE_UNKNOWN)
READY = {"finished", "finish", "programfinished", "completed", "complete", "done", "end"}
BUSY = {"run", "running", "inuse", "printing", "washing", "drying", "cooking"}
# Appliances somebody has to empty. A hob or a coffee maker is finished all the time.
IGNORE = re.compile(r"hob|kochfeld|cooktop|coffee|kaffee|drawer|schublade|hood|abzug", re.I)
KINDS = [
    ("dish", re.compile(r"dish.?wash|geschirr|spülm|spuelm", re.I), "mdi:dishwasher", ("Geschirrspüler ausräumen", "Empty the dishwasher")),
    ("dry", re.compile(r"dryer|trockner", re.I), "mdi:tumble-dryer", ("Trockner ausräumen", "Empty the dryer")),
    ("wash", re.compile(r"wash|wasch", re.I), "mdi:washing-machine", ("Waschmaschine ausräumen", "Empty the washing machine")),
    ("oven", re.compile(r"oven|ofen", re.I), "mdi:stove", ("Backofen ist fertig", "The oven is finished")),
    ("print", re.compile(r"print|druck", re.I), "mdi:printer-3d", ("3D-Druck ist fertig", "The 3D print is finished")),
]
WASTE = re.compile(r"abfall|abfuhr|müll|muell|waste|garbage|trash|bin.?collection", re.I)
PANE = re.compile(r"window|fenster|sunroof|sun_roof|schiebedach|verdeck|cabrio|convertible", re.I)
AJAR = {"open", "opened", "offen", "ajar", "intermediate", "partiallyopen"}
WET = {"rainy", "pouring", "lightning-rainy", "snowy-rainy", "hail"}
VIN = re.compile(r"^[A-HJ-NPR-Z0-9]{17}$")
SEEN = timedelta(minutes=5)
FRESH = timedelta(minutes=5)

SUGGESTED: dict[str, dict[str, Any]] = {
    "trash": {"when": "eve", "time": "18:00"},
    "rain": {"lead": 15},
    "done": {},
    "event": {"lead": 30},
    "open": {"minutes": 20, "below": 10.0},
    "battery": {"below": 15.0, "time": "18:00"},
}
COMMON: dict[str, Any] = {"enabled": False, "panel": True, "phone": True, "push": [], "again": "stay", "quiet": ["22:00", "07:00"], "hide": []}


def _clock(value: Any) -> str:
    return cv.time(value).strftime("%H:%M")


def _whole(config: dict[str, Any]) -> dict[str, Any]:
    if config["id"].startswith("own_"):
        if not config.get("title") or ("entity" not in config if config.get("mode") == "state" else "time" not in config):
            raise vol.Invalid("an own reminder needs a text and a time or a device")
    elif config["id"] not in SUGGESTED:
        raise vol.Invalid("unknown reminder")
    return config


REMINDER = vol.All(
    vol.Schema(
        {
            vol.Required("id"): vol.All(str, vol.Match(r"^[a-z0-9_]{3,40}$")),
            vol.Optional("enabled"): bool,
            vol.Optional("panel"): bool,
            vol.Optional("phone"): bool,
            vol.Optional("push"): vol.All([vol.Match(r"^mobile_app_[a-z0-9_]+$")], vol.Length(max=20)),
            vol.Optional("again"): vol.In(["stay", "hour", "once"]),
            vol.Optional("quiet"): vol.Any(None, vol.All([_clock], vol.Length(min=2, max=2))),
            vol.Optional("hide"): vol.All(cv.entity_ids, vol.Length(max=500)),
            vol.Optional("when"): vol.In(["eve", "morning"]),
            vol.Optional("time"): _clock,
            vol.Optional("lead"): vol.All(vol.Coerce(int), vol.Range(min=0, max=1440)),
            vol.Optional("minutes"): vol.All(vol.Coerce(int), vol.Range(min=0, max=1440)),
            vol.Optional("below"): vol.All(vol.Coerce(float), vol.Range(min=-50, max=120)),
            vol.Optional("title"): vol.All(str, vol.Length(min=1, max=120)),
            vol.Optional("mode"): vol.In(["time", "state"]),
            vol.Optional("days"): vol.All([vol.All(int, vol.Range(min=0, max=6))], vol.Length(max=7)),
            vol.Optional("entity"): cv.entity_id,
            vol.Optional("state"): vol.All(str, vol.Length(min=1, max=100)),
        }
    ),
    _whole,
)


def word(state: str) -> str:
    """Return a state in one spelling, whatever the integration calls it."""
    return re.sub(r"[^a-z]", "", state.rsplit(".", 1)[-1].lower())


def pickups(state: State) -> list[date]:
    """Read the dates of a waste sensor. Integrations store them in different places."""
    attrs = state.attributes
    found: list[Any] = []
    for name in ("termine", "dates", "upcoming"):
        if isinstance(attrs.get(name), list):
            found += [x.get("date") if isinstance(x, dict) else x for x in attrs[name]]
    found += [attrs.get("datum"), attrs.get("date"), state.state]
    found += [key for key in attrs if isinstance(key, str) and re.match(r"^\d{4}-\d\d-\d\d$", key)]
    days = {d for x in found if (d := x if type(x) is date else dt_util.parse_date(str(x)[:10]) if x else None)}
    return sorted(days)


def join(names: list[str], end: str) -> str:
    """Return "a, b und c"."""
    names = list(dict.fromkeys(names))
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} {end} {names[-1]}"


class Reminders:
    """Decides which reminders are due."""

    def __init__(self, hass: HomeAssistant, save: Callable[[], None]) -> None:
        """Set up empty."""
        self.hass, self.save = hass, save
        self.data: dict[str, dict[str, Any]] = {}
        self.run: dict[str, dict[str, Any]] = {}
        self.active: list[dict[str, Any]] = []
        self._unsub: list[CALLBACK_TYPE] = []
        self._track: CALLBACK_TYPE | None = None
        self._watched: set[str] = set()
        self._doors: dict[str, set[str]] = {}
        self._busy = asyncio.Lock()
        self._again = False
        self._sources: tuple[datetime, dict[str, dict[str, str]]] | None = None
        self._events: dict[str, tuple[datetime, list[dict[str, Any]]]] = {}
        self._rain: tuple[datetime, list[dict[str, Any]]] | None = None

    # ---------- Settings ----------
    def config(self, rid: str) -> dict[str, Any]:
        """Return a reminder with all defaults."""
        return {**COMMON, **SUGGESTED.get(rid, {}), **self.data.get(rid, {}), "id": rid}

    @property
    def all(self) -> list[dict[str, Any]]:
        """Return the suggestions first, own ones after them."""
        return [self.config(rid) for rid in [*SUGGESTED, *(r for r in self.data if r not in SUGGESTED)]]

    @callback
    def put(self, config: dict[str, Any]) -> None:
        """Change a reminder."""
        self.data[config["id"]] = {**self.data.get(config["id"], {}), **{k: v for k, v in config.items() if k != "id"}}
        self._changed()

    @callback
    def drop(self, rid: str) -> None:
        """Delete an own reminder, a suggestion goes back to its defaults."""
        self.data.pop(rid, None)
        self._changed()

    @callback
    def _changed(self) -> None:
        self._sources = None
        self.save()
        async_dispatcher_send(self.hass, SIGNAL)
        self.soon()

    # ---------- Life ----------
    @callback
    def start(self) -> None:
        """Begin once the devices are there."""
        self._unsub.append(async_track_utc_time_change(self.hass, self._minute, second=3))
        self._unsub.append(self.hass.bus.async_listen("mobile_app_notification_action", self._pressed))
        self.soon()

    @callback
    def stop(self) -> None:
        """Stop all timers."""
        while self._unsub:
            self._unsub.pop()()
        if self._track:
            self._track()
            self._track = None
        self._watched = set()

    @callback
    def _minute(self, _now: datetime) -> None:
        self.soon()

    @callback
    def soon(self) -> None:
        """Work everything out again."""
        if self._unsub:
            self.hass.async_create_task(self.refresh(), "rondo reminders", eager_start=True)

    async def refresh(self) -> None:
        """One run at a time. A request during a run leads to exactly one more."""
        if self._busy.locked():
            self._again = True
            return
        async with self._busy:
            while True:
                self._again = False
                await self._work()
                if not self._again:
                    return

    # ---------- What there is to watch ----------
    def sources(self) -> dict[str, dict[str, str]]:
        """Return the devices each suggestion can use, with a name to show."""
        now = dt_util.utcnow()
        if self._sources and now - self._sources[0] < FRESH:
            return self._sources[1]
        entities, devices, areas = er.async_get(self.hass), dr.async_get(self.hass), ar.async_get(self.hass)
        out: dict[str, dict[str, str]] = {k: {} for k in ("trash", "rain", "done", "event", "open", "battery")}
        waste: list[dict[str, str]] = [{}, {}, {}]
        skip = {
            entry.device_id
            for entry in entities.entities.values()
            if entry.device_id and entry.domain in ("vacuum", "lawn_mower", "device_tracker")
        }
        for state in self.hass.states.async_all(("sensor", "binary_sensor", "calendar")):
            entry = entities.async_get(state.entity_id)
            if entry and entry.hidden_by:
                continue
            device = devices.async_get(entry.device_id) if entry and entry.device_id else None
            area = areas.async_get_area((entry and entry.area_id) or (device and device.area_id) or "")
            attrs, name = state.attributes, state.name
            kind = attrs.get("device_class")
            own = (device.name_by_user or device.name) if device else None
            label = own or name
            if state.domain == "calendar":
                out["event"][state.entity_id] = name
                if WASTE.search(f"{state.entity_id} {name}"):
                    waste[2][state.entity_id] = name
            elif state.domain == "binary_sensor":
                if kind == "window":
                    out["rain"][state.entity_id] = area.name if area else ("Auto" if VIN.match(label) else label)
                    if area:
                        out["open"][state.entity_id] = area.name
                elif kind == "battery":
                    out["battery"][state.entity_id] = label
            elif "abfallart" in attrs and "datum" in attrs:
                waste[0][state.entity_id] = attrs.get("anzeigename") or name
            elif entry and entry.platform == "waste_collection_schedule":
                waste[1][state.entity_id] = name
            elif kind == "battery":
                # Home Assistant marks the battery of a sensor as diagnostic. Cars and house batteries are not.
                if entry and entry.entity_category is EntityCategory.DIAGNOSTIC and entry.platform != "mobile_app" and entry.device_id not in skip:
                    out["battery"][state.entity_id] = label
            elif options := attrs.get("options"):
                words = {word(str(x)) for x in options}
                if words & READY and words & BUSY and not IGNORE.search(f"{state.entity_id} {label}"):
                    out["done"][state.entity_id] = label
            elif not area and device and PANE.search(f"{state.entity_id} {name}") and (word(state.state) in AJAR or word(state.state).startswith(("close", "geschlossen"))):
                out["rain"][state.entity_id] = "Auto" if VIN.match(label) else label
        out["trash"] = next((x for x in waste if x), {})
        self._doors = {}
        for entity in out["done"]:
            entry = entities.async_get(entity)
            if entry and entry.device_id:
                self._doors[entity] = {
                    e.entity_id
                    for e in er.async_entries_for_device(entities, entry.device_id)
                    if e.domain == "binary_sensor" and (e.device_class or e.original_device_class) == "door"
                }
        self._sources = (now, out)
        return out

    def _use(self, rid: str) -> dict[str, str]:
        hide = self.config(rid)["hide"]
        return {k: v for k, v in self.sources()[rid].items() if k not in hide}

    @callback
    def _watch(self) -> None:
        want: set[str] = set()
        for config in self.all:
            if not config["enabled"]:
                continue
            if config["id"] in ("rain", "open", "done"):
                want |= set(self._use(config["id"]))
            if config["id"] == "done":
                want |= {door for entity in self._use("done") for door in self._doors.get(entity, ())}
            if config.get("mode") == "state":
                want.add(config["entity"])
        if want == self._watched:
            return
        if self._track:
            self._track()
            self._track = None
        self._watched = want
        if want:
            self._track = async_track_state_change_event(self.hass, list(want), self._event)

    @callback
    def _event(self, event: Event[EventStateChangedData]) -> None:
        old, new, entity = event.data["old_state"], event.data["new_state"], event.data["entity_id"]
        if old and new and old.state == new.state:
            return
        if new is None or old is None or new.state in GONE or old.state in GONE:
            return self.soon()
        finished = self.run.setdefault("finished", {})
        if self.config("done")["enabled"] and entity in self.sources()["done"]:
            kind = next((k[0] for k in KINDS if k[1].search(f"{entity} {self.sources()['done'].get(entity, '')}")), entity)
            if word(new.state) in READY:
                # Two integrations may report the same appliance
                last = finished.get(kind)
                if not last or dt_util.utcnow() - datetime.fromisoformat(last["at"]) > timedelta(minutes=10):
                    finished[kind] = {"at": dt_util.utcnow().isoformat(), "name": self.sources()["done"].get(entity, entity), "entities": [entity]}
                elif entity not in last["entities"]:
                    last["entities"].append(entity)
                self.save()
            elif word(new.state) in BUSY and finished.pop(kind, None):
                self.save()
        # The door may already stand open for drying, so its next movement counts
        for kind, item in list(finished.items()):
            if any(entity in self._doors.get(x, ()) for x in item["entities"]):
                finished.pop(kind)
                self.save()
        self.soon()

    # ---------- What applies right now ----------
    def _open(self, rid: str) -> list[tuple[str, str, datetime]]:
        """Return open windows. The start survives a restart, the state of Home Assistant does not."""
        opened, out = self.run.setdefault("opened", {}), []
        for entity, name in self._use(rid).items():
            state = self.hass.states.get(entity)
            if state is None or state.state in GONE:
                continue
            if state.state == STATE_ON or word(state.state) in AJAR:
                if entity not in opened:
                    opened[entity] = state.last_changed.isoformat()
                    self.save()
                out.append((entity, name, datetime.fromisoformat(opened[entity])))
        return out

    def _forget(self) -> None:
        """Forget windows that were closed."""
        opened = self.run.get("opened", {})
        for entity in list(opened):
            state = self.hass.states.get(entity)
            if state is None or (state.state not in GONE and state.state != STATE_ON and word(state.state) not in AJAR):
                del opened[entity]
                self.save()

    async def _calendar(self, entity: str) -> list[dict[str, Any]]:
        now = dt_util.utcnow()
        if (cached := self._events.get(entity)) and now - cached[0] < FRESH:
            return cached[1]
        try:
            answer = await self.hass.services.async_call(
                "calendar",
                "get_events",
                {"entity_id": entity, "start_date_time": dt_util.start_of_local_day(), "end_date_time": now + timedelta(days=2)},
                blocking=True,
                return_response=True,
            )
            events = (answer or {}).get(entity, {}).get("events", [])
        except (HomeAssistantError, vol.Invalid, ValueError) as err:
            _LOGGER.debug("No events from %s: %s", entity, err)
            events = cached[1] if cached else []
        self._events[entity] = (now, events)
        return events

    def _weather(self) -> State | None:
        states = [s for s in self.hass.states.async_all("weather") if s.state not in GONE]
        return next((s for s in states if int(s.attributes.get("supported_features", 0)) & 2), states[0] if states else None)

    async def _shower(self, now: datetime, lead: timedelta) -> datetime | None:
        """Return when it rains: now, or the start of a wet hour that is near."""
        if (state := self._weather()) is None:
            return None
        if state.state in WET:
            return now
        if self._rain is None or now - self._rain[0] >= FRESH:
            hours = self._rain[1] if self._rain else []
            if int(state.attributes.get("supported_features", 0)) & 2:
                try:
                    answer = await self.hass.services.async_call(
                        "weather", "get_forecasts", {"entity_id": state.entity_id, "type": "hourly"}, blocking=True, return_response=True
                    )
                    hours = (answer or {}).get(state.entity_id, {}).get("forecast", [])
                except (HomeAssistantError, vol.Invalid) as err:
                    _LOGGER.debug("No forecast: %s", err)
            self._rain = (now, hours)
        for hour in self._rain[1]:
            start = dt_util.parse_datetime(str(hour.get("datetime")))
            if start is None or start + timedelta(hours=1) <= now or start > now + lead:
                continue
            if (hour.get("precipitation") or 0) >= 0.2 or (hour.get("precipitation") is None and hour.get("condition") in WET):
                return max(now, dt_util.as_utc(start))
        return None

    def _item(self, rid: str, key: str, icon: str, color: str, title: tuple[str, str], text: tuple[str, str], **more: Any) -> dict[str, Any]:
        return {"id": rid, "key": f"{rid}:{key}", "icon": icon, "color": color, "title": list(title), "text": list(text), "ok": "done", "later": 60, "entities": [], **more}

    async def _due(self, c: dict[str, Any], now: datetime) -> list[dict[str, Any]]:
        """Return what applies for one reminder."""
        rid, local = c["id"], dt_util.as_local(now)
        today = local.date()
        at = cv.time(c["time"]) if c.get("time") else time()
        if rid == "trash":
            names: dict[date, list[str]] = {}
            for entity, name in self._use(rid).items():
                if entity.startswith("calendar."):
                    for event in await self._calendar(entity):
                        if day := dt_util.parse_date(str(event["start"])[:10]):
                            names.setdefault(day, []).append(event["summary"])
                elif state := self.hass.states.get(entity):
                    for day in pickups(state):
                        names.setdefault(day, []).append(name)
            out = []
            for day in (today, today + timedelta(days=1)):
                begin = datetime.combine(day - timedelta(days=c["when"] == "eve"), at, local.tzinfo)
                # The bin is on the street or it is too late: noon, or an hour after a late start
                end = max(datetime.combine(day, time(12), local.tzinfo), begin + timedelta(hours=1))
                if day in names and begin <= local < end:
                    n = names[day]
                    out.append(self._item(rid, day.isoformat(), "mdi:trash-can", "green", (f"{join(n, 'und')} rausstellen", f"Put out {join(n, 'and')}"), ("Abholung heute", "Collected today") if day == today else ("Abholung morgen", "Collected tomorrow"), later=60, evening=True, entities=list(self._use(rid))))
            return out
        if rid == "rain":
            if not (windows := self._open(rid)) or (wet := await self._shower(now, timedelta(minutes=c["lead"]))) is None:
                return []
            n = [x[1] for x in windows]
            many = len(set(n)) > 1
            soon = wet > now
            place = (f"{join(n, 'und')} {'sind' if many else 'ist'} offen", f"{join(n, 'and')} {'are' if many else 'is'} open")
            return [self._item(rid, "|".join(f"{x[0]}@{x[2].isoformat()}" for x in windows), "mdi:window-open-variant", "red", ("Fenster zu, es regnet gleich", "Close the windows, rain is coming") if soon else ("Fenster zu, es regnet", "Close the windows, it is raining"), (f"{place[0]}, Regen ab {{at}}", f"{place[1]}, rain from {{at}}") if soon else place, at=wet.isoformat() if soon else None, ok="will", later=0, keep=6, mute=True, entities=[x[0] for x in windows])]
        if rid == "done":
            out = []
            for kind, item in self.run.get("finished", {}).items():
                if now - datetime.fromisoformat(item["at"]) > timedelta(hours=24) or not set(item["entities"]) & set(self._use(rid)):
                    continue
                known = next((k for k in KINDS if k[0] == kind), None)
                out.append(self._item(rid, f"{kind}@{item['at']}", known[2] if known else "mdi:check-circle", "blue", known[3] if known else (f"{item['name']} ist fertig", f"{item['name']} is finished"), ("Fertig {ago}", "Finished {ago}"), ago=item["at"], entities=item["entities"]))
            return out
        if rid == "event":
            out = []
            for entity in self._use(rid):
                for event in await self._calendar(entity):
                    start = dt_util.parse_datetime(str(event["start"]))
                    if start is None or "T" not in str(event["start"]):
                        continue
                    start = dt_util.as_utc(start)
                    if start - timedelta(minutes=c["lead"]) <= now < start + timedelta(minutes=5):
                        place = f", {event['location'].splitlines()[0]}" if event.get("location") else ""
                        out.append(self._item(rid, f"{start.isoformat()}|{event['summary']}", "mdi:calendar", "red", (event["summary"],) * 2, (f"Beginnt um {{at}}{place}", f"Starts at {{at}}{place}"), at=start.isoformat(), ok="seen", later=10 if start - now > timedelta(minutes=12) else 0, entities=[entity]))
            # The same event may be in two calendars
            return list({x["key"]: x for x in out}.values())
        if rid == "open":
            state = self._weather()
            outside = state.attributes.get("temperature") if state else None
            long = [x for x in self._open(rid) if now - x[2] >= timedelta(minutes=c["minutes"])]
            if not long or outside is None or float(outside) >= c["below"]:
                return []
            n = [x[1] for x in long]
            cold = f"{float(outside):.0f}°"
            return [self._item(rid, "|".join(f"{x[0]}@{x[2].isoformat()}" for x in long), "mdi:window-open-variant", "blue", (f"Fenster offen: {join(n, 'und')}", f"Window open: {join(n, 'and')}"), (f"{{ago}}, draußen {cold}", f"{{ago}}, {cold} outside"), ago=min(x[2] for x in long).isoformat(), ok="will", entities=[x[0] for x in long])]
        if rid == "battery":
            if local.time() < at:
                return []
            low = []
            for entity, name in self._use(rid).items():
                state = self.hass.states.get(entity)
                if state is None or state.state in GONE:
                    continue
                if state.domain == "binary_sensor":
                    if state.state == STATE_ON:
                        low.append((entity, name))
                else:
                    try:
                        value = float(state.state)
                    except ValueError:
                        continue
                    if value <= c["below"]:
                        low.append((entity, f"{name} {value:.0f} %"))
            if not low:
                return []
            text = ", ".join(dict.fromkeys(x[1] for x in low))
            return [self._item(rid, today.isoformat(), "mdi:battery-20", "yellow", ("Batterie fast leer", "Battery almost empty"), (text, text), entities=[x[0] for x in low])]
        title = (c["title"],) * 2
        if c.get("mode") == "state":
            state = self.hass.states.get(c["entity"])
            if state is None or state.state != c.get("state", STATE_ON) or now - state.last_changed < timedelta(minutes=c.get("minutes", 0)):
                return []
            return [self._item(rid, state.last_changed.isoformat(), "mdi:bell-ring", "orange", title, (f"{state.name}, {{ago}}",) * 2, ago=state.last_changed.isoformat(), entities=[c["entity"]])]
        if local.time() < at or (c.get("days") and today.weekday() not in c["days"]):
            return []
        begin = datetime.combine(today, at, local.tzinfo).isoformat()
        return [self._item(rid, begin, "mdi:bell-ring", "orange", title, ("Geplant für {at}", "Planned for {at}"), at=begin)]

    def _quiet(self, c: dict[str, Any], local: datetime) -> bool:
        if not c["quiet"]:
            return False
        start, end = (cv.time(x) for x in c["quiet"])

        def inside(x: time) -> bool:
            return start <= x < end if start <= end else x >= start or x < end

        # Whoever picks a time at night wants it at night
        return inside(local.time()) and not (c.get("time") and inside(cv.time(c["time"])))

    async def _work(self) -> None:
        now = dt_util.utcnow()
        configs = [c for c in self.all if c["enabled"]]
        self._watch()
        self._forget()
        due: list[dict[str, Any]] = []
        for config in configs:
            try:
                due += [{**x, "panel": config["panel"], "phone": config["phone"]} for x in await self._due(config, now)]
            except Exception:  # noqa: BLE001 - one odd device must not silence the other reminders
                _LOGGER.exception("Reminder %s could not be checked", config["id"])
        before = repr(self.run)
        for part in ("answered", "snoozed", "muted"):
            self.run[part] = {k: v for k, v in self.run.get(part, {}).items() if datetime.fromisoformat(v) > now}
        keys = {x["key"] for x in due}
        seen = self.run["seen"] = {k: v for k, v in self.run.get("seen", {}).items() if k in keys}
        active = []
        for item in due:
            config, key = self.config(item["id"]), item["key"]
            if config["again"] != "stay" and key in seen and now - datetime.fromisoformat(seen[key]) >= SEEN:
                del seen[key]
                if config["again"] == "once":
                    self.run["answered"][key] = (now + timedelta(days=2)).isoformat()
                else:
                    self.run["snoozed"][key] = (now + timedelta(hours=1)).isoformat()
            if key in self.run["answered"] or key in self.run["snoozed"] or item["id"] in self.run["muted"] or self._quiet(config, dt_util.as_local(now)):
                continue
            active.append(item)
        if repr(self.run) != before:
            self.save()
        # The start of rain moves with the clock, that alone is no news
        same = [{**x, "at": None} for x in active] == [{**x, "at": None} for x in self.active] and [bool(x.get("at")) for x in active] == [bool(x.get("at")) for x in self.active]
        old, self.active = self.active, active
        if not same:
            async_dispatcher_send(self.hass, SIGNAL)
        await self._push(old, active)

    # ---------- Messages to phones ----------
    async def _push(self, old: list[dict[str, Any]], new: list[dict[str, Any]]) -> None:
        sent = self.run.setdefault("sent", {})
        now = {x["key"] for x in new}
        lang = 0 if self.hass.config.language.startswith("de") else 1
        for key in [k for k in sent if k not in now]:
            for service in sent.pop(key):
                await self._notify(service, {"message": "clear_notification", "data": {"tag": key}})
            self.save()
        for item in new:
            targets = self.config(item["id"])["push"]
            if not targets or item["key"] in sent:
                continue
            sent[item["key"]] = list(targets)
            self.save()
            text = item["text"][lang]
            if item.get("at"):
                text = text.replace("{at}", dt_util.as_local(datetime.fromisoformat(item["at"])).strftime("%H:%M"))
            if item.get("ago"):
                minutes = int((dt_util.utcnow() - datetime.fromisoformat(item["ago"])).total_seconds() // 60)
                text = text.replace("{ago}", ("gerade eben", "just now")[lang] if minutes < 1 else (f"seit {minutes} Min.", f"for {minutes} min")[lang])
            actions = [{"action": f"RONDO_DONE|{item['key']}", "title": ("Erledigt", "Done")[lang]}]
            if item["later"]:
                actions.append({"action": f"RONDO_LATER|{item['key']}", "title": ("Später", "Later")[lang]})
            for service in targets:
                await self._notify(service, {"title": item["title"][lang], "message": text, "data": {"tag": item["key"], "actions": actions}})

    async def _notify(self, service: str, data: dict[str, Any]) -> None:
        if not self.hass.services.has_service("notify", service):
            return
        try:
            await self.hass.services.async_call("notify", service, data, blocking=True)
        except Exception as err:  # noqa: BLE001 - a phone that is off must not stop the others
            _LOGGER.warning("No message to %s: %s", service, err)

    @callback
    def _pressed(self, event: Event) -> None:
        what, _, key = str(event.data.get("action", "")).partition("|")
        if what in ("RONDO_DONE", "RONDO_LATER"):
            self.answer(key, "done" if what == "RONDO_DONE" else "later")

    @callback
    def answer(self, key: str, act: str, minutes: int | None = None) -> bool:
        """Take an answer from a screen or a phone."""
        if (item := next((x for x in self.active if x["key"] == key), None)) is None:
            return False
        now = dt_util.utcnow()
        if act == "seen":
            self.run.setdefault("seen", {}).setdefault(key, now.isoformat())
            self.save()
            return True
        if act == "later":
            self.run["snoozed"][key] = (now + timedelta(minutes=minutes or item["later"] or 60)).isoformat()
        elif act == "mute":
            self.run["muted"][item["id"]] = dt_util.as_utc(dt_util.start_of_local_day() + timedelta(days=1)).isoformat()
        else:
            self.run["answered"][key] = (now + timedelta(hours=item.get("keep", 48))).isoformat()
        self.run.get("seen", {}).pop(key, None)
        self.save()
        self.soon()
        return True
