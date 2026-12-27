"""An invented small KNX house: a detector, a button wired through it, a second button and an actuator."""

from datetime import UTC, datetime
import sys
from types import ModuleType, SimpleNamespace

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

from homeassistant.helpers import entity_registry as er

from custom_components.rondo.knx import Bus, Tele, net


def obj(device, text, function, main, flags, *links, channel=None):
    return {
        "device_address": device, "text": text, "function_text": function, "channel": channel, "dpts": [{"main": main, "sub": None}],
        "flags": {"write": "W" in flags, "transmit": "T" in flags}, "group_address_links": list(links),
    }


PROJECT = {
    "devices": {"1.1.2": {"name": "Binary input"}, "1.1.3": {"name": "Presence detector"}, "1.1.4": {"name": "Actuator"}, "1.1.5": {"name": "Binary input"}, "1.1.6": {"name": "Module"}},
    "communication_objects": dict(enumerate([
        obj("1.1.4", "Group 1", "On/off", 1, "W", "1/0/1", "1/0/9", channel="CH-1"),
        obj("1.1.4", "Group 1", "Status", 1, "T", "1/5/1", channel="CH-1"),
        obj("1.1.4", "Group 2", "On/off", 1, "W", "1/0/2", channel="CH-2"),
        obj("1.1.3", "Channel 1 on/off", "On/off", 1, "T", "1/0/1"),
        obj("1.1.3", "Channel 1 external", "On/off", 1, "W", "4/4/1"),
        obj("1.1.3", "Channel 1 actuator status", "", 1, "W", "1/5/1"),
        obj("1.1.2", "Input 1", "Switch", 1, "T", "4/4/1"),
        obj("1.1.5", "Input 2", "Switch", 1, "T", "1/0/9"),
    ])),
}
OWN = {"4/4/1", "1/5/1"}


def test_addresses_of_a_lamp():
    found = net(OWN, PROJECT)
    assert found.commands == {"4/4/1", "1/0/1", "1/0/9"}
    assert found.status == {"1/5/1"}
    assert net(OWN, None).commands == OWN


def test_who_switched():
    def tele(t, ga, source, on, own=False):
        return Tele(t, ga, source, own, 1, on)

    wire = net(OWN, PROJECT)
    bus = Bus(
        [
            tele(0, "1/0/2", "1.1.5", True),
            tele(100, "1/0/1", "1.1.3", True), tele(200, "1/0/1", "1.1.3", False),
            tele(300, "4/4/1", "1.1.2", True), tele(300.1, "1/0/1", "1.1.3", True),
            tele(400, "1/0/9", "1.1.5", False),
            tele(500, "4/4/1", "1.1.254", True, True), tele(500.1, "1/0/1", "1.1.3", True),
            tele(600, "1/0/9", "1.1.8", False),
        ],
        PROJECT, {"1.1.8"}, wire.status,
    )

    def who(t, state):
        found = bus.cause(wire.commands, t, state, False)
        return found["k"], found.get("a")

    assert who(108, "on") == ("detector", "1.1.3")  # A gateway may answer late
    assert who(203, "off") == ("detector", "1.1.3")
    assert who(303, "on") == ("button", "1.1.2")  # Passed on by the detector
    assert who(403, "off") == ("button", "1.1.5")
    assert who(503, "on") == ("home", None)
    assert who(603, "off") == ("detector", "1.1.8")  # Known only because it reports presence
    assert who(603, "on") == ("itself", None)
    assert bus.cause(wire.commands, 5, "on", False) is None  # Older than what is kept


async def test_causes_ask_the_bus(recorder_mock, hass, hass_ws_client, monkeypatch, freezer):
    now = freezer.time_to_freeze if hasattr(freezer, "time_to_freeze") else datetime.now(UTC)
    base = now.replace(tzinfo=UTC).timestamp() + 1000
    entry = MockConfigEntry(domain="knx")
    entry.add_to_hass(hass)
    registry = er.async_get(hass)
    registry.async_get_or_create("light", "knx", "lamp", suggested_object_id="hall", config_entry=entry)

    class Store:
        async def query(self, query, flush_first):
            all_ = [("1/0/1", "1.1.3", 1, base), ("4/4/1", "1.1.2", 0, base + 100), ("1/0/1", "1.1.3", 0, base + 100.1)]
            return SimpleNamespace(telegrams=[
                SimpleNamespace(destination=g, source=s, payload=p, dpt_main=1, direction="Incoming", timestamp=datetime.fromtimestamp(t, UTC))
                for g, s, p, t in all_ if g in query.destinations
            ])

    async def project():
        return PROJECT

    lib, const = ModuleType("knx_telegram_store"), ModuleType("homeassistant.components.knx.const")
    lib.TelegramQuery, const.KNX_MODULE_KEY = SimpleNamespace, "knx"
    monkeypatch.setitem(sys.modules, "knx_telegram_store", lib)
    monkeypatch.setitem(sys.modules, "homeassistant.components.knx", ModuleType("homeassistant.components.knx"))
    monkeypatch.setitem(sys.modules, "homeassistant.components.knx.const", const)
    hass.data["knx"] = SimpleNamespace(
        telegrams=SimpleNamespace(store=Store()), project=SimpleNamespace(get_knxproject=project),
        get_group_address_entities=lambda: {ga: [{"platform": "light", "unique_id": "lamp"}] for ga in OWN},
    )
    rondo = MockConfigEntry(domain="rondo", data={})
    rondo.add_to_hass(hass)
    assert await hass.config_entries.async_setup(rondo.entry_id)
    hass.config.components.add("knx")
    hass.states.async_set("light.hall", "off")
    for second, state in ((3, "on"), (103, "off")):
        freezer.move_to(datetime.fromtimestamp(base + second, UTC))
        hass.states.async_set("light.hall", state)
    await hass.async_block_till_done()
    await async_wait_recording_done(hass)
    ws = await hass_ws_client(hass)

    async def ask():
        await ws.send_json_auto_id({"type": "rondo/causes", "entity_ids": ["light.hall"]})
        return [(c["s"], c.get("k"), c.get("a")) for c in (await ws.receive_json())["result"]["changes"]["light.hall"]]

    assert await ask() == [("on", "detector", "1.1.3"), ("off", "button", "1.1.2")]
    hass.data["knx"] = None  # Another version of the KNX integration must not break anything
    assert await ask() == [("on", None, None), ("off", None, None)]
