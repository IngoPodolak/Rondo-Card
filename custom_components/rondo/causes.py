"""Remember who or what changed a device, also when only a value changed.

The logbook of Home Assistant knows causes only for changes of the state itself. A new target temperature,
brightness or position is not in there, so Rondo keeps a short list of its own.
"""

from __future__ import annotations

from collections import OrderedDict
from datetime import timedelta
from typing import Any

from homeassistant.const import ATTR_ENTITY_ID, EVENT_STATE_CHANGED, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import CALLBACK_TYPE, Context, Event, EventStateChangedData, HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

VALUE = {
    "climate": "temperature",
    "cover": "current_position",
    "fan": "percentage",
    "humidifier": "humidity",
    "light": "brightness",
    "lock": None,
    "switch": None,
    "water_heater": "temperature",
}
ORIGINS = {"automation_triggered": "automation", "script_started": "script", "scheduler_triggered": "scheduler"}
GONE = (STATE_UNAVAILABLE, STATE_UNKNOWN)
KEEP = timedelta(days=10)
MOST = 400
SAME = 90  # A moving shutter or a dimming lamp reports many steps, they are one change
KEY = "rondo.causes"


class Causes:
    """A short memory of changes and their causes."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Set up empty."""
        self.hass = hass
        self.store: Store[dict[str, Any]] = Store(hass, 1, KEY)
        self.since = dt_util.utcnow().timestamp()
        self.data: dict[str, list[dict[str, Any]]] = {}
        self._origins: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._unsub: list[CALLBACK_TYPE] = []

    async def load(self) -> None:
        """Read what was kept."""
        if data := await self.store.async_load():
            self.since, self.data = data["since"], data["changes"]

    @callback
    def content(self) -> dict[str, Any]:
        """Return what gets stored, without what is too old."""
        oldest = (dt_util.utcnow() - KEEP).timestamp()
        self.since = max(self.since, oldest)
        self.data = {
            entity: kept for entity, changes in self.data.items() if (kept := [c for c in changes if c["t"] >= oldest][-MOST:])
        }
        return {"since": self.since, "changes": self.data}

    @callback
    def start(self) -> None:
        """Listen."""

        @callback
        def _wanted(data: EventStateChangedData) -> bool:
            return data["entity_id"].partition(".")[0] in VALUE

        self._unsub = [
            self.hass.bus.async_listen(EVENT_STATE_CHANGED, self._changed, event_filter=_wanted),
            *(self.hass.bus.async_listen(name, self._origin) for name in ORIGINS),
        ]

    @callback
    def stop(self) -> None:
        """Stop listening."""
        while self._unsub:
            self._unsub.pop()()

    @callback
    def own(self, kind: str) -> Context:
        """Return a context that marks what Rondo itself does."""
        context = Context()
        self._remember(context.id, {"k": kind})
        return context

    @callback
    def _remember(self, context_id: str, origin: dict[str, Any]) -> None:
        self._origins[context_id] = origin
        while len(self._origins) > 500:
            self._origins.popitem(last=False)

    @callback
    def _origin(self, event: Event) -> None:
        origin = {"k": ORIGINS[event.event_type], "n": event.data.get("name"), "e": event.data.get(ATTR_ENTITY_ID)}
        if source := event.data.get("source"):
            origin["by"] = str(source)[:200]
        self._remember(event.context.id, {k: v for k, v in origin.items() if v})

    @callback
    def _changed(self, event: Event[EventStateChangedData]) -> None:
        old, new, entity_id = event.data["old_state"], event.data["new_state"], event.data["entity_id"]
        if old is None or new is None or old.state in GONE or new.state in GONE:
            return
        name = VALUE[new.domain]
        before, after = (old.attributes.get(name), new.attributes.get(name)) if name else (None, None)
        if old.state == new.state and (before == after or after is None or before is None):
            return
        context = new.context
        cause: dict[str, Any] = {}
        if origin := self._origins.get(context.id) or self._origins.get(context.parent_id or ""):
            cause = dict(origin)
        elif context.user_id:
            cause = {"k": "user", "u": context.user_id}
        now, changes = new.last_updated_timestamp, self.data.setdefault(entity_id, [])
        change = {"t": round(now, 1), "s": new.state, **({"v": after} if after is not None else {}), **cause}
        last = changes[-1] if changes else None
        if last and now - last.get("z", last["t"]) < SAME and (not cause or all(last.get(k) == cause.get(k) for k in ("k", "u", "e"))) and (
            new.domain in ("cover", "light") and old.state != "off" and new.state != "off" or last["s"] == new.state
        ):
            last.update({"s": new.state, "z": round(now, 1), **({"v": after} if after is not None else {})})
        else:
            changes.append(change)
            del changes[:-MOST]
        self.store.async_delay_save(self.content, 60)
