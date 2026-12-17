import pytest
from care.features import features, Snapshot, exclusions

example = dict(
    age=66,
    gender="F",
    specialty="Emergency Medicine",
    setting="Emergency Room - Hospital",
    previous_drug_a=False,
    linked_clinician=False,
    order_known_at_diagnosis=False,
    events=[
        dict(code="DIABETES", days=90),
        dict(code="FEVER", days=3),
        dict(code="COUGH", days=3),
    ],
)


def test_history():
    s = Snapshot(**example)
    f = features(s)
    assert (
        f["Risk 90 | DIABETES"] == 0.5
        and f["SYM_DECAY_3D"] == 0.5
        and f["SYMPTOMS_5"] == 2
    )
    assert exclusions(s) == []
    assert exclusions(s.model_copy(update={"age": 12}))
    assert exclusions(s.model_copy(update={"previous_drug_a": True}))
    assert exclusions(s.model_copy(update={"age": 40, "events": []}))
    assert not exclusions(s.model_copy(update={"age": 13}))


def test_session(client):
    assert client.get("patients").status_code == 401
    assert (
        client.post("login", json={"name": "team", "password": "wrong"}).status_code
        == 401
    )
    assert (
        client.post(
            "login",
            headers={"X-Review": ""},
            json={"name": "team", "password": "team-demo"},
        ).status_code
        == 403
    )
    assert client.post(
        "login", json={"name": "team", "password": "team-demo"}
    ).is_success
    assert client.post("logout", json={}).is_success
    assert client.get("models").status_code == 401


@pytest.mark.parametrize(
    "change",
    [
        {"age": -1},
        {"age": True},
        {"events": [dict(code="FEVER", days=0)]},
        {"events": [dict(code="DRUG A", days=2)]},
        {"outcome": 1},
        {"id": 123},
    ],
)
def test_bad_input(team, change):
    assert team.post("predict", json={**example, **change}).status_code == 422


def test_predict(team):
    r = team.post("predict", json=example).json()
    assert r["screened"] and 0 <= r["treatment_likelihood"] <= 1
    assert r["flagged"] == (r["models"]["alert"]["probability"] <= r["threshold"])
    assert team.post("predict/batch", json=[example]).json()[0][
        "treatment_likelihood"
    ] == pytest.approx(r["treatment_likelihood"])
    r = team.post("predict", json=dict(example, order_known_at_diagnosis=True)).json()
    assert not r["flagged"] and "alert" not in r["models"]
    assert team.get("monitor?source=intake").is_success


def test_intake_and_scope(team):
    pid = 812345
    assert team.post("intake/" + str(pid), json=example).status_code == 201
    assert team.post("intake/" + str(pid), json=example).status_code == 409
    path = "patients/" + str(pid)
    view = team.get(path).json()
    assert view["outcome"] is None
    assert team.post(path + "/feedback", json={"recorded": True}).status_code == 409
    body = dict(
        action="Assign",
        owner="avery",
        revision=0,
        version=view["row"]["version"],
        note="Check routing",
    )
    assert team.post(path + "/review", json=body).status_code == 200
    assert team.post(path + "/review", json=body).status_code == 409
    assert team.post(
        "login", json={"name": "avery", "password": "avery-demo"}
    ).is_success
    assert (
        team.get("models").status_code == 403 and team.get("audit").status_code == 403
    )
    assert team.get(path + "?outcomes=true").status_code == 403
    assert team.get(path).status_code == 200
    assert team.post(path + "/review", json=dict(body, revision=1)).status_code == 403
    assert team.post(
        path + "/review", json=dict(body, revision=1, action="Need information")
    ).is_success
    team.post("login", json={"name": "rivera", "password": "rivera-demo"})
    assert team.get(path).status_code == 404
    assert all(r["owner"] == "rivera" for r in team.get("patients").json()["rows"])


def test_training_and_rollback(team):
    from care.registry import next_job

    r = team.post("train", json=dict(task="any", families=["GB"]))
    assert r.status_code == 202
    assert next_job()
    reg = team.get("models").json()
    candidate = reg["models"][0]
    active = next(m for m in reg["models"] if m["active"] and m["task"] == "any")
    assert not candidate["active"] and not candidate["issues"]

    def switch(a, b):
        return team.post(
            "models/" + str(a["id"]) + "/activate",
            json=dict(current=b["id"], reason="Verify rollback"),
        ).status_code

    assert switch(candidate, active) == 200
    assert switch(candidate, active) == 409
    assert switch(active, candidate) == 200
    assert (
        team.get("models/" + str(candidate["id"]) + "/explore?tree=300").status_code
        == 422
    )


def test_delayed_labels_are_pinned_and_what_if_is_excluded(team):
    from care.db import Session, Case
    from datetime import date, timedelta

    pid = 901555
    before = team.get("monitor?source=intake").json()["n"]
    team.post("predict", json=example)
    assert team.get("monitor?source=intake").json()["n"] == before
    pred = team.post(f"intake/{pid}", json=example).json()
    with Session.begin() as db:
        case = db.get(Case, pid)
        case.intake = dict(
            case.intake, date=(date.today() - timedelta(days=6)).isoformat()
        )
    assert (
        team.post(f"patients/{pid}/feedback", json={"recorded": False}).status_code
        == 200
    )
    assert (
        team.post(f"patients/{pid}/feedback", json={"recorded": True}).status_code
        == 409
    )
    report = team.get("monitor?source=intake").json()
    assert (
        report["n"] == before + 1 and report["mature"] == 1 and report["observed"] == 0
    )
    assert report["version"] == pred["versions"]["alert"]


def test_disable_revokes_sessions(team, app):
    from fastapi.testclient import TestClient

    with TestClient(app, headers={"X-Review": "1"}) as doctor:
        assert doctor.post(
            "/api/v1/login", json={"name": "avery", "password": "avery-demo"}
        ).is_success
        try:
            assert not team.post("users/avery/toggle", json={}).json()["enabled"]
            assert doctor.get("/api/v1/patients").status_code == 401
        finally:
            team.post("users/avery/toggle", json={})
        assert doctor.get("/api/v1/patients").status_code == 401


def test_integrity_check(app):
    from care.registry import ART, load

    fake = "0" * 64
    path = ART / (fake + ".joblib")
    path.write_bytes(b"wrong bytes")
    with pytest.raises(RuntimeError, match="integrity"):
        load(fake)
    path.unlink()
