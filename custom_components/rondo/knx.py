"""Tell which device on the KNX bus switched a lamp, a shutter or an outlet.

A detector and a button often switch the same channel directly, and Home Assistant only sees the status that comes
back. Every telegram names its sender though, and the KNX integration keeps the telegrams for some days. Rondo only
reads them, together with the ETS project if there is one. Without KNX nothing here is used.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right
from dataclasses import dataclass, field
from datetime import datetime
import logging
import re
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

_LOGGER = logging.getLogger(__name__)
DOMAINS = ("light", "switch", "cover", "fan")
MOVES = ("motion", "occupancy", "presence")
BEFORE, AFTER = 15, 0.5  # Seconds from the command to the status (a DALI gateway takes its time), and how much later a command may be noted
RELAY = 1.5  # Seconds in which a detector passes a button on
MOTION = re.compile(r"pr(ä|ae|a)senz|presence|bewegung|motion|occupancy|melder|detector|^pm[ _]?\d|\bpm \d|^pm_", re.I)
BUTTON = re.compile(r"tast(er|e|en|sensor)\b|\being[aä]ng|button|push|binary input|touch|\binput|rocker|wippe", re.I)
STATUS = re.compile(r"status|r(ü|ue)ckmeld|feedback|\bstate\b", re.I)
PART = re.compile(r"^.*?\d+(/\d+)?")
MOST = 60_000


@dataclass
class Tele:
    """A telegram that wants something."""

    t: float
    ga: str
    source: str
    own: bool  # Sent by Home Assistant
    main: int | None
    on: bool | None


@dataclass
class Net:
    """How one entity hangs on the bus."""

    commands: set[str] = field(default_factory=set)
    status: set[str] = field(default_factory=set)


def _part(obj: dict[str, Any]) -> str | None:
    """Return what the objects of one channel have in common."""
    if obj.get("channel"):
        return str(obj["channel"])
    found = PART.match(obj.get("text") or "")
    return found[0] if found else None


def net(addresses: set[str], project: dict[str, Any] | None) -> Net:
    """Find the addresses that switch an entity, also those Home Assistant itself does not use."""
    result = Net(set(addresses))
    objects = list((project or {}).get("communication_objects", {}).values())
    heard = {link for obj in objects if obj["flags"]["write"] and not obj["flags"]["transmit"] for link in obj["group_address_links"]}
    for obj in objects:
        links, flags = set(obj["group_address_links"]), obj["flags"]
        if not links & addresses:
            continue
        says = bool(STATUS.search(f"{obj.get('text') or ''} {obj.get('function_text') or ''}"))
        if flags["write"] and not flags["transmit"]:
            # A detector listens to the status of the lamp too, that is no command
            result.commands |= set() if says else links
        elif flags["transmit"] and not flags["write"] and (says or not links & heard) and (part := _part(obj)):
            # The status of an actuator: what its channel listens to are the commands
            same = [
                other for other in objects
                if other["device_address"] == obj["device_address"] and _part(other) == part and other["flags"]["write"] and not other["flags"]["transmit"]
            ]
            if same:
                result.status |= links
                for other in same:
                    result.commands |= set(other["group_address_links"])
    result.commands -= result.status
    return result


class Bus:
    """The telegrams of a period and what is known about their senders."""

    def __init__(self, telegrams: list[Tele], project: dict[str, Any] | None, detectors: set[str], status: set[str]) -> None:
        """Sort them by address."""
        self.first = min((x.t for x in telegrams), default=float("inf"))
        self.by: dict[str, list[Tele]] = {}
        for tele in sorted(telegrams, key=lambda x: x.t):
            self.by.setdefault(tele.ga, []).append(tele)
        self.detectors = detectors
        self.devices = (project or {}).get("devices", {})
        self.outputs: dict[tuple[str, str], str] = {}
        self.inputs: dict[str, set[str]] = {}
        for obj in (project or {}).get("communication_objects", {}).values():
            device, links = obj["device_address"], obj["group_address_links"]
            if obj["flags"]["write"] and any(d["main"] == 1 for d in obj["dpts"]):
                self.inputs.setdefault(device, set()).update(set(links) - status)
            if obj["flags"]["transmit"]:
                for link in links:
                    self.outputs[device, link] = f"{obj.get('text') or ''} {obj.get('function_text') or ''}"

    def _last(self, addresses: set[str], start: float, end: float, ok: Any) -> Tele | None:
        best = None
        for address in addresses:
            row = self.by.get(address, [])
            for tele in reversed(row[bisect_left(row, start, key=lambda x: x.t) : bisect_right(row, end, key=lambda x: x.t)]):
                if ok(tele):
                    if best is None or tele.t > best.t:
                        best = tele
                    break
        return best

    def _name(self, address: str) -> str:
        device = self.devices.get(address) or {}
        return str(device.get("description") or device.get("name") or "").strip()[:60]

    def _moves(self, tele: Tele) -> bool:
        return tele.source in self.detectors or bool(
            MOTION.search(self._name(tele.source)) or MOTION.search(self.outputs.get((tele.source, tele.ga), ""))
        )

    def cause(self, commands: set[str], when: float, state: str, value_only: bool) -> dict[str, Any] | None:
        """Return who sent the command behind a change, or nothing if the bus does not tell."""
        want = {"on": True, "off": False}.get(state)

        def _fits(tele: Tele) -> bool:
            return tele.main != 1 if value_only else tele.main != 1 or want is None or tele.on is None or tele.on == want

        if (tele := self._last(commands, when - BEFORE, when + AFTER, _fits)) is None:
            # Within the kept telegrams the bus is sure that nobody asked for it
            return {"k": "itself"} if when - BEFORE > self.first and not value_only else None
        # A button may be wired through the detector, which then only passes it on
        first = self._last(
            self.inputs.get(tele.source, set()), tele.t - RELAY, tele.t, lambda x: x.source != tele.source
        )
        if first and not (self._moves(tele) and self._moves(first)):
            tele = first
        if tele.own:
            return {"k": "home"}
        text = f"{self._name(tele.source)} {self.outputs.get((tele.source, tele.ga), '')}"
        kind = "detector" if self._moves(tele) else "button" if BUTTON.search(text) else "bus"
        return {"k": kind, "a": tele.source, **({"n": name} if (name := self._name(tele.source)) else {})}


async def async_bus(hass: HomeAssistant, entity_ids: list[str], start: float) -> tuple[dict[str, Net], Bus] | None:
    """Read what the bus knows about the entities. Nothing without KNX, or if its inner parts have changed."""
    if "knx" not in hass.config.components:
        return None
    registry = er.async_get(hass)
    wanted = {
        entity_id: entry for entity_id in entity_ids
        if entity_id.partition(".")[0] in DOMAINS and (entry := registry.async_get(entity_id)) and entry.platform == "knx"
    }
    if not wanted:
        return None
    try:
        from homeassistant.components.knx.const import KNX_MODULE_KEY  # noqa: PLC0415
        from knx_telegram_store import TelegramQuery  # noqa: PLC0415

        module = hass.data[KNX_MODULE_KEY]
        if (store := module.telegrams.store) is None:
            return None
        project = await module.project.get_knxproject()
        addresses: dict[tuple[str, str], set[str]] = {}
        for address, entities in module.get_group_address_entities().items():
            for entity in entities:
                addresses.setdefault((entity["platform"], entity["unique_id"]), set()).add(address)
        nets = {entity_id: net(addresses.get((entry.domain, entry.unique_id), set()), project) for entity_id, entry in wanted.items()}
        commands: set[str] = set().union(*(n.commands for n in nets.values()))
        status: set[str] = set().union(*(n.status for n in nets.values()))
        # Who reports presence is a detector, even if the project does not know the device yet
        presence = {
            address for (platform, unique_id), found in addresses.items() if platform == "binary_sensor"
            and (entity_id := registry.async_get_entity_id("binary_sensor", "knx", unique_id))
            and (state := hass.states.get(entity_id)) and state.attributes.get("device_class") in MOVES
            for address in found
        } - commands
        inputs = {
            link for obj in (project or {}).get("communication_objects", {}).values() if obj["flags"]["write"] and any(d["main"] == 1 for d in obj["dpts"])
            and any(o["device_address"] == obj["device_address"] and o["flags"]["transmit"] and commands & set(o["group_address_links"]) for o in _senders(project))
            for link in obj["group_address_links"]
        }

        async def _query(destinations: set[str]) -> list[Any]:
            if not destinations:
                return []
            query = TelegramQuery(
                destinations=sorted(destinations), telegram_types=["GroupValueWrite"], limit=MOST,
                start_time=datetime.fromtimestamp(start - 5, dt_util.UTC),
            )
            return (await store.query(query, flush_first=True)).telegrams

        found = [_tele(x) for x in await _query(commands | inputs - status)]
        detectors = {x.source for x in await _query(presence) if x.direction != "Outgoing"}
        return nets, Bus(found, project, detectors, status)
    except Exception as err:  # noqa: BLE001 - these are inner parts of another integration
        _LOGGER.debug("KNX does not tell who switched: %s", err)
        return None


def _senders(project: dict[str, Any] | None) -> list[dict[str, Any]]:
    return [obj for obj in (project or {}).get("communication_objects", {}).values() if obj["flags"]["transmit"]]


def _tele(stored: Any) -> Tele:
    payload = stored.payload
    bit = bool(payload) if isinstance(payload, int) else None
    return Tele(stored.timestamp.timestamp(), stored.destination, stored.source, stored.direction == "Outgoing", stored.dpt_main if stored.dpt_main is not None else (1 if isinstance(payload, int) and payload < 2 else None), bit)
