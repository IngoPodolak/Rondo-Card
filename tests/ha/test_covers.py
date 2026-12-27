"""Only pictures of the configured Music Assistant pass."""

from types import SimpleNamespace

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.config_entries import ConfigEntryState

BASE = "http://music.test:8095"


@pytest.fixture
async def ws(hass, hass_ws_client):
    entry = MockConfigEntry(domain="rondo", data={})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    mass = MockConfigEntry(domain="music_assistant", data={"url": "http://music.internal:8095"}, state=ConfigEntryState.LOADED)
    mass.runtime_data = SimpleNamespace(mass=SimpleNamespace(server_info=SimpleNamespace(base_url=BASE)))
    mass.add_to_hass(hass)
    await hass.async_block_till_done()
    yield await hass_ws_client(hass)
    mass.mock_state(hass, ConfigEntryState.NOT_LOADED)


async def _sign(ws, *urls):
    await ws.send_json_auto_id({"type": "rondo/covers", "urls": list(urls)})
    return (await ws.receive_json())["result"]


async def test_picture_passes_with_a_signed_address(hass, ws, aioclient_mock, hass_client_no_auth):
    url = f"{BASE}/imageproxy?path=%252Fa%2520b.jpg&provider=x&size=256"
    aioclient_mock.get(url, content=b"jpeg", headers={"Content-Type": "image/jpeg"})
    path = (await _sign(ws, url))[url]
    client = await hass_client_no_auth()
    answer = await client.get(path)
    assert answer.status == 200 and await answer.read() == b"jpeg"
    assert "sandbox" in answer.headers["Content-Security-Policy"]
    assert (await client.get(path.split("&authSig")[0])).status == 401
    assert (await client.get(path.replace("u=a", "u=b", 1))).status == 401


async def test_nothing_else_passes(hass, ws):
    bad = [f"{BASE}/api", f"{BASE}/imageproxy/../api", "http://music.test:9999/imageproxy?path=a", "http://192.168.1.1/imageproxy", "file:///etc/passwd", f"http://a@music.test:8095/imageproxy/x", "http://[bad/imageproxy", f"{BASE}/imageproxyx"]
    assert await _sign(ws, *bad) == {}


async def test_only_pictures(hass, ws, aioclient_mock, hass_client_no_auth):
    url = f"{BASE}/imageproxy/abc?size=256"
    aioclient_mock.get(url, content=b"<script>", headers={"Content-Type": "text/html"})
    path = (await _sign(ws, url))[url]
    assert (await (await hass_client_no_auth()).get(path)).status == 404
