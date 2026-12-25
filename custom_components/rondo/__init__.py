"""Rondo: shared rooms, timed detector locks and the card itself."""

from __future__ import annotations

from datetime import datetime, time, timedelta
from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_ENTITY_ID
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration
from homeassistant.util import dt as dt_util

from .const import CARD, DOMAIN, SIGNAL, STORE_KEY, STORE_VERSION, URL
from .locks import Locks

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
MAX_ROOM = 64 * 1024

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
        self.locks = Locks(hass, {}, self.save)

    async def load(self) -> None:
        """Read the store of Home Assistant."""
        data = await self.store.async_load() or {}
        self.rooms = data.get("rooms", {})
        self.locks.data = data.get("locks", {})

    @callback
    def content(self) -> dict[str, Any]:
        """Return what gets stored and what the cards see."""
        return {"rooms": self.rooms, "locks": self.locks.data}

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
    websocket_api.async_register_command(hass, ws_room)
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

    entry.async_on_unload(async_at_started(hass, _start))
    entry.async_on_unload(rondo.locks.stop)
    async_dispatcher_send(hass, SIGNAL)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: RondoEntry) -> bool:
    """Stop Rondo and write what is still pending."""
    await entry.runtime_data.store.async_save(entry.runtime_data.content())
    return True


async def async_remove_entry(hass: HomeAssistant, entry: RondoEntry) -> None:
    """Remove the stored data together with the integration."""
    await Store(hass, STORE_VERSION, STORE_KEY).async_remove()


@websocket_api.websocket_command({vol.Required("type"): "rondo/subscribe"})
@callback
def ws_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Send rooms and locks now and after every change."""

    @callback
    def _send() -> None:
        try:
            data = _loaded(hass).content()
        except HomeAssistantError:
            data = None
        connection.send_message(websocket_api.event_message(msg["id"], data))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL, _send)
    connection.send_result(msg["id"])
    _send()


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
