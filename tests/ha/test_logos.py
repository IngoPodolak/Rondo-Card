"""App icons are fetched once and only for the right app."""

import json

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

API, PIC = "https://itunes.apple.com", "https://is1-ssl.mzstatic.com/image/thumb/x"


@pytest.fixture
async def ws(hass, hass_ws_client):
    entry = MockConfigEntry(domain="rondo", data={})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    return await hass_ws_client(hass)


async def ask(ws, name):
    await ws.send_json_auto_id({"type": "rondo/logo", "name": name})
    return await ws.receive_json()


def app(name, seller, pic=f"{PIC}/100x100bb.jpg"):
    return {"trackName": name, "sellerName": seller, "artworkUrl100": pic}


async def test_fetched_once_and_kept(hass, ws, aioclient_mock, hass_storage):
    aioclient_mock.get(f"{API}/lookup", text=json.dumps({"results": [app("Disney+", "Disney")]}), headers={"Content-Type": "text/javascript"})
    aioclient_mock.get(f"{PIC}/200x200bb.jpg", content=b"jpeg", headers={"Content-Type": "image/jpeg"})
    assert (await ask(ws, "Disney+"))["result"]["icon"] == "data:image/jpeg;base64,anBlZw=="
    count = aioclient_mock.call_count
    assert (await ask(ws, "Disney+"))["result"]["icon"] and aioclient_mock.call_count == count
    assert "Disney+" in hass_storage["rondo_logos"]["data"]


async def test_wrong_app_or_foreign_address_is_refused(hass, ws, aioclient_mock):
    aioclient_mock.get(f"{API}/search", text=json.dumps({"results": [app("WOW Game", "Somebody"), app("WOW", "Sky", "https://example.com/100x100bb.jpg")]}))
    assert (await ask(ws, "WOW"))["result"]["icon"] is None
    count = aioclient_mock.call_count
    assert (await ask(ws, "WOW"))["result"]["icon"] is None and aioclient_mock.call_count == count
    assert not (await ask(ws, "Something else"))["success"]


async def test_directory_out_of_reach(hass, ws, aioclient_mock):
    aioclient_mock.get(f"{API}/lookup", exc=TimeoutError())
    assert (await ask(ws, "ZDF"))["result"]["icon"] is None
