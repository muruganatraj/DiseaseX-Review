"""Authenticated Docker smoke test. Read-only predictions, standard library only."""

import sys
import json
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, Request

base = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080").rstrip(
    "/"
) + "/api/"
client = build_opener(HTTPCookieProcessor(CookieJar()))


def call(path, payload=None, status=200):
    req = Request(
        base + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Content-Type": "application/json", "X-Review": "1"},
    )
    try:
        with client.open(req, timeout=30) as res:
            assert res.status == status
            return json.load(res)
    except HTTPError as exc:
        if exc.code != status:
            raise
        return None


assert call("health")["status"] == "ready"
call("v1/models", status=401)
assert call("v1/login", {"name": "team", "password": "team-demo"})["role"] == "admin"
case = call("v1/patients/802")
assert case["outcome"] is None
snap = case["snapshot"]
prediction = call("v1/predict", snap)
assert abs(prediction["treatment_likelihood"] - case["row"]["any"]) < 1e-9
for item in prediction["models"].values():
    ex = item["explanation"]
    assert abs(ex["base"] + sum(ex["effects"].values()) - item["probability"]) < 1e-9
call("v1/predict", dict(snap, events=[{"code": "FEVER", "days": 0}]), 422)
assert not call("v1/predict", dict(snap, order_known_at_diagnosis=True))["flagged"]
for m in call("v1/models")["models"]:
    if m["batch"] == "Notebook":
        trace = call("v1/models/" + str(m["id"]) + "/explore?pid=802")
        assert trace["family"] == m["key"][:-1]
assert call("v1/logout", {})["ok"]
call("v1/patients", status=401)
print(
    "Docker API passed authentication, prediction, attribution, validation, suppression, and explorer checks."
)
