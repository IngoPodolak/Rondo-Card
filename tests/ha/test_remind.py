"""Reminders, with a clock moved by hand."""

from datetime import timedelta

import pytest
from homeassistant.core import SupportsResponse
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_mock_service

from .test_rondo import at, home  # noqa: F401

OPTIONS = ["inactive", "ready", "run", "finished"]


@pytest.fixture
async def house(home):  # noqa: F811
    """Add windows, appliances, bins, a calendar and the weather."""
    hass = home.hass
    entry = MockConfigEntry(domain="test")
    entry.add_to_hass(hass)
    areas, devices, entities = ar.async_get(hass), dr.async_get(hass), er.async_get(hass)
    kitchen = areas.async_get_or_create("Küche")

    def add(domain, name, device, area=None, **more):
        dev = devices.async_get_or_create(config_entry_id=entry.entry_id, identifiers={("test", device)}, name=device)
        if area:
            devices.async_update_device(dev.id, area_id=area)
        return entities.async_get_or_create(domain, "test", f"{device}-{name}", suggested_object_id=name, config_entry=entry, device_id=dev.id, **more).entity_id

    add("binary_sensor", "kitchen_window", "Contact", kitchen.id)
    add("binary_sensor", "car_window", "Car")
    add("sensor", "dishwasher_state", "Dishwasher", kitchen.id)
    add("binary_sensor", "dishwasher_door", "Dishwasher", original_device_class="door")
    add("sensor", "geschirrspueler", "Geschirrspüler")
    add("sensor", "remote_battery", "Remote", entity_category=er.EntityCategory.DIAGNOSTIC)
    add("sensor", "coffee_state", "Coffee maker")
    put = hass.states.async_set
    put("binary_sensor.kitchen_window", "off", {"device_class": "window"})
    put("binary_sensor.car_window", "off", {"device_class": "window"})
    for name in ("dishwasher_state", "geschirrspueler", "coffee_state"):
        put(f"sensor.{name}", "ready", {"options": OPTIONS})
    put("binary_sensor.dishwasher_door", "off", {"device_class": "door"})
    put("sensor.remote_battery", "8", {"device_class": "battery"})
    put("sensor.house_battery", "3", {"device_class": "battery"})
    put("sensor.paper", "Paper", {"abfallart": "Paper", "anzeigename": "Papier", "datum": "2026-12-22", "termine": ["2026-12-22", "2027-01-19"]})
    put("sensor.organic", "Organic", {"abfallart": "Organic", "anzeigename": "Bio", "datum": "2026-12-22", "termine": ["2026-12-22"]})
    put("calendar.family", "off", {"friendly_name": "Familie"})
    put("weather.home", "cloudy", {"temperature": 4.0, "supported_features": 3})
    home.rain, home.events, home.asked = [], [], []

    async def events(call):
        home.asked.append("calendar")
        return {"calendar.family": {"events": home.events}}

    async def forecast(call):
        home.asked.append("weather")
        return {"weather.home": {"forecast": home.rain}}

    hass.services.async_register("calendar", "get_events", events, supports_response=SupportsResponse.ONLY)
    hass.services.async_register("weather", "get_forecasts", forecast, supports_response=SupportsResponse.ONLY)

    async def on(rid, **more):
        answer = await home.send("reminder", save={"id": rid, "enabled": True, **more})
        assert answer["success"], answer
        await hass.async_block_till_done()

    async def put_(entity, state):
        put(entity, state, hass.states.get(entity).attributes)
        await hass.async_block_till_done()

    home.on, home.put = on, put_
    home.now = lambda: [x["title"][0] for x in home.rondo.reminders.active]
    home.key = lambda i=0: home.rondo.reminders.active[i]["key"]
    return home


async def test_nothing_happens_until_switched_on(house):
    await house.put("binary_sensor.kitchen_window", "on")
    await house.go(at(21, 19))
    assert house.now() == [] and house.asked == []
    assert not any(c["enabled"] for c in house.rondo.reminders.all)
    assert [c["id"] for c in house.rondo.reminders.all] == ["trash", "rain", "done", "event", "open", "battery"]


async def test_bins_in_the_evening(house):
    await house.on("trash")
    await house.go(at(21, 17, 55))
    assert house.now() == []
    await house.go(at(21, 18, 1))
    assert house.now() == ["Papier und Bio rausstellen"]
    assert house.rondo.reminders.active[0]["text"][0] == "Abholung morgen"
    await house.send("remind_answer", key=house.key(), act="later", minutes=60)
    assert house.now() == []
    await house.go(at(21, 19, 5))
    assert house.now() == ["Papier und Bio rausstellen"]
    await house.go(at(21, 22, 10))
    assert house.now() == []  # quiet
    await house.go(at(22, 7, 5))
    assert house.rondo.reminders.active[0]["text"][0] == "Abholung heute"
    await house.send("remind_answer", key=house.key(), act="done")
    await house.go(at(23, 19))
    assert house.now() == []


async def test_bins_in_the_morning_ignore_quiet_hours(house):
    await house.on("trash", when="morning", time="06:30", hide=["sensor.organic"])
    await house.go(at(22, 6, 25))
    assert house.now() == []
    await house.go(at(22, 6, 35))
    assert house.now() == ["Papier rausstellen"]
    await house.go(at(22, 12, 5))
    assert house.now() == []


async def test_rain_and_open_windows(house):
    house.rain = [{"datetime": at(21, 13).isoformat(), "precipitation": 1.2}]
    await house.on("rain")
    assert house.asked == []  # all closed, nobody asks for the forecast
    await house.put("binary_sensor.kitchen_window", "on")
    assert house.now() == []
    await house.go(at(21, 12, 50))
    assert house.now() == ["Fenster zu, es regnet gleich"]
    assert house.rondo.reminders.active[0]["text"][0] == "Küche ist offen, Regen ab {at}"
    await house.send("remind_answer", key=house.key(), act="done")
    assert house.now() == []
    await house.put("binary_sensor.car_window", "on")
    assert house.rondo.reminders.active[0]["text"][0].startswith(("Car und Küche sind offen", "Küche und Car sind offen"))
    await house.go(at(21, 13, 10))
    assert house.now() == ["Fenster zu, es regnet"]
    assert "{at}" not in house.rondo.reminders.active[0]["text"][0]
    await house.send("remind_answer", key=house.key(), act="mute")
    await house.go(at(21, 13, 30))
    assert house.now() == []
    await house.put("binary_sensor.car_window", "off")
    await house.put("binary_sensor.kitchen_window", "off")
    assert house.rondo.reminders.run["opened"] == {}


async def test_dishwasher_until_somebody_empties_it(house):
    """The state lasts five seconds and the door may already be open."""
    await house.on("done")
    await house.put("sensor.dishwasher_state", "run")
    await house.put("binary_sensor.dishwasher_door", "on")
    await house.put("sensor.dishwasher_state", "finished")
    await house.put("sensor.geschirrspueler", "finished")
    await house.put("sensor.dishwasher_state", "ready")
    await house.put("sensor.coffee_state", "finished")
    assert house.now() == ["Geschirrspüler ausräumen"]
    await house.go(at(21, 13))
    assert house.now() == ["Geschirrspüler ausräumen"]
    await house.put("binary_sensor.dishwasher_door", "off")
    assert house.now() == []


async def test_appliance_without_a_device(house):
    house.hass.states.async_set("sensor.dryer", "run", {"options": OPTIONS, "friendly_name": "Trockner"})
    await house.on("done")
    await house.put("sensor.dryer", "finished")
    assert house.now() == ["Trockner ausräumen"]


async def test_finished_survives_a_restart_and_ends_with_the_next_run(house):
    await house.on("done")
    await house.put("sensor.dishwasher_state", "run")
    await house.put("sensor.dishwasher_state", "finished")
    await house.put("sensor.dishwasher_state", "unavailable")
    assert await house.hass.config_entries.async_reload(house.entry.entry_id)
    await house.hass.async_block_till_done()
    house.rondo = house.entry.runtime_data
    assert house.now() == ["Geschirrspüler ausräumen"]
    await house.put("sensor.dishwasher_state", "ready")
    await house.put("sensor.dishwasher_state", "run")
    assert house.now() == []


async def test_events(house):
    house.events = [
        {"start": at(21, 15).isoformat(), "end": at(21, 16).isoformat(), "summary": "Zahnarzt", "location": "Hauptstraße 1\nMusterstadt"},
        {"start": "2026-12-21", "end": "2026-12-22", "summary": "Ganztägig"},
    ]
    await house.on("event")
    await house.go(at(21, 14, 25))
    assert house.now() == []
    await house.go(at(21, 14, 35))
    assert house.now() == ["Zahnarzt"]
    assert house.rondo.reminders.active[0]["text"][0] == "Beginnt um {at}, Hauptstraße 1"
    await house.go(at(21, 15, 10))
    assert house.now() == []


async def test_window_open_for_long_in_the_cold(house):
    await house.on("open")
    await house.put("binary_sensor.kitchen_window", "on")
    await house.put("binary_sensor.car_window", "on")
    await house.go(at(21, 12, 15))
    assert house.now() == []
    await house.go(at(21, 12, 25))
    assert house.now() == ["Fenster offen: Küche"]
    house.hass.states.async_set("weather.home", "sunny", {"temperature": 15.0, "supported_features": 3})
    await house.go(at(21, 12, 30))
    assert house.now() == []


async def test_batteries_once_a_day(house):
    await house.on("battery")
    await house.go(at(21, 18, 5))
    assert house.now() == ["Batterie fast leer"]
    assert house.rondo.reminders.active[0]["text"][0] == "Remote 8 %"  # the battery of the house is none of these
    await house.send("remind_answer", key=house.key(), act="done")
    await house.go(at(22, 17))
    assert house.now() == []
    await house.go(at(22, 18, 5))
    assert house.now() == ["Batterie fast leer"]


@pytest.mark.parametrize(("again", "after"), [("stay", 1), ("once", 0), ("hour", 1)])
async def test_nobody_answers(house, again, after):
    await house.on("trash", again=again)
    await house.go(at(21, 18, 1))
    await house.go(at(21, 18, 20))
    assert len(house.now()) == 1  # not on any screen yet, so it waits
    await house.send("remind_answer", key=house.key(), act="seen")
    await house.go(at(21, 18, 30))
    assert len(house.now()) == (1 if again == "stay" else 0)
    await house.go(at(21, 19, 40))
    assert len(house.now()) == after


async def test_own_reminders(house):
    await house.on("own_plants", title="Blumen gießen", mode="time", time="13:00", days=[0])
    await house.on("own_window", title="Küche lüftet", mode="state", entity="binary_sensor.kitchen_window", state="on", minutes=5)
    await house.put("binary_sensor.kitchen_window", "on")
    await house.go(at(21, 12, 6))
    assert house.now() == ["Küche lüftet"]
    await house.go(at(21, 13, 1))
    assert house.now() == ["Blumen gießen", "Küche lüftet"]
    await house.go(at(22, 13, 1))
    assert house.now() == ["Küche lüftet"]
    await house.send("reminder", remove="own_window")
    assert house.now() == []
    assert not (await house.send("reminder", save={"id": "own_x", "enabled": True}))["success"]
    assert not (await house.send("reminder", save={"id": "other", "enabled": True}))["success"]
    assert not (await house.send("reminder", save={"id": "trash", "push": ["persistent_notification"]}))["success"]


async def test_message_to_a_phone(house):
    calls = async_mock_service(house.hass, "notify", "mobile_app_phone")
    await house.on("trash", push=["mobile_app_phone", "mobile_app_gone"])
    await house.go(at(21, 18, 10))
    assert len(calls) == 1
    assert calls[0].data["title"] in ("Papier und Bio rausstellen", "Put out Papier and Bio")
    action = calls[0].data["data"]["actions"][0]["action"]
    house.hass.bus.async_fire("mobile_app_notification_action", {"action": action})
    await house.hass.async_block_till_done()
    assert house.now() == []
    assert calls[1].data["message"] == "clear_notification"
    await house.go(at(21, 19))
    assert len(calls) == 2


async def test_everybody_answers_but_only_administrators_change(house, hass_ws_client, hass_read_only_access_token):
    await house.on("trash")
    house.ws = await hass_ws_client(house.hass, hass_read_only_access_token)
    await house.go(at(21, 18, 1))
    assert not (await house.send("reminder", save={"id": "trash", "enabled": False}))["success"]
    assert not (await house.send("remind_sources"))["success"]
    assert (await house.send("remind_answer", key=house.key(), act="done"))["success"]
    assert house.now() == []


async def test_car_that_reports_windows_as_text(house):
    """Some cars have no contacts but a sensor with a list of states."""
    entry = MockConfigEntry(domain="test2")
    entry.add_to_hass(house.hass)
    car = dr.async_get(house.hass).async_get_or_create(config_entry_id=entry.entry_id, identifiers={("test2", "car")}, name="Roadster")
    roof = er.async_get(house.hass).async_get_or_create("sensor", "test2", "roof", suggested_object_id="convertible_roof", config_entry=entry, device_id=car.id).entity_id
    house.hass.states.async_set(roof, "closedsecured", {"device_class": "enum", "options": ["closedsecured", "opensecured"]})
    house.hass.states.async_set("weather.home", "rainy", {"temperature": 4.0, "supported_features": 3})
    await house.on("rain")
    assert house.now() == []
    await house.put(roof, "opensecured")
    assert house.rondo.reminders.active[0]["text"][0] == "Roadster ist offen"
    await house.put(roof, "closedsecured")
    assert house.now() == []


async def test_sources(house):
    found = (await house.send("remind_sources"))["result"]
    assert found["trash"] == {"sensor.paper": "Papier", "sensor.organic": "Bio"}
    assert found["rain"] == {"binary_sensor.kitchen_window": "Küche", "binary_sensor.car_window": "Car"}
    assert found["open"] == {"binary_sensor.kitchen_window": "Küche"}
    assert set(found["done"]) == {"sensor.dishwasher_state", "sensor.geschirrspueler"}
    assert found["battery"] == {"sensor.remote_battery": "Remote"}
    assert timedelta(0) < dt_util.utcnow() - at(21, 11)


async def test_tick_off_an_appliance(house, hass_read_only_access_token):
    """A finished appliance disappears on every screen, also when a guest ticks it off."""
    assert (await house.send("job_done", key="sensor.dishwasher_state"))["success"]
    assert set(house.rondo.shown()["jobs"]) == {"sensor.dishwasher_state"} == set(house.rondo.content()["jobs"])
    house.rondo.jobs["sensor.old"] = (dt_util.utcnow() - timedelta(days=2)).isoformat()
    await house.send("job_done", key="sensor.dishwasher_state")
    assert "sensor.old" not in house.rondo.jobs
    assert not (await house.send("job_done", key="sensor.nowhere"))["success"]
