from pathlib import Path

import pytest
from aiohttp import web_ws

OWN = str(Path(__file__).parents[2] / "custom_components")


@pytest.fixture
def clock(freezer):
    """Monday, noon. Set first, so sign-in tokens are valid."""
    freezer.move_to("2026-12-21T11:00:00+00:00")


@pytest.fixture(autouse=True)
def _custom(clock, recorder_db_url, enable_custom_integrations):
    """The test tools bring a folder of the same name, ours joins it."""
    import custom_components  # noqa: PLC0415

    if OWN not in custom_components.__path__:
        custom_components.__path__.append(OWN)
    yield


@pytest.fixture(scope="session", autouse=True)
def mock_bluetooth_adapters():
    """Rondo has nothing to do with Bluetooth."""
    yield


@pytest.fixture(autouse=True)
def _patient(monkeypatch):
    """Jumping through hours must not cut the connection."""
    monkeypatch.setattr(web_ws.WebSocketResponse, "_send_heartbeat", lambda self: None)
