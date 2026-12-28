"""App icons for what is playing, fetched once from Apple's app directory and then kept in Home Assistant."""

from __future__ import annotations

import asyncio
from base64 import b64encode
import json
import re
import time
from typing import Any

from aiohttp import ClientError, ClientTimeout
from yarl import URL

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store

API = "https://itunes.apple.com"
KEY = "rondo_logos"
AGAIN = 6 * 3600
BIGGEST = 300 * 1024
TYPES = {"image/jpeg", "image/png", "image/webp"}
# Name in the card: numbers in the directory, what the name has to start with, who has to offer it
APPS: dict[str, tuple[tuple[int, ...], str, str]] = {
    "Disney+": ((1446075923,), r"disney\+", "disney"),
    "Prime Video": ((545519333,), r"(amazon )?prime video", "amzn|amazon"),
    "Amazon Music": ((510855668,), r"amazon music", "amzn|amazon"),
    "Paramount+": ((1340650234, 530168168), r"paramount\+", "paramount|cbs"),
    "ARD Mediathek": ((981496660,), r"ard mediathek", "rundfunk|ard"),
    "ZDF": ((437025413,), r"zdf", "zdf"),
    "arte": ((405028510,), r"arte\b", "arte"),
    "Joyn": ((826510222,), r"joyn", "joyn|seven"),
    "RTL+": ((1057991212,), r"rtl\+", "rtl"),
    "waipu.tv": ((1119988075,), r"waipu", "exaring"),
    "MagentaTV": ((1625657880,), r"magentatv", "telekom"),
    "Sky": ((375667763,), r"sky go", "sky"),
    "WOW": ((), r"wow\b", "sky"),
    "DAZN": ((1129523589,), r"dazn", "dazn|perform"),
    "HBO Max": ((1666653815,), r"(hbo )?max\b", "hbo|warner"),
    "Crunchyroll": ((329913454,), r"crunchyroll", "crunchyroll|ellation"),
    "Deezer": ((292738169,), r"deezer", "deezer"),
    "TIDAL": ((913943275,), r"tidal", "tidal|aspiro"),
    "Audible": ((379693831,), r"audible", "audible"),
    "TuneIn": ((418987775,), r"tunein", "tunein"),
    "Jellyfin": ((1480192618,), r"jellyfin", "jellyfin"),
}


def pick(name: str, results: list[dict[str, Any]]) -> str | None:
    """Return the picture address of the entry that really is this app."""
    _, title, seller = APPS[name]
    for app in results:
        who = f"{app.get('sellerName', '')} {app.get('artistName', '')}".lower()
        if not re.match(title, str(app.get("trackName", "")).lower()) or not re.search(seller, who):
            continue
        try:
            url = URL(str(app.get("artworkUrl100", "")))
        except ValueError:
            continue
        if url.scheme == "https" and (url.host or "").endswith(".mzstatic.com"):
            return re.sub(r"/100x100bb\.", "/200x200bb.", str(url))
    return None


class Logos:
    """Fetch every icon at most once."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Set up the storage."""
        self.hass, self.lock, self.failed = hass, asyncio.Lock(), {}
        self.store: Store[dict[str, str]] = Store(hass, 1, KEY)
        self.data: dict[str, str] | None = None

    async def _find(self, name: str) -> str | None:
        """Look the app up by number, otherwise by name."""
        session, country = async_get_clientsession(self.hass), self.hass.config.country or "US"
        asks = [("lookup", {"id": ",".join(map(str, APPS[name][0])), "country": country})] if APPS[name][0] else []
        asks.append(("search", {"term": name, "entity": "software", "limit": "15", "country": country}))
        for path, query in asks:
            async with session.get(f"{API}/{path}", params=query, timeout=ClientTimeout(total=15)) as answer:
                if answer.status != 200:
                    continue
                if url := pick(name, json.loads(await answer.text()).get("results", [])):
                    return url
        return None

    async def _load(self, name: str) -> str | None:
        """Return the picture as a data address."""
        if (url := await self._find(name)) is None:
            return None
        async with async_get_clientsession(self.hass).get(url, timeout=ClientTimeout(total=15), allow_redirects=False) as answer:
            body = await answer.read() if answer.status == 200 and answer.content_type in TYPES else b""
        return f"data:{answer.content_type};base64,{b64encode(body).decode()}" if 0 < len(body) <= BIGGEST else None

    async def get(self, name: str) -> str | None:
        """Return the stored icon or fetch it."""
        async with self.lock:
            if self.data is None:
                self.data = await self.store.async_load() or {}
            if name in self.data or time.monotonic() - self.failed.get(name, -AGAIN) < AGAIN:
                return self.data.get(name)
            try:
                found = await self._load(name)
            except (ClientError, TimeoutError, ValueError, AttributeError):
                found = None
            if found is None:
                self.failed[name] = time.monotonic()
                return None
            self.data[name] = found
            await self.store.async_save(self.data)
            return found


@websocket_api.websocket_command({vol.Required("type"): "rondo/logo", vol.Required("name"): vol.In(list(APPS))})
@websocket_api.async_response
async def ws_logo(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Return the icon of one of the known apps."""
    if KEY not in hass.data:
        hass.data[KEY] = Logos(hass)
    logos: Logos = hass.data[KEY]
    connection.send_result(msg["id"], {"icon": await logos.get(msg["name"])})
