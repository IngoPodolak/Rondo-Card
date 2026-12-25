"""Timed locks for motion detectors.

A lock is a switch, a helper or an automation in Home Assistant. That entity stays the
only source of truth. This module just remembers when a lock ends and releases it then,
so it keeps working with the browser closed and after a restart.
"""

from __future__ import annotations

from datetime import datetime, timedelta
import logging
from typing import Any

from homeassistant.const import (
    ATTR_ENTITY_ID,
    SERVICE_TURN_OFF,
    SERVICE_TURN_ON,
    STATE_OFF,
    STATE_ON,
)
from homeassistant.core import CALLBACK_TYPE, Context, Event, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import (
    EventStateChangedData,
    async_call_later,
    async_track_point_in_utc_time,
    async_track_state_change_event,
)
from homeassistant.util import dt as dt_util

from .const import SIGNAL

_LOGGER = logging.getLogger(__name__)
RETRY = 60


def locked_state(entity_id: str, invert: bool) -> str:
    """Return the state that means locked. A switched off automation is a lock."""
    return STATE_OFF if entity_id.startswith("automation.") or invert else STATE_ON


class Locks:
    """Keep the end of every timed lock."""

    def __init__(self, hass: HomeAssistant, data: dict[str, dict[str, Any]], save: CALLBACK_TYPE) -> None:
        """Set up without starting timers."""
        self.hass = hass
        self.data = data
        self._save = save
        self._timers: dict[str, CALLBACK_TYPE] = {}
        self._watch: CALLBACK_TYPE | None = None

    @callback
    def start(self) -> None:
        """Start timers once all entities had a chance to load. Overdue locks end now."""
        for entity_id in list(self.data):
            self._arm(entity_id)
        self._observe()

    @callback
    def stop(self) -> None:
        """Stop timers, the stored ends stay."""
        for cancel in self._timers.values():
            cancel()
        self._timers.clear()
        if self._watch:
            self._watch()
            self._watch = None

    async def lock(self, ids: list[str], until: datetime | None, invert: bool, context: Context) -> None:
        """Lock, optionally with an end."""
        await self._switch(ids, True, invert, context)
        for entity_id in ids:
            if until is None:
                self._forget(entity_id)
            else:
                self.data[entity_id] = {"until": until.isoformat(), "invert": invert}
                self._arm(entity_id)
        self._changed()

    async def unlock(self, ids: list[str], invert: bool, context: Context) -> None:
        """Release and drop the end."""
        await self._switch(ids, False, invert, context)
        for entity_id in ids:
            self._forget(entity_id)
        self._changed()

    async def _switch(self, ids: list[str], lock: bool, invert: bool, context: Context | None) -> None:
        by_service: dict[tuple[str, str], list[str]] = {}
        for entity_id in ids:
            on = (locked_state(entity_id, invert) == STATE_ON) == lock
            key = (entity_id.split(".", 1)[0], SERVICE_TURN_ON if on else SERVICE_TURN_OFF)
            by_service.setdefault(key, []).append(entity_id)
        for (domain, service), entities in by_service.items():
            await self.hass.services.async_call(
                domain, service, {ATTR_ENTITY_ID: entities}, blocking=True, context=context
            )

    @callback
    def _arm(self, entity_id: str) -> None:
        if cancel := self._timers.pop(entity_id, None):
            cancel()
        until = dt_util.parse_datetime(self.data[entity_id]["until"])
        if until is None:
            self._forget(entity_id)
            return

        async def _end(_now: datetime) -> None:
            self._timers.pop(entity_id, None)
            await self._release(entity_id)

        self._timers[entity_id] = async_track_point_in_utc_time(
            self.hass, _end, max(dt_util.as_utc(until), dt_util.utcnow() + timedelta(seconds=1))
        )

    async def _release(self, entity_id: str) -> None:
        """End a lock. If the device cannot be reached, keep trying instead of leaving it locked."""
        if (entry := self.data.get(entity_id)) is None:
            return
        invert = entry["invert"]
        state = self.hass.states.get(entity_id)
        if state is not None and state.state == locked_state(entity_id, invert):
            try:
                await self._switch([entity_id], False, invert, None)
            except HomeAssistantError as err:
                _LOGGER.warning("Could not release %s, trying again: %s", entity_id, err)
                self._retry(entity_id)
                return
        elif state is None or state.state not in (STATE_ON, STATE_OFF):
            self._retry(entity_id)
            return
        # Another call may have set a new end while this one was running
        if self.data.get(entity_id) is entry:
            self._forget(entity_id)
        self._changed()

    @callback
    def _retry(self, entity_id: str) -> None:
        async def _again(_now: datetime) -> None:
            self._timers.pop(entity_id, None)
            await self._release(entity_id)

        self._timers[entity_id] = async_call_later(self.hass, RETRY, _again)

    @callback
    def _forget(self, entity_id: str) -> None:
        self.data.pop(entity_id, None)
        if cancel := self._timers.pop(entity_id, None):
            cancel()

    @callback
    def _observe(self) -> None:
        """Notice when somebody releases a lock elsewhere, for example with a wall switch."""
        if self._watch:
            self._watch()
            self._watch = None
        if not self.data:
            return

        @callback
        def _event(event: Event[EventStateChangedData]) -> None:
            entity_id, old, new = event.data["entity_id"], event.data["old_state"], event.data["new_state"]
            if not (entry := self.data.get(entity_id)) or not old or not new:
                return
            locked = locked_state(entity_id, entry["invert"])
            if old.state == locked and new.state in (STATE_ON, STATE_OFF) and new.state != locked:
                self._forget(entity_id)
                self._changed()

        self._watch = async_track_state_change_event(self.hass, list(self.data), _event)

    @callback
    def _changed(self) -> None:
        self._save()
        self._observe()
        async_dispatcher_send(self.hass, SIGNAL)
