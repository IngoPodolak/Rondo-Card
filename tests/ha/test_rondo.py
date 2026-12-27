"""The clock is moved by hand, so days pass in milliseconds."""

from datetime import datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed, async_mock_service
from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

from homeassistant.core import Context
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

TZ = ZoneInfo("Europe/Berlin")
HEAT = {"hvac_modes": ["off", "heat", "cool"], "min_temp": 7, "max_temp": 30, "temperature": 20.0, "current_temperature": 20.0, "fan_modes": ["low", "high"], "fan_mode": "low"}
RAD, AC, COV, WIN, LAMP = "climate.radiator", "climate.ac", "cover.kitchen", "binary_sensor.window", "light.lamp"


def at(day, hour, minute=0):
    return datetime(2026, 12, day, hour, minute, tzinfo=TZ)  # 21 December 2026 is a Monday


@pytest.fixture
async def home(hass, freezer, hass_ws_client):
    """A small house whose devices do what they are told."""
    await hass.config.async_set_time_zone("Europe/Berlin")
    hass.config.latitude, hass.config.longitude = 50.0, 8.5
    calls = []

    async def device(call):
        for entity in [call.data["entity_id"]] if isinstance(call.data["entity_id"], str) else call.data["entity_id"]:
            calls.append((entity, call.service, {k: v for k, v in call.data.items() if k != "entity_id"}))
            state = hass.states.get(entity)
            attrs, value = dict(state.attributes), state.state
            if call.service == "set_temperature":
                attrs["temperature"] = call.data["temperature"]
            elif call.service == "set_fan_mode":
                attrs["fan_mode"] = call.data["fan_mode"]
            elif call.service == "set_hvac_mode":
                value = call.data["hvac_mode"]
            elif call.service in ("open_cover", "close_cover", "set_cover_position"):
                attrs["current_position"] = {"open_cover": 100, "close_cover": 0}.get(call.service, call.data.get("position"))
                value = "open" if attrs["current_position"] else "closed"
            elif call.service in ("turn_on", "turn_off"):
                value = call.service[5:]
            hass.states.async_set(entity, value, attrs, context=call.context)

    for domain, names in {"cover": ["open_cover", "close_cover", "set_cover_position", "set_cover_tilt_position"], "light": ["turn_on", "turn_off"]}.items():
        for name in names:
            hass.services.async_register(domain, name, device)

    class Home:
        pass

    h = Home()
    h.calls, h.hass, h.freezer = calls, hass, freezer
    for entity in (RAD, AC):
        hass.states.async_set(entity, "heat", HEAT)
    hass.states.async_set(COV, "open", {"supported_features": 15, "current_position": 100})
    hass.states.async_set(LAMP, "off", {"supported_color_modes": ["brightness"]})
    hass.states.async_set(WIN, "off")
    freezer.move_to(at(21, 12))

    async def setup():
        h.entry = MockConfigEntry(domain="rondo", data={})
        h.entry.add_to_hass(hass)
        assert await hass.config_entries.async_setup(h.entry.entry_id)
        await hass.async_block_till_done()
        # The climate platform has registered its own actions, the test devices answer instead
        original = {}
        for name in ("set_temperature", "set_hvac_mode", "set_fan_mode"):
            original[name] = hass.services.async_services_internal()["climate"][name]

        async def climate(call):
            ids = call.data["entity_id"]
            if (ids if isinstance(ids, str) else ids[0]).endswith("_thermostat"):
                await original[call.service].job.target(call)
            else:
                await device(call)

        for name in original:
            hass.services.async_register("climate", name, climate, original[name].schema)
        h.ws = await hass_ws_client(hass)
        h.rondo = h.entry.runtime_data

    async def ws(kind, **data):
        await h.ws.send_json_auto_id({"type": f"rondo/{kind}", **data})
        message = await h.ws.receive_json()
        await hass.async_block_till_done()
        return message

    async def go(moment):
        """Jump minute by minute where something is due."""
        now = dt_util.now()
        while now < moment:
            now = min(now + timedelta(minutes=5), moment)
            freezer.move_to(now)
            async_fire_time_changed(hass, now)
            await hass.async_block_till_done()

    h.setup, h.send, h.go = setup, ws, go
    await setup()
    return h


def plan(kind, entities, points, **more):
    return {"id": f"{kind}:x", "kind": kind, "entities": entities, "programs": [{"days": list(range(7)), "points": points}], **more}


DAY = [{"t": 360, "v": 22.5}, {"t": 510, "v": 20}, {"t": 990, "v": 22, "fan": "high"}, {"t": 1350, "v": 17}]


def temp(home, entity=RAD):
    return home.hass.states.get(entity).attributes["temperature"]


async def test_heating_follows_the_day(home):
    assert (await home.send("plans", save=[plan("heat", [RAD], DAY)]))["success"]
    assert temp(home) == 20  # Saved at noon: the running point holds at once
    await home.go(at(21, 16, 25))
    assert temp(home) == 20
    await home.go(at(21, 16, 31))
    assert temp(home) == 22 and home.hass.states.get(RAD).attributes["fan_mode"] == "high"
    await home.go(at(22, 6, 1))
    assert temp(home) == 22.5
    assert home.rondo.plans.content()["heat:x"]["state"]["next"]["v"] == 20


async def test_switch_turns_a_plan_off_and_on(home):
    await home.send("plans", save=[plan("heat", [RAD], DAY)])
    switch = next(s for s in home.hass.states.async_all("switch"))
    assert switch.state == "on" and "radiator" in switch.name
    await home.hass.services.async_call("switch", "turn_off", {"entity_id": switch.entity_id}, blocking=True)
    await home.go(at(21, 17))
    assert temp(home) == 20 and home.hass.states.get(switch.entity_id).state == "off"
    await home.hass.services.async_call("switch", "turn_on", {"entity_id": switch.entity_id}, blocking=True)
    await home.hass.async_block_till_done()
    assert temp(home) == 22
    await home.send("plans", remove=["heat:x"])
    assert home.hass.states.get(switch.entity_id) is None


async def test_pause_ends_by_itself(home):
    await home.send("plans", save=[plan("heat", [RAD], DAY)])
    await home.send("plan_state", plan_id="heat:x", pause=at(22, 0).isoformat())
    await home.go(at(21, 23))
    assert temp(home) == 20 and home.rondo.plans.blocked("heat:x") == "pause"
    await home.go(at(22, 0, 5))
    assert temp(home) == 17 and home.rondo.plans.blocked("heat:x") is None


async def test_by_hand_until_the_next_point(home):
    await home.send("plans", save=[plan("heat", [RAD], DAY)])
    home.hass.states.async_set(RAD, "heat", {**HEAT, "temperature": 24.0})
    await home.go(at(21, 16, 20))
    assert temp(home) == 24
    await home.go(at(21, 16, 31))
    assert temp(home) == 22


async def test_switched_off_by_hand_stays_off_until_morning(home):
    await home.send("plans", save=[plan("heat", [RAD], DAY)])
    await home.go(at(21, 13))
    home.hass.states.async_set(RAD, "off", HEAT, context=Context())
    await home.hass.async_block_till_done()
    await home.go(at(21, 23))
    assert home.hass.states.get(RAD).state == "off" and home.rondo.plans.blocked("heat:x") == "manual"
    await home.go(at(22, 6, 1))
    assert home.hass.states.get(RAD).state == "heat" and temp(home) == 22.5


async def test_conditions_stop_heating_after_a_while(home):
    home.hass.states.async_set("sensor.price", "0.3")
    await home.send("plans", save=[plan("heat", [AC], DAY, conditions=[{"entity": "sensor.price", "below": 0.6}])])
    home.hass.states.async_set("sensor.price", "0.8")
    await home.hass.async_block_till_done()
    assert home.hass.states.get(AC).state == "heat"
    await home.go(at(21, 12, 10))
    assert home.hass.states.get(AC).state == "off" and home.rondo.plans.blocked("heat:x") == "condition"
    home.hass.states.async_set("sensor.price", "0.4")
    await home.go(at(21, 12, 20))
    assert home.hass.states.get(AC).state == "heat"
    home.hass.states.async_set("sensor.price", "unavailable")
    await home.go(at(21, 12, 30))
    assert home.hass.states.get(AC).state == "heat"  # A missing reading never blocks


async def test_shades_follow_the_sun_and_do_not_jump(home):
    await home.send("plans", save=[plan("cover", [COV], [{"sun": "rise", "v": 100}, {"sun": "set", "o": 30, "v": 0}])])
    home.hass.states.async_set(COV, "open", {"supported_features": 15, "current_position": 60})
    assert not home.calls  # Saving moves nothing
    sunset = dt_util.as_local(home.rondo.plans.next(home.rondo.plans.data["cover:x"], dt_util.utcnow())[0])
    assert (sunset.hour, sunset.minute // 10) in ((16, 5), (17, 0))
    await home.go(sunset - timedelta(minutes=2))
    assert not home.calls
    await home.go(sunset + timedelta(minutes=1))
    assert home.calls == [(COV, "close_cover", {})]


async def test_open_window_keeps_the_shade_up(home):
    await home.send("plans", save=[plan("cover", [COV], [{"t": 480, "v": 100}, {"t": 1080, "v": 0}], windows=[WIN])])
    home.hass.states.async_set(WIN, "on")
    await home.go(at(21, 18, 5))
    assert not home.calls and home.rondo.plans.blocked("cover:x") == "window"
    home.hass.states.async_set(WIN, "off")
    await home.hass.async_block_till_done()
    assert home.calls == [(COV, "close_cover", {})]


async def test_garage_is_never_moved(home):
    home.hass.states.async_set("cover.garage", "closed", {"supported_features": 15, "current_position": 0, "device_class": "garage"})
    await home.send("plans", save=[plan("cover", ["cover.garage"], [{"t": 780, "v": 100}])])
    await home.go(at(21, 13, 5))
    assert not home.calls


async def test_device_plan_wins_over_room(home):
    room = {**plan("heat", [RAD, AC], DAY), "id": "heat:living", "area": "living"}
    own = {**plan("heat", [AC], [{"t": 0, "v": 24}]), "id": "heat:climate.ac"}
    await home.send("plans", save=[room, own])
    await home.go(at(21, 16, 31))
    assert temp(home) == 22 and temp(home, AC) == 24


async def test_house_moves_all_plans(home):
    await home.send("plans", save=[plan("heat", [RAD], DAY)])
    await home.send("house", offset=0.5)
    assert temp(home) == 20.5
    await home.hass.services.async_call("rondo", "set_house", {"mode": "holiday"}, blocking=True)
    await home.hass.async_block_till_done()
    assert temp(home) == 16
    await home.go(at(21, 17))
    assert temp(home) == 16
    await home.send("house", mode="home")
    assert temp(home) == 22.5


async def test_restart_catches_up(home):
    await home.send("plans", save=[plan("heat", [RAD], DAY), {**plan("cover", [COV], [{"t": 480, "v": 100}, {"t": 1080, "v": 0}]), "id": "cover:x"}])
    await home.hass.config_entries.async_unload(home.entry.entry_id)
    home.freezer.move_to(at(21, 18, 30))
    home.calls.clear()
    await home.hass.config_entries.async_setup(home.entry.entry_id)
    await home.hass.async_block_till_done()
    assert temp(home) == 22 and (COV, "close_cover", {}) in home.calls
    await home.hass.config_entries.async_unload(home.entry.entry_id)
    home.calls.clear()
    await home.hass.config_entries.async_setup(home.entry.entry_id)
    await home.hass.async_block_till_done()
    assert not home.calls  # Nothing was missed the second time


async def test_shades_missed_long_ago_stay(home):
    await home.send("plans", save=[plan("cover", [COV], [{"t": 480, "v": 100}, {"t": 780, "v": 0}])])
    await home.hass.config_entries.async_unload(home.entry.entry_id)
    home.freezer.move_to(at(21, 20))
    await home.hass.config_entries.async_setup(home.entry.entry_id)
    await home.hass.async_block_till_done()
    assert not home.calls


async def test_device_that_was_away_gets_its_value(home):
    await home.send("plans", save=[plan("heat", [RAD], DAY)])
    home.hass.states.async_set(RAD, "unavailable")
    await home.go(at(21, 16, 31))
    home.hass.states.async_set(RAD, "heat", HEAT)
    await home.hass.async_block_till_done()
    assert temp(home) == 22


async def test_holiday_counts_as_sunday(home):
    week = {**plan("heat", [RAD], DAY), "programs": [{"days": [0, 1, 2, 3, 4, 5], "points": DAY}, {"days": [6], "points": [{"t": 0, "v": 23}]}]}
    home.hass.states.async_set("binary_sensor.workday_sensor", "off")
    await home.send("plans", save=[week])
    assert temp(home) == 23


async def test_light(home):
    await home.send("plans", save=[plan("light", [LAMP], [{"t": 1020, "v": 40}, {"t": 1380, "v": 0}])])
    await home.go(at(21, 17, 1))
    assert home.calls == [(LAMP, "turn_on", {"brightness_pct": 40})]


@pytest.mark.parametrize("bad", [[{"v": 20}], [{"t": 5, "sun": "rise", "v": 20}], [{"t": 1500, "v": 20}], []])
async def test_wrong_plans_are_refused(home, bad):
    assert not (await home.send("plans", save=[plan("heat", [RAD], bad)]))["success"]
    assert not (await home.send("plans", save=[plan("heat", ["lock.door"], DAY)]))["success"]


async def test_only_administrators_change(home, hass_ws_client, hass_read_only_access_token):
    await home.send("plans", save=[plan("heat", [RAD], DAY)])
    home.ws = await hass_ws_client(home.hass, hass_read_only_access_token)
    assert not (await home.send("plans", remove=["heat:x"]))["success"]
    assert not (await home.send("plan_state", plan_id="heat:x", enabled=False))["success"]
    assert not (await home.send("house", offset=3))["success"]
    assert not (await home.send("thermostat", area_id="a", config=None))["success"]


# ---------- Room thermostat ----------
@pytest.fixture
async def room(home):
    home.hass.states.async_set("sensor.room", "21.0")
    assert (await home.send("thermostat", area_id="living", config={"heat": [RAD], "assist": [AC], "cool": [AC], "sensor": "sensor.room", "windows": [WIN]}))["success"]
    home.id = home.rondo.shown()["thermostats"]["living"]["entity_id"]

    async def set_(service, **data):
        await home.hass.services.async_call("climate", service, {"entity_id": home.id, **data}, blocking=True)
        await home.hass.async_block_till_done()

    home.set = set_
    return home


def mode(home, entity):
    return home.hass.states.get(entity).state


async def test_room_shares_the_work(room):
    state = room.hass.states.get(room.id)
    assert state.state == "heat" and state.attributes["temperature"] == 20 and state.attributes["current_temperature"] == 21
    await room.set("set_temperature", temperature=22)
    assert temp(room) == 22 and mode(room, AC) == "off"  # One degree is no reason to help
    await room.set("set_temperature", temperature=23)
    assert mode(room, AC) == "heat" and temp(room, AC) == 23
    room.hass.states.async_set("sensor.room", "22.5")
    await room.hass.async_block_till_done()
    assert mode(room, AC) == "heat"
    room.hass.states.async_set("sensor.room", "22.9")
    await room.hass.async_block_till_done()
    assert mode(room, AC) == "off" and mode(room, RAD) == "heat"


async def test_room_never_heats_and_cools(room):
    await room.set("set_hvac_mode", hvac_mode="cool")
    assert mode(room, AC) == "cool" and mode(room, RAD) == "off"
    await room.set("set_hvac_mode", hvac_mode="heat_cool")
    assert mode(room, AC) == "off" and mode(room, RAD) == "heat"
    room.hass.states.async_set("sensor.room", "24")
    await room.hass.async_block_till_done()
    assert mode(room, AC) == "cool" and mode(room, RAD) == "off"


async def test_room_rests_while_the_window_is_open(room):
    room.hass.states.async_set(WIN, "on")
    await room.hass.async_block_till_done()
    assert mode(room, RAD) == "heat"
    await room.go(at(21, 12, 5))
    assert mode(room, RAD) == "off" and room.hass.states.get(room.id).attributes["window_open"]
    room.hass.states.async_set(WIN, "off")
    await room.go(at(21, 12, 6))
    assert mode(room, RAD) == "heat"


async def test_room_with_a_plan(room):
    await room.send("plans", save=[plan("heat", [room.id], DAY)])
    await room.go(at(21, 16, 31))
    assert room.hass.states.get(room.id).attributes["temperature"] == 22 and temp(room) == 22


async def test_room_can_be_removed(room):
    await room.send("thermostat", area_id="living", config=None)
    assert room.hass.states.get(room.id) is None


async def test_room_cannot_contain_itself(room):
    assert not (await room.send("thermostat", area_id="other", config={"heat": [room.id]}))["success"]


async def test_detector_lock(home):
    async_mock_service(home.hass, "switch", "turn_on")
    async_mock_service(home.hass, "switch", "turn_off")
    home.hass.states.async_set("switch.lock", "off")
    await home.hass.services.async_call("rondo", "lock", {"entity_id": "switch.lock", "duration": 600}, blocking=True)
    assert "switch.lock" in home.rondo.locks.data
    home.hass.states.async_set("switch.lock", "on")
    await home.go(at(21, 12, 15))
    assert not home.rondo.locks.data


async def causes(home, *ids):
    await async_wait_recording_done(home.hass)
    return (await home.send("causes", entity_ids=list(ids)))["result"]["changes"]


async def test_causes_of_changed_values(recorder_mock, home, hass_admin_user):
    home.freezer.tick(600)
    hass, user = home.hass, Context(user_id=hass_admin_user.id)
    await hass.services.async_call("climate", "set_temperature", {"entity_id": RAD, "temperature": 23}, blocking=True, context=user)
    auto = Context()
    hass.bus.async_fire("automation_triggered", {"name": "Evening", "entity_id": "automation.evening", "source": "state of binary_sensor.motion"}, context=auto)
    hass.bus.async_fire("script_started", {"name": "Cosy", "entity_id": "script.cosy"}, context=auto)
    await hass.services.async_call("light", "turn_on", {"entity_id": LAMP}, blocking=True, context=Context(parent_id=auto.id))
    hass.states.async_set(COV, "closed", {"supported_features": 15, "current_position": 0})
    await hass.async_block_till_done()
    got = await causes(home, RAD, LAMP, COV)
    assert [(c["k"], c["u"], c["v"]) for c in got[RAD]] == [("user", hass_admin_user.id, 23)]
    assert [(c["k"], c["e"], c["n"], c["by"], c["s"]) for c in got[LAMP]] == [
        ("automation", "automation.evening", "Evening", "state of binary_sensor.motion", "on")
    ]
    assert len(got[COV]) == 1 and "k" not in got[COV][0]


async def test_causes_join_steps_and_skip_gaps(recorder_mock, home):
    home.freezer.tick(600)
    hass = home.hass
    for position in (80, 60, 40):
        hass.states.async_set(COV, "open", {"current_position": position})
    hass.states.async_set(LAMP, "unavailable")
    hass.states.async_set(LAMP, "off")
    await hass.async_block_till_done()
    got = await causes(home, COV, LAMP)
    assert [c["v"] for c in got[COV]] == [40]
    assert got[LAMP] == []


async def test_causes_know_the_schedule_and_keep_nothing(recorder_mock, home, hass_storage):
    await home.send("plans", save=[plan("cover", [COV], [{"t": 420, "v": 100}, {"t": 1080, "v": 0}])])
    await home.go(at(21, 18, 5))
    assert [c["k"] for c in (await causes(home, COV))[COV]] == ["plan"]
    assert await home.hass.config_entries.async_reload(home.entry.entry_id)
    await home.hass.async_block_till_done()
    assert [c["k"] for c in (await causes(home, COV))[COV]] == ["plan"]
    assert "rondo.causes" not in hass_storage


async def test_causes_do_not_blame_people_for_the_device(recorder_mock, home, hass_admin_user):
    home.freezer.tick(600)
    hass, user = home.hass, Context(user_id=hass_admin_user.id)
    await hass.services.async_call("climate", "set_temperature", {"entity_id": RAD, "temperature": 23}, blocking=True, context=user)
    home.freezer.tick(30)
    hass.states.async_set(RAD, "heat", {**HEAT, "temperature": 21})
    await hass.async_block_till_done()
    assert [(c.get("k"), c["v"]) for c in (await causes(home, RAD))[RAD]] == [("user", 23), (None, 21)]


async def test_causes_of_a_new_brightness(recorder_mock, home, hass_admin_user):
    home.freezer.tick(600)
    hass = home.hass
    hass.states.async_set(LAMP, "on", {"mark": 1})
    home.freezer.tick(300)
    hass.states.async_set(LAMP, "on", {"mark": 2})  # Reported by the lamp, nobody asked for it
    home.freezer.tick(300)
    hass.states.async_set(LAMP, "on", {"mark": 3}, context=Context(user_id=hass_admin_user.id))
    await hass.async_block_till_done()
    assert [(c.get("k"), c["s"], c.get("c")) for c in (await causes(home, LAMP))[LAMP]] == [(None, "on", None), ("user", "on", True)]


async def test_causes_skip_what_a_start_reports(recorder_mock, home):
    hass = home.hass
    await async_wait_recording_done(hass)
    begun = recorder_mock.recorder_runs_manager.recording_start
    for second, state in ((60, "on"), (400, "off")):
        home.freezer.move_to(begun + timedelta(seconds=second))
        hass.states.async_set(LAMP, state)
    await hass.async_block_till_done()
    assert [c["s"] for c in (await causes(home, LAMP))[LAMP]] == ["off"]


async def test_causes_without_a_database(home):
    assert (await home.send("causes", entity_ids=[LAMP]))["error"]["code"] == "not_found"