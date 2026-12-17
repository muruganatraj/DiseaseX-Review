"""Use disposable storage. No test ever connects to the running review database."""

import os
import tempfile
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

tmp = tempfile.TemporaryDirectory()
os.environ.update(
    DATABASE_URL="sqlite:///" + tmp.name + "/test.db",
    MODEL_DIR=tmp.name + "/models",
    DEMO_MODE="true",
    COOKIE_SECURE="false",
)
for user in ("TEAM", "AVERY", "RIVERA"):
    os.environ.pop(user + "_PASSWORD", None)


@pytest.fixture(scope="session")
def app():
    from care.db import Base, engine
    from care.main import app
    from care.seed import seed
    from fixture import generate

    path = Path(os.getenv("TEST_WORKBOOK", tmp.name + "/fixture.xlsx"))
    if "TEST_WORKBOOK" not in os.environ:
        generate(path)
    Base.metadata.create_all(engine)
    seed(path)
    yield app
    engine.dispose()


@pytest.fixture
def client(app):
    with TestClient(
        app, headers={"X-Review": "1"}, base_url="http://local/api/v1/"
    ) as c:
        yield c


@pytest.fixture
def team(client):
    assert client.post(
        "login", json={"name": "team", "password": "team-demo"}
    ).is_success
    return client
