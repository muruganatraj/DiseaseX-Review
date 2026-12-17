"""Clinical review API. Future labels stay behind an explicit retrospective request."""

from datetime import date
from typing import Literal
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from fastapi import APIRouter, HTTPException
from .auth import Person, Admin, DB
from .db import Case, Audit, User, Model, data, record, Active
from .features import Snapshot, Strict, SYMPTOMS, RISK, WARNINGS
from .registry import active
from .policy import incoming, score, summary

router = APIRouter()


def visible(pid, u, db, lock=False):
    c = db.get(Case, pid, with_for_update=lock)
    r = data()[1].get(pid) or (c.intake if c else None)
    if not r or (u.role != "admin" and (not c or c.owner != u.name)):
        raise HTTPException(404, "No matching patient in your scope.")
    return r, c


def events(db, pid=None):
    q = select(Audit).order_by(Audit.id.desc())
    if pid:
        q = q.where(Audit.patient == pid)
    return [
        dict(
            id=a.id,
            time=a.created,
            actor=a.actor,
            event=a.event,
            detail=a.detail,
            patient=a.patient,
            version=a.version,
        )
        for a in db.scalars(q.limit(250))
    ]


@router.get("/audit")
def history(db: DB, u: Admin):
    return events(db)


@router.get("/options")
def options(db: DB, u: Person):
    rows = data()[1].values()
    return dict(
        settings=sorted({r["snapshot"]["setting"] for r in rows}),
        specialties=sorted({r["snapshot"]["specialty"] for r in rows}),
        conditions=RISK,
        symptoms=SYMPTOMS,
        warnings=WARNINGS,
    )


@router.post("/predict")
def predict(snapshot: Snapshot, db: DB, u: Person):
    """Score one snapshot without creating a case or modifying monitoring data."""
    return score(snapshot, active(db))


@router.post("/predict/batch")
def batch(snapshots: list[Snapshot], db: DB, u: Person):
    if not 1 <= len(snapshots) <= 100:
        raise HTTPException(422, "Supply 1–100 snapshots.")
    models = active(db)
    return [score(s, models, False) for s in snapshots]


@router.post("/intake/{pid}", status_code=201)
def intake(pid: int, snapshot: Snapshot, db: DB, u: Admin):
    if not 100000 <= pid <= 2000000000:
        raise HTTPException(
            422, "Choose a new numeric ID between 100000 and 2000000000."
        )
    item = incoming(pid, snapshot, active(db))
    db.add(Case(id=pid, intake=item))
    record(
        db,
        u.name,
        "Intake",
        "New diagnosis",
        pid,
        item["prediction"]["versions"]["alert"],
    )
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "This case already exists.")
    return item["prediction"]


class Feedback(Strict):
    recorded: bool


@router.post("/patients/{pid}/feedback")
def feedback(pid: int, body: Feedback, db: DB, u: Admin):
    r, c = visible(pid, u, db, True)
    if not c or not c.intake or c.feedback is not None:
        raise HTTPException(409, "No pending outcome for this case.")
    if (date.today() - date.fromisoformat(r["date"])).days <= 5:
        raise HTTPException(
            409, "Wait until the full five-day follow-up window has closed."
        )
    c.feedback = body.recorded
    record(
        db,
        u.name,
        "Follow-up recorded",
        "Window closed",
        pid,
        r["prediction"]["versions"]["alert"],
    )
    db.commit()
    return {"ok": True}


@router.get("/patients")
def patients(db: DB, u: Person):
    models = active(db)
    cases = {
        c.id: c
        for c in db.scalars(
            select(Case) if u.role == "admin" else select(Case).filter_by(owner=u.name)
        )
    }
    rows = data()[1]
    source = (
        list(rows.values())
        if u.role == "admin"
        else [rows[i] for i in cases if i in rows]
    )
    source.extend(c.intake for c in cases.values() if c.intake)
    return dict(
        rows=[summary(r, cases.get(r["id"]), models) for r in source],
        threshold=models["alert"].stats["threshold"],
        active={
            k: dict(id=m.id, key=m.key, auc=m.stats["test"]["auc"])
            for k, m in models.items()
        }
        if u.role == "admin"
        else {},
    )


@router.get("/patients/{pid}")
def patient(pid: int, db: DB, u: Person, outcomes: bool = False):
    r, c = visible(pid, u, db)
    if outcomes and u.role != "admin":
        raise HTTPException(403, "Retrospective access required.")
    models = (
        active(db)
        if not r.get("prediction")
        else {k: db.get(Model, v) for k, v in r["prediction"]["versions"].items()}
    )
    pred = score(Snapshot(**r["snapshot"]), models)
    out = r.get("outcome") if not r.get("prediction") else dict(alert=c.feedback)
    history = events(db, pid)
    record(
        db,
        u.name,
        "Viewed outcome" if outcomes else "Viewed",
        pid=pid,
        version=models["alert"].id,
    )
    db.commit()
    return dict(
        row=summary(r, c, models),
        snapshot=r["snapshot"],
        prediction=pred,
        outcome=out if outcomes else None,
        history=[e for e in history if not e["event"].startswith("Viewed")],
    )


class Decision(Strict):
    revision: int
    version: int
    action: Literal[
        "Assign",
        "In review",
        "Need information",
        "Order confirmed",
        "Not appropriate",
        "Patient declined",
        "Referred",
        "Dismissed",
        "Reopen",
    ]
    owner: str | None = None
    note: str = Field(min_length=3, max_length=500)


@router.post("/patients/{pid}/review")
def review(pid: int, body: Decision, db: DB, u: Person):
    r, c = visible(pid, u, db, True)
    if not c:
        raise HTTPException(409, "Reference rows cannot be edited.")
    version = (
        r["prediction"]["versions"]["alert"]
        if c.intake
        else db.get(Active, "alert", with_for_update=True).current
    )
    if c.revision != body.revision or body.version != version:
        raise HTTPException(
            409, "This case or its model has changed. Refresh before saving."
        )
    note = body.note
    closed = c.status not in ("Open", "In review", "Need information")
    if body.action == "Assign":
        if u.role != "admin":
            raise HTTPException(403, "Only the team can assign cases.")
        doctor = db.get(User, body.owner) if body.owner else None
        if not doctor or not doctor.enabled or doctor.role != "physician":
            raise HTTPException(422, "Choose an active physician.")
        c.owner = doctor.name
        note = doctor.label + " · " + note
    elif body.action == "Reopen":
        if not closed:
            raise HTTPException(409, "The case is already open.")
        c.status = "Open"
    elif closed:
        raise HTTPException(409, "Reopen the case before changing it.")
    else:
        c.status = body.action
    c.revision += 1
    record(db, u.name, body.action, note, pid, version)
    db.commit()
    return dict(revision=c.revision, status=c.status, owner=c.owner)
