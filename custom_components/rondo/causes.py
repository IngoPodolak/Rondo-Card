"""Tell who or what changed a device, also when only a value changed.

Home Assistant writes the origin of every change into its own database, but its logbook leaves out changes of a mere
value such as a target temperature or a brightness. Rondo only reads that database and keeps nothing itself.
For devices on the KNX bus the telegrams tell more, see knx.py.
"""

from __future__ import annotations

from collections.abc import Iterable
import json
from typing import Any

from sqlalchemy import or_, select

from homeassistant.components.recorder import get_instance
from homeassistant.components.recorder.db_schema import (
    EventData,
    Events,
    EventTypes,
    RecorderRuns,
    StateAttributes,
    States,
    StatesMeta,
)
from homeassistant.components.recorder.models import process_timestamp
from homeassistant.components.recorder.util import session_scope
from homeassistant.const import ATTR_ENTITY_ID, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import Context, HomeAssistant, callback
from homeassistant.util import dt as dt_util

from .knx import Bus, Net, async_bus

VALUE = {
    "climate": "temperature",
    "cover": "current_position",
    "fan": "percentage",
    "humidifier": "humidity",
    "water_heater": "temperature",
}
EVENT = "rondo_triggered"
ORIGINS = {"automation_triggered": "automation", "script_started": "script", "scheduler_triggered": "scheduler", EVENT: "rondo"}
GONE = (STATE_UNAVAILABLE, STATE_UNKNOWN, None)
LONGEST = 31 * 86400
MOST = 400
CHUNK = 500
START = 180  # After a start of Home Assistant devices only report how they are
SAME = 90  # A moving shutter or a dimming lamp reports many steps, they are one change
CAUSED = ("light",)  # Brightness and color are not in the database, but that somebody changed them is
ECHO = 10  # Without a cause of its own a new value counts as the answer of the device only this long


@callback
def announce(hass: HomeAssistant, kind: str) -> Context:
    """Say on the bus that Rondo acts, as automations do, and return the context for the action."""
    context = Context()
    hass.bus.async_fire(EVENT, {"source": kind}, context=context)
    return context


async def async_read(hass: HomeAssistant, entity_ids: list[str], start: float) -> dict[str, list[dict[str, Any]]] | None:
    """Return the changes per entity, or nothing without a database."""
    if "recorder" not in hass.config.components:
        return None
    bus = await async_bus(hass, entity_ids, start)
    return await get_instance(hass).async_add_executor_job(_read, hass, entity_ids, start, bus)


def _chunks(items: Iterable[Any]) -> Iterable[list[Any]]:
    every = list(items)
    return (every[i : i + CHUNK] for i in range(0, len(every), CHUNK))


def _read(
    hass: HomeAssistant, entity_ids: list[str], start: float, bus: tuple[dict[str, Net], Bus] | None
) -> dict[str, list[dict[str, Any]]]:
    result: dict[str, list[dict[str, Any]]] = {}
    with session_scope(hass=hass, read_only=True) as session:
        runs = [
            process_timestamp(run).timestamp()  # Stored without a time zone
            for run in session.execute(select(RecorderRuns.start).where(RecorderRuns.start >= dt_util.utc_from_timestamp(start))).scalars()
        ]
        for entity_id in entity_ids:
            rows = session.execute(
                select(
                    States.state,
                    States.last_updated_ts,
                    States.attributes_id,
                    States.context_id_bin,
                    States.context_user_id_bin,
                    States.context_parent_id_bin,
                )
                .join(StatesMeta, States.metadata_id == StatesMeta.metadata_id)
                .where(StatesMeta.entity_id == entity_id, States.last_updated_ts >= start)
                .order_by(States.last_updated_ts)
            ).all()
            values: dict[int, Any] = {}
            if name := VALUE.get(entity_id.partition(".")[0]):
                for ids in _chunks({row.attributes_id for row in rows if row.attributes_id}):
                    for key, shared in session.execute(
                        select(StateAttributes.attributes_id, StateAttributes.shared_attrs).where(StateAttributes.attributes_id.in_(ids))
                    ):
                        values[key] = json.loads(shared or "{}").get(name)
            steps = _steps(rows, values, entity_id.partition(".")[0] in CAUSED)
            origins = _origins(session, {i for row, *_ in steps for i in (row.context_id_bin, row.context_parent_id_bin) if i})
            result[entity_id] = _join(entity_id.partition(".")[0], steps, origins, bus and (bus[1], bus[0].get(entity_id)), runs)
    return result


def _steps(rows: Iterable[Any], values: dict[int, Any], caused: bool) -> list[tuple[Any, Any, bool]]:
    """Keep the rows in which the state or the value differs from the one before.

    With `caused` also those that may stand for a value which is not recorded, marked as such.
    """
    steps, last, known = [], None, None
    for row in rows:
        if row.state in GONE:
            last = known = None
            continue
        value = values.get(row.attributes_id)
        if last is not None and (row.state != last or None not in (value, known) and value != known):
            steps.append((row, value, False))
        elif caused and last == row.state == "on":
            steps.append((row, value, True))
        last, known = row.state, value
    return steps


def _origins(session: Any, contexts: set[bytes]) -> dict[bytes, dict[str, Any]]:
    """Find the automation, script or schedule behind the contexts."""
    found: dict[bytes, dict[str, Any]] = {}
    for ids in _chunks(contexts):
        for context, kind, shared in session.execute(
            select(Events.context_id_bin, EventTypes.event_type, EventData.shared_data)
            .join(EventTypes, Events.event_type_id == EventTypes.event_type_id)
            .outerjoin(EventData, Events.data_id == EventData.data_id)
            .where(Events.context_id_bin.in_(ids), or_(*(EventTypes.event_type == name for name in ORIGINS)))
            .order_by(Events.time_fired_ts, Events.event_id)
        ):
            data = json.loads(shared or "{}")
            origin = {"k": ORIGINS[kind], "n": data.get("name"), "e": data.get(ATTR_ENTITY_ID), "by": str(data.get("source") or "")[:200]}
            if kind == EVENT:
                origin = {"k": data.get("source")}
            # A script that an automation starts shares its context, the automation came first
            found.setdefault(context, {k: v for k, v in origin.items() if v})
    return found


def _join(
    domain: str,
    steps: list[tuple[Any, Any, bool]],
    origins: dict[bytes, dict[str, Any]],
    wire: tuple[Bus, Net | None] | None,
    runs: list[float],
) -> list[dict[str, Any]]:
    """Name the cause of every change and join the steps of one movement."""
    changes: list[dict[str, Any]] = []
    for row, value, hidden in steps:
        cause: dict[str, Any] = {}
        if row.context_user_id_bin:
            cause = {"k": "user", "u": row.context_user_id_bin.hex()}
        elif origin := origins.get(row.context_id_bin) or origins.get(row.context_parent_id_bin):
            cause = origin
        elif any(0 <= row.last_updated_ts - run < START for run in runs):
            cause = {"k": "itself"}
        if not cause and wire and wire[1] and wire[1].commands:
            cause = wire[0].cause(wire[1].commands, row.last_updated_ts, row.state, hidden) or {}
        elif cause.get("k") == "itself":
            # Unless the bus knows better this is no change, only the first report
            cause = (wire and wire[1] and wire[0].cause(wire[1].commands, row.last_updated_ts, row.state, hidden)) or cause
            if cause["k"] == "itself":
                continue
        if hidden and not cause:
            continue
        now, shown = round(row.last_updated_ts, 1), {} if value is None else {"v": value}
        last = changes[-1] if changes else None
        if (
            last
            and now - last.get("z", last["t"]) < SAME
            and (not cause and (domain in ("cover", "light") or now - last["t"] < ECHO) or all(last.get(k) == cause.get(k) for k in ("k", "u", "e", "a")))
            and (domain in ("cover", "light") and "off" not in (last["s"], row.state) or last["s"] == row.state)
        ):
            last.update({"s": row.state, "z": now, **shown})
        else:
            changes.append({"t": now, "s": row.state, **shown, **({"c": True} if hidden else {}), **cause})
    return changes[-MOST:]
