"""A switch for every schedule, so automations and voice can turn it off."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar, entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import DOMAIN, SIGNAL


async def async_setup_entry(hass: HomeAssistant, entry: Any, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    """Keep the switches in step with the schedules."""
    plans, known = entry.runtime_data.plans, {}

    @callback
    def _sync() -> None:
        for plan_id in [p for p in known if p not in plans.data]:
            entity = known.pop(plan_id)
            if entity.entity_id:
                er.async_get(hass).async_remove(entity.entity_id)
        new = [PlanSwitch(plans, plan_id) for plan_id in plans.data if plan_id not in known]
        for entity in known.values():
            entity.async_write_ha_state()
        for entity in new:
            known[entity.plan_id] = entity
        if new:
            async_add_entities(new)

    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL, _sync))
    _sync()


class PlanSwitch(SwitchEntity):
    """On means the schedule runs."""

    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_icon = "mdi:calendar-clock"
    _attr_device_info = DeviceInfo(
        identifiers={(DOMAIN, "plans")}, name="Rondo", manufacturer="Rondo", entry_type=DeviceEntryType.SERVICE
    )

    def __init__(self, plans: Any, plan_id: str) -> None:
        """Set up for one schedule."""
        self._plans, self.plan_id = plans, plan_id
        self._attr_unique_id = f"plan_{plan_id}"
        plan = plans.data[plan_id]
        area = ar.async_get(plans.hass).async_get_area(plan["area"]) if "area" in plan else None
        state = plans.hass.states.get(plan["entities"][0])
        self._attr_translation_key = f"plan_{plan['kind']}"
        self._attr_translation_placeholders = {"name": area.name if area else state.name if state else plan["entities"][0]}

    @property
    def is_on(self) -> bool:
        """Return whether the schedule runs."""
        return bool(self._plans.data.get(self.plan_id, {}).get("enabled"))

    async def async_turn_on(self, **kwargs: Any) -> None:
        """Let it run."""
        self._plans.set_state(self.plan_id, enabled=True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        """Stop it, the times stay."""
        self._plans.set_state(self.plan_id, enabled=False)
