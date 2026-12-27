"""One thermostat for a room with several heating and cooling devices."""

from __future__ import annotations

from datetime import datetime
import logging
from typing import Any

from homeassistant.components.climate import (
    ATTR_TEMPERATURE,
    ClimateEntity,
    ClimateEntityFeature,
    HVACAction,
    HVACMode,
)
from homeassistant.const import ATTR_ENTITY_ID, STATE_UNAVAILABLE, STATE_UNKNOWN, UnitOfTemperature
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry as ar, entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.helpers.restore_state import RestoreEntity
from homeassistant.helpers.start import async_at_started
from homeassistant.util import slugify

from .causes import announce
from .const import DOMAIN, SIGNAL, SIGNAL_ENTITIES

_LOGGER = logging.getLogger(__name__)
GONE = (STATE_UNAVAILABLE, STATE_UNKNOWN)
WINDOW_DELAY = 60
COOL_ABOVE = 2.0


async def async_setup_entry(hass: HomeAssistant, entry: Any, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    """Add a thermostat for every room that has one, now and later."""
    rondo, known = entry.runtime_data, {}

    @callback
    def _sync() -> None:
        for area_id in [a for a in known if a not in rondo.thermostats]:
            entity = known.pop(area_id)
            if entity.entity_id:
                er.async_get(hass).async_remove(entity.entity_id)
        new = []
        for area_id, config in rondo.thermostats.items():
            if area_id in known:
                known[area_id].configure(config)
            else:
                known[area_id] = RoomThermostat(rondo, area_id, config)
                new.append(known[area_id])
        if new:
            async_add_entities(new)

    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_ENTITIES, _sync))
    _sync()


class RoomThermostat(ClimateEntity, RestoreEntity):
    """You set the room, this decides which device does the work."""

    _attr_has_entity_name = True
    _attr_name = None
    _attr_should_poll = False
    _attr_target_temperature_step = 0.5
    _attr_min_temp = 7
    _attr_max_temp = 30
    _attr_supported_features = (
        ClimateEntityFeature.TARGET_TEMPERATURE | ClimateEntityFeature.TURN_ON | ClimateEntityFeature.TURN_OFF
    )

    def __init__(self, rondo: Any, area_id: str, config: dict[str, Any]) -> None:
        """Set up for one room."""
        self._rondo, self._area = rondo, area_id
        self._attr_unique_id = f"room_{area_id}"
        self.entity_id = f"climate.{slugify(area_id)}_thermostat"
        units = rondo.hass.config.units
        self._attr_temperature_unit = units.temperature_unit
        self._f = 1.0
        self._attr_target_temperature = 21.0
        if units.temperature_unit == UnitOfTemperature.FAHRENHEIT:
            self._f, self._attr_target_temperature = 1.8, 70.0
            self._attr_target_temperature_step = 1
            self._attr_min_temp, self._attr_max_temp = 45, 86
        self._attr_hvac_mode = HVACMode.HEAT
        self._sent: dict[str, tuple[str, float | None]] = {}
        self._assist = self._cooling = self._paused = self._ready = False
        self._last_on: HVACMode | None = None
        self._watch: CALLBACK_TYPE | None = None
        self._window_timer: CALLBACK_TYPE | None = None
        self._set(config)

    def _set(self, config: dict[str, Any]) -> None:
        self.config = config
        warm, cold = bool(config["heat"] or config["assist"]), bool(config["cool"])
        self._attr_hvac_modes = [
            HVACMode.OFF,
            *([HVACMode.HEAT] if warm else []),
            *([HVACMode.COOL] if cold else []),
            *([HVACMode.HEAT_COOL] if warm and cold else []),
        ]
        if self._attr_hvac_mode not in self._attr_hvac_modes:
            self._attr_hvac_mode = self._attr_hvac_modes[1]

    @property
    def device_info(self) -> DeviceInfo:
        """Put the thermostat into its room."""
        area = ar.async_get(self._rondo.hass).async_get_area(self._area)
        name = area.name if area else self._area
        return DeviceInfo(
            identifiers={(DOMAIN, f"room_{self._area}")},
            name=f"Thermostat {name}",
            manufacturer="Rondo",
            entry_type=DeviceEntryType.SERVICE,
            suggested_area=name,
        )

    @property
    def members(self) -> list[str]:
        """Return all devices of the room."""
        return list(dict.fromkeys((*self.config["heat"], *self.config["assist"], *self.config["cool"])))

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Tell the card what is going on."""
        return {"members": self.members, "helping": self._assist, "window_open": self._paused, "area_id": self._area}

    async def async_added_to_hass(self) -> None:
        """Take up the state from before the restart."""
        await super().async_added_to_hass()
        if last := await self.async_get_last_state():
            if last.state in self._attr_hvac_modes:
                self._attr_hvac_mode = HVACMode(last.state)
            if (target := last.attributes.get(ATTR_TEMPERATURE)) is not None:
                self._attr_target_temperature = float(target)
        else:
            self._adopt()
        self._observe()

        @callback
        def _start(_hass: HomeAssistant) -> None:
            self._ready = True
            self._paused = self._open()
            self._think()

        self.async_on_remove(async_at_started(self.hass, _start))
        async_dispatcher_send(self.hass, SIGNAL)

    async def async_will_remove_from_hass(self) -> None:
        """Stop listening."""
        for cancel in (self._watch, self._window_timer):
            if cancel:
                cancel()

    @callback
    def _adopt(self) -> None:
        """A new thermostat starts with what the devices are set to, so nothing jumps."""
        states = [s for m in self.members if (s := self.hass.states.get(m)) and s.state not in GONE]
        temps = [s.attributes[ATTR_TEMPERATURE] for s in states if s.attributes.get(ATTR_TEMPERATURE) is not None]
        if temps:
            self._attr_target_temperature = round(max(temps) * 2) / 2
        if states and all(s.state == "off" for s in states):
            self._attr_hvac_mode = HVACMode.OFF
        elif any(s.state == "cool" for s in states) and HVACMode.COOL in self._attr_hvac_modes:
            self._attr_hvac_mode = HVACMode.COOL

    @callback
    def configure(self, config: dict[str, Any]) -> None:
        """Use a changed setup."""
        if config == self.config:
            return
        self._set(config)
        self._sent.clear()
        self._observe()
        self._think()

    @callback
    def _observe(self) -> None:
        if self._watch:
            self._watch()
        ids = [*self.members, *self.config["windows"], *([self._sensor] if self._sensor else [])]
        self._watch = async_track_state_change_event(self.hass, ids, self._seen)

    @property
    def _sensor(self) -> str | None:
        if self.config.get("sensor"):
            return self.config["sensor"]
        area = ar.async_get(self.hass).async_get_area(self._area)
        return area.temperature_entity_id if area else None

    def _open(self) -> bool:
        return self.config["pause"] and any(
            (s := self.hass.states.get(w)) is not None and s.state == "on" for w in self.config["windows"]
        )

    @callback
    def _seen(self, event: Event) -> None:
        if event.data["entity_id"] in self.config["windows"]:
            if self._window_timer:
                self._window_timer()
                self._window_timer = None
            if self._open() != self._paused:

                @callback
                def _late(_now: datetime) -> None:
                    self._window_timer = None
                    self._paused = self._open()
                    self._think()

                # Airing shortly should not switch anything, closing takes effect at once
                self._window_timer = async_call_later(self.hass, 0 if self._paused else WINDOW_DELAY, _late)
            return
        old, new = event.data["old_state"], event.data["new_state"]
        if event.data["entity_id"] in self.members and old and new and old.state in GONE and new.state not in GONE:
            self._sent.pop(event.data["entity_id"], None)
        self._think()

    @property
    def current_temperature(self) -> float | None:
        """Return the room sensor, without one the mean of the devices."""
        if self._sensor and (state := self.hass.states.get(self._sensor)):
            try:
                return round(float(state.state), 1)
            except ValueError:
                pass
        values = [
            float(v)
            for m in self.members
            if (s := self.hass.states.get(m)) and (v := s.attributes.get("current_temperature")) is not None
        ]
        return round(sum(values) / len(values), 1) if values else None

    @property
    def available(self) -> bool:
        """Work as long as one device does."""
        return any((s := self.hass.states.get(m)) is not None and s.state not in GONE for m in self.members)

    @property
    def hvac_action(self) -> HVACAction:
        """Say what the room does."""
        if self._attr_hvac_mode == HVACMode.OFF or self._paused:
            return HVACAction.OFF
        actions = [s.attributes.get("hvac_action") for m in self.members if (s := self.hass.states.get(m))]
        now, target = self.current_temperature, self._attr_target_temperature or 0
        if self._cooling or self._attr_hvac_mode == HVACMode.COOL:
            busy = "cooling" in actions or (not any(actions) and now is not None and now > target)
            return HVACAction.COOLING if busy else HVACAction.IDLE
        busy = "heating" in actions or (not any(actions) and now is not None and now < target)
        return HVACAction.HEATING if busy else HVACAction.IDLE

    async def async_set_temperature(self, **kwargs: Any) -> None:
        """Set the room."""
        if (mode := kwargs.get("hvac_mode")) is not None:
            self._attr_hvac_mode = mode
        if (target := kwargs.get(ATTR_TEMPERATURE)) is not None:
            self._attr_target_temperature = target
        self._think()

    async def async_set_hvac_mode(self, hvac_mode: HVACMode) -> None:
        """Set the mode."""
        if hvac_mode == HVACMode.OFF and self._attr_hvac_mode != HVACMode.OFF:
            self._last_on = self._attr_hvac_mode
        self._cooling = False
        self._attr_hvac_mode = hvac_mode
        self._think()

    async def async_turn_on(self) -> None:
        """Go on where it stopped."""
        await self.async_set_hvac_mode(self._last_on or self._attr_hvac_modes[1])

    async def async_turn_off(self) -> None:
        """Switch the room off."""
        await self.async_set_hvac_mode(HVACMode.OFF)

    @callback
    def _think(self) -> None:
        """Decide what every device should do. Heating and cooling never run at the same time."""
        if not self._ready:
            return
        mode, target, now = self._attr_hvac_mode, self._attr_target_temperature or self._attr_min_temp, self.current_temperature
        off = mode == HVACMode.OFF or self._paused
        if mode == HVACMode.HEAT_COOL and now is not None:
            self._cooling = now > target + self._f * (0.5 if self._cooling else COOL_ABOVE)
        else:
            self._cooling = mode == HVACMode.COOL
        warm = not off and not self._cooling
        if not warm or now is None:
            self._assist = False
        elif self._assist:
            self._assist = now < target - 0.2 * self._f
        else:
            self._assist = now < target - self.config["boost"] * self._f
        want: dict[str, tuple[str, float | None]] = dict.fromkeys(self.members, ("off", None))
        if not off and self._cooling:
            for member in self.config["cool"]:
                want[member] = ("cool", target)
        if warm:
            for member in self.config["assist"] if self._assist or not self.config["heat"] else []:
                want[member] = ("heat", target)
            for member in self.config["heat"]:
                want[member] = ("heat", target)
        for member, wish in want.items():
            state = self.hass.states.get(member)
            if state is None or state.state in GONE or self._sent.get(member) == wish:
                continue
            self._sent[member] = wish
            self.hass.async_create_task(self._send(member, *wish), f"rondo room {member}")
        self.async_write_ha_state()

    async def _send(self, member: str, mode: str, target: float | None) -> None:
        state = self.hass.states.get(member)
        if state is None:
            return
        modes, attrs = state.attributes.get("hvac_modes") or [], state.attributes
        try:
            if mode == "off":
                if "off" in modes:
                    if state.state != "off":
                        await self._call(member, "set_hvac_mode", hvac_mode="off")
                else:
                    await self._call(member, "set_temperature", temperature=attrs.get("min_temp", 7))
                return
            use = next((m for m in (mode, "auto", "heat_cool") if m in modes), None)
            if use and state.state != use:
                await self._call(member, "set_hvac_mode", hvac_mode=use)
            goal = min(attrs.get("max_temp", 95), max(attrs.get("min_temp", 7), target or self._attr_min_temp))
            if state.state != use or attrs.get(ATTR_TEMPERATURE) != goal:
                await self._call(member, "set_temperature", temperature=goal)
        except (HomeAssistantError, ValueError) as err:
            self._sent.pop(member, None)
            _LOGGER.warning("%s did not accept the new setting: %s", member, err)

    async def _call(self, member: str, service: str, **data: Any) -> None:
        await self.hass.services.async_call(
            "climate", service, {ATTR_ENTITY_ID: member, **data}, blocking=True, context=announce(self.hass, "thermostat")
        )
