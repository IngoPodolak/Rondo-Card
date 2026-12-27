"""Covers of Music Assistant for browsers that cannot reach its address in the home network."""

from __future__ import annotations

from base64 import urlsafe_b64decode, urlsafe_b64encode
from datetime import timedelta
from typing import Any

from aiohttp import ClientError, ClientTimeout, web
from yarl import URL

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.components.http.auth import async_sign_path
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession

PATH = "/api/rondo/cover"
VALID = timedelta(hours=1)
BIGGEST = 5 * 1024 * 1024
TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}
SAFE = {"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox"}


def _origins(hass: HomeAssistant) -> set[URL]:
    """Return the addresses of the servers set up in Home Assistant."""
    found: set[URL] = set()
    for entry in hass.config_entries.async_loaded_entries("music_assistant"):
        info = getattr(getattr(getattr(entry, "runtime_data", None), "mass", None), "server_info", None)
        for address in (entry.data.get("url"), getattr(info, "base_url", None)):
            try:
                found.add(URL(str(address)).origin())
            except ValueError:
                continue
    return found


def _allowed(origins: set[URL], address: str) -> URL | None:
    """Accept nothing but the picture path of these servers."""
    try:
        url = URL(address, encoded=True)
        inside = url.origin() in origins
    except ValueError:
        return None
    path = url.path
    if not inside or url.user or ".." in path or not (path == "/imageproxy" or path.startswith("/imageproxy/")):
        return None
    return url


class CoverView(HomeAssistantView):
    """Hand on one picture."""

    url = PATH
    name = "api:rondo:cover"

    async def get(self, request: web.Request) -> web.Response:
        """Fetch it from Music Assistant."""
        hass: HomeAssistant = request.app["hass"]
        code = request.query.get("u", "")
        try:
            address = urlsafe_b64decode(code + "=" * (-len(code) % 4)).decode()
        except ValueError:
            address = ""
        if (url := _allowed(_origins(hass), address)) is None:
            return web.Response(status=404)
        try:
            async with async_get_clientsession(hass).get(url, timeout=ClientTimeout(total=15), allow_redirects=False) as answer:
                if answer.status != 200 or answer.content_type not in TYPES:
                    return web.Response(status=404)
                body = bytearray()
                async for part in answer.content.iter_chunked(65536):
                    body += part
                    if len(body) > BIGGEST:
                        return web.Response(status=404)
                return web.Response(body=bytes(body), content_type=answer.content_type, headers=SAFE)
        except (ClientError, TimeoutError):
            return web.Response(status=404)


@websocket_api.websocket_command(
    {vol.Required("type"): "rondo/covers", vol.Required("urls"): vol.All([vol.All(str, vol.Length(max=4096))], vol.Length(max=300))}
)
@callback
def ws_covers(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Return addresses that work for an hour and only for these pictures."""
    origins, token = _origins(hass), connection.refresh_token_id
    connection.send_result(
        msg["id"],
        {
            address: async_sign_path(hass, f"{PATH}?u={urlsafe_b64encode(address.encode()).decode().rstrip('=')}", VALID, refresh_token_id=token)
            for address in msg["urls"]
            if _allowed(origins, address)
        },
    )
