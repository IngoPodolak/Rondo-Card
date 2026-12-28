"""Rondo: shared rooms, timed detector locks and the card itself."""

from __future__ import annotations

from datetime import datetime, time, timedelta
from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_ENTITY_ID, Platform, UnitOfTemperature
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration
from homeassistant.util import dt as dt_util

from .causes import LONGEST, announce, async_read
from .const import CARD, DOMAIN, SIGNAL, SIGNAL_ENTITIES, STORE_KEY, STORE_VERSION, URL
from .covers import CoverView, ws_covers
from .logos import KEY as LOGO_KEY, ws_logo
from .locks import Locks
from .plans import HOUSE, PLAN, Plans
from .remind import REMINDER, Reminders

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
MAX_ROOM = 64 * 1024
PLATFORMS = [Platform.CLIMATE, Platform.SWITCH]
MODES = ["home", "away", "night", "holiday"]
OFFSET = vol.All(vol.Coerce(float), vol.Range(min=-5, max=5))
THERMOSTAT = vol.Schema(
    {
        vol.Optional("heat", default=list): cv.entities_domain("climate"),
        vol.Optional("assist", default=list): cv.entities_domain("climate"),
        vol.Optional("cool", default=list): cv.entities_domain("climate"),
        vol.Optional("windows", default=list): cv.entities_domain("binary_sensor"),
        vol.Optional("sensor"): cv.entity_id,
        vol.Optional("boost", default=1.5): vol.All(vol.Coerce(float), vol.Range(min=0.5, max=5)),
        vol.Optional("pause", default=True): bool,
    }
)

TARGET = {
    vol.Required(ATTR_ENTITY_ID): cv.entities_domain(["switch", "input_boolean", "automation"]),
    vol.Optional("invert", default=False): cv.boolean,
}
LOCK = vol.Schema(
    {
        **TARGET,
        vol.Exclusive("duration", "end"): vol.All(cv.positive_time_period, vol.Range(min=timedelta(seconds=1))),
        vol.Exclusive("until", "end"): cv.time,
    }
)

type RondoEntry = ConfigEntry[Rondo]


class Rondo:
    """Everything Rondo keeps."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Set up empty."""
        self.hass = hass
        self.store: Store[dict[str, Any]] = Store(hass, STORE_VERSION, STORE_KEY)
        self.rooms: dict[str, dict[str, Any]] = {}
        self.thermostats: dict[str, dict[str, Any]] = {}
        self.locks = Locks(hass, {}, self.save)
        self.plans = Plans(hass, {}, {}, {**HOUSE, "temps": dict(HOUSE["temps"])}, self.save)
        self.reminders = Reminders(hass, self.save)
        self.jobs: dict[str, str] = {}

    async def load(self) -> None:
        """Read the store of Home Assistant."""
        self.plans.context = lambda: announce(self.hass, "plan")
        data = await self.store.async_load() or {}
        self.rooms = data.get("rooms", {})
        self.locks.data = data.get("locks", {})
        self.thermostats = data.get("thermostats", {})
        self.plans.data = data.get("plans", {})
        self.plans.run = data.get("run", {})
        self.reminders.data = data.get("reminders", {})
        self.reminders.run = data.get("reminded", {})
        self.jobs = data.get("jobs", {})
        if self.hass.config.units.temperature_unit == UnitOfTemperature.FAHRENHEIT:
            self.plans.house["temps"] = {"away": 64.0, "night": 62.0, "holiday": 60.0}
        self.plans.house.update(data.get("house", {}))

    @callback
    def content(self) -> dict[str, Any]:
        """Return what gets stored."""
        return {
            "rooms": self.rooms,
            "locks": self.locks.data,
            "plans": self.plans.data,
            "run": self.plans.run,
            "house": self.plans.house,
            "thermostats": self.thermostats,
            "reminders": self.reminders.data,
            "reminded": self.reminders.run,
            "jobs": self.jobs,
        }

    @callback
    def shown(self) -> dict[str, Any]:
        """Return what the cards see."""
        registry = er.async_get(self.hass)
        return {
            "rooms": self.rooms,
            "locks": self.locks.data,
            "plans": self.plans.content(),
            "house": self.plans.house,
            "sun": self.plans.sun(),
            "thermostats": {
                area: {**config, "entity_id": registry.async_get_entity_id("climate", DOMAIN, f"room_{area}")}
                for area, config in self.thermostats.items()
            },
            "reminders": {"all": self.reminders.all, "active": self.reminders.active},
            "jobs": self.jobs,
        }

    @callback
    def save(self) -> None:
        """Write soon. A pending write also happens on shutdown."""
        self.store.async_delay_save(self.content, 1)


def _loaded(hass: HomeAssistant) -> Rondo:
    for entry in hass.config_entries.async_loaded_entries(DOMAIN):
        return entry.runtime_data
    raise HomeAssistantError(translation_domain=DOMAIN, translation_key="not_loaded")


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register actions, commands and the path of the card."""

    async def _lock(call: ServiceCall) -> None:
        until: datetime | None = None
        if duration := call.data.get("duration"):
            until = dt_util.utcnow() + duration
        elif (at := call.data.get("until")) is not None:
            until = _next(at)
        await _loaded(hass).locks.lock(call.data[ATTR_ENTITY_ID], until, call.data["invert"], call.context)

    async def _unlock(call: ServiceCall) -> None:
        await _loaded(hass).locks.unlock(call.data[ATTR_ENTITY_ID], call.data["invert"], call.context)

    hass.services.async_register(DOMAIN, "lock", _lock, LOCK)
    hass.services.async_register(DOMAIN, "unlock", _unlock, vol.Schema(TARGET))
    websocket_api.async_register_command(hass, ws_subscribe)
    async def _house(call: ServiceCall) -> None:
        _loaded(hass).plans.set_house({k: v for k, v in call.data.items() if k in ("mode", "offset")})

    hass.services.async_register(
        DOMAIN, "set_house", _house, vol.Schema({vol.Optional("mode"): vol.In(MODES), vol.Optional("offset"): OFFSET})
    )
    for command in (ws_causes, ws_covers, ws_logo, ws_room, ws_plans, ws_plan_state, ws_house, ws_thermostat, ws_reminder, ws_remind_sources, ws_remind_answer, ws_job_done):
        websocket_api.async_register_command(hass, command)
    hass.http.register_view(CoverView)
    await hass.http.async_register_static_paths(
        [StaticPathConfig(URL, str(Path(__file__).parent / "www"), cache_headers=True)]
    )
    return True


def _next(at: time) -> datetime:
    """Return the next time the clock shows this, in the time zone of the home."""
    now = dt_util.now()
    day = now.date() if at > now.time() else now.date() + timedelta(days=1)
    return dt_util.as_utc(datetime.combine(day, at, now.tzinfo))


async def async_setup_entry(hass: HomeAssistant, entry: RondoEntry) -> bool:
    """Start Rondo."""
    rondo = Rondo(hass)
    await rondo.load()
    entry.runtime_data = rondo
    version = (await async_get_integration(hass, DOMAIN)).version
    url = f"{URL}/{CARD}?v={version}"
    add_extra_js_url(hass, url)
    entry.async_on_unload(lambda: remove_extra_js_url(hass, url))

    @callback
    def _start(_hass: HomeAssistant) -> None:
        rondo.locks.start()
        rondo.plans.start()
        rondo.reminders.start()

    entry.async_on_unload(async_at_started(hass, _start))
    entry.async_on_unload(rondo.locks.stop)
    entry.async_on_unload(rondo.plans.stop)
    entry.async_on_unload(rondo.reminders.stop)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    async_dispatcher_send(hass, SIGNAL)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: RondoEntry) -> bool:
    """Stop Rondo and write what is still pending."""
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    rondo = entry.runtime_data
    await rondo.store.async_save(rondo.content())
    return True


async def async_remove_entry(hass: HomeAssistant, entry: RondoEntry) -> None:
    """Remove the stored data together with the integration."""
    await Store(hass, STORE_VERSION, STORE_KEY).async_remove()
    await Store(hass, 1, LOGO_KEY).async_remove()
    hass.data.pop(LOGO_KEY, None)


@websocket_api.websocket_command({vol.Required("type"): "rondo/subscribe"})
@callback
def ws_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Send rooms and locks now and after every change."""

    @callback
    def _send() -> None:
        try:
            data = _loaded(hass).shown()
            may = connection.user.permissions.check_entity
            data["reminders"]["active"] = [x for x in data["reminders"]["active"] if all(may(e, POLICY_READ) for e in x["entities"])]
        except HomeAssistantError:
            data = None
        connection.send_message(websocket_api.event_message(msg["id"], data))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL, _send)
    connection.send_result(msg["id"])
    _send()


@websocket_api.websocket_command(
    {vol.Required("type"): "rondo/causes", vol.Required("entity_ids"): cv.entity_ids, vol.Optional("start", default=0): vol.Coerce(float)}
)
@websocket_api.async_response
async def ws_causes(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Tell who or what changed devices, read from the database of Home Assistant. Everybody who may see them."""
    may = connection.user.permissions.check_entity
    start = max(msg["start"], dt_util.utcnow().timestamp() - LONGEST)
    changes = await async_read(hass, [entity for entity in msg["entity_ids"] if may(entity, POLICY_READ)], start)
    if changes is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "No recorder")
        return
    connection.send_result(msg["id"], {"changes": changes})


@websocket_api.websocket_command(
    {vol.Required("type"): "rondo/room", vol.Required("area_id"): str, vol.Required("config"): vol.Any(dict, None)}
)
@websocket_api.require_admin
@callback
def ws_room(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Change what all dashboards show for a room. Only administrators."""
    rondo = _loaded(hass)
    if len(str(msg["config"])) > MAX_ROOM:
        connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Room is too large")
        return
    if msg["config"]:
        rondo.rooms[msg["area_id"]] = msg["config"]
    else:
        rondo.rooms.pop(msg["area_id"], None)
    rondo.save()
    async_dispatcher_send(hass, SIGNAL)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): "rondo/plans",
        vol.Optional("save", default=list): vol.All([PLAN], vol.Length(max=200)),
        vol.Optional("remove", default=list): [str],
    }
)
@websocket_api.require_admin
@callback
def ws_plans(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Save edited schedules. Only administrators."""
    _loaded(hass).plans.put(msg["save"], msg["remove"])
    connection.send_result(msg["id"])


def _may(connection: websocket_api.ActiveConnection, entities: list[str]) -> bool:
    return all(connection.user.permissions.check_entity(entity, POLICY_CONTROL) for entity in entities)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "rondo/plan_state",
        vol.Required("plan_id"): str,
        vol.Optional("enabled"): bool,
        vol.Optional("pause"): vol.Any(None, cv.datetime),
    }
)
@callback
def ws_plan_state(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Switch a schedule on or off. Everybody who may use its devices."""
    plans = _loaded(hass).plans
    if (plan := plans.data.get(msg["plan_id"])) is None or not _may(connection, plan["entities"]):
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown schedule")
        return
    change: dict[str, Any] = {"enabled": msg.get("enabled")}
    if "pause" in msg:
        change["pause"] = dt_util.as_utc(msg["pause"]).isoformat() if msg["pause"] else None
    plans.set_state(msg["plan_id"], **change)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): "rondo/house",
        vol.Optional("mode"): vol.In(MODES),
        vol.Optional("offset"): OFFSET,
        vol.Optional("temps"): {vol.In(MODES[1:]): vol.All(vol.Coerce(float), vol.Range(min=5, max=90))},
    }
)
@callback
def ws_house(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Change what holds for the heating of the whole house."""
    plans = _loaded(hass).plans
    if not _may(connection, [e for p in plans.data.values() if p["kind"] == "heat" for e in p["entities"]]):
        connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, "Not allowed")
        return
    change = {k: msg[k] for k in ("mode", "offset") if k in msg}
    if "temps" in msg:
        change["temps"] = {**plans.house["temps"], **msg["temps"]}
    plans.set_house(change)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): "rondo/thermostat",
        vol.Required("area_id"): str,
        vol.Required("config"): vol.Any(None, THERMOSTAT),
    }
)
@websocket_api.require_admin
@callback
def ws_thermostat(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Join the devices of a room to one thermostat. Only administrators."""
    rondo, config = _loaded(hass), msg["config"]
    if config:
        own = {t["entity_id"] for t in rondo.shown()["thermostats"].values()}
        if not (config["heat"] or config["assist"] or config["cool"]) or own & {*config["heat"], *config["assist"], *config["cool"]}:
            connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Choose at least one device")
            return
        rondo.thermostats[msg["area_id"]] = config
    else:
        rondo.thermostats.pop(msg["area_id"], None)
    rondo.save()
    async_dispatcher_send(hass, SIGNAL_ENTITIES)
    async_dispatcher_send(hass, SIGNAL)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {vol.Required("type"): "rondo/reminder", vol.Exclusive("save", "what"): REMINDER, vol.Exclusive("remove", "what"): str}
)
@websocket_api.require_admin
@callback
def ws_reminder(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Change or delete a reminder. Only administrators."""
    reminders = _loaded(hass).reminders
    if "save" in msg:
        if msg["save"]["id"] not in reminders.data and len(reminders.data) >= 60:
            connection.send_error(msg["id"], websocket_api.ERR_INVALID_FORMAT, "Too many reminders")
            return
        reminders.put(msg["save"])
    elif "remove" in msg:
        reminders.drop(msg["remove"])
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): "rondo/remind_sources"})
@websocket_api.require_admin
@callback
def ws_remind_sources(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Tell which devices the suggestions can use."""
    connection.send_result(msg["id"], _loaded(hass).reminders.sources())


@websocket_api.websocket_command(
    {
        vol.Required("type"): "rondo/remind_answer",
        vol.Required("key"): str,
        vol.Required("act"): vol.In(["done", "later", "mute", "seen"]),
        vol.Optional("minutes"): vol.All(vol.Coerce(int), vol.Range(min=1, max=1440)),
    }
)
@callback
def ws_remind_answer(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Answer a reminder. Everybody at home may do that."""
    _loaded(hass).reminders.answer(msg["key"], msg["act"], msg.get("minutes"))
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): "rondo/job_done", vol.Required("key"): cv.entity_id})
@callback
def ws_job_done(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Tick off a finished appliance on all screens. Everybody who may see it."""
    if not connection.user.permissions.check_entity(msg["key"], POLICY_READ) or hass.states.get(msg["key"]) is None:
        connection.send_error(msg["id"], websocket_api.ERR_NOT_FOUND, "Unknown appliance")
        return
    rondo = _loaded(hass)
    now = dt_util.utcnow()
    # After half a day nobody shows the old end any more
    rondo.jobs = {k: v for k, v in rondo.jobs.items() if now - datetime.fromisoformat(v) < timedelta(days=1)}
    rondo.jobs[msg["key"]] = now.isoformat()
    rondo.save()
    async_dispatcher_send(hass, SIGNAL)
    connection.send_result(msg["id"])
