"""Team-only inspection, validation ranking, training, activation and monitoring."""

from typing import Literal
from fastapi import APIRouter, HTTPException, Query
from pydantic import Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import defer
from .db import Model, Active, Job, Audit, Case, record
from .auth import DB, Admin
from .algorithms import family_names
from .features import Strict
from .registry import guard, load, active
from .insights import capacity, monitor
from .explorer import inspect
from .reviews import visible

router = APIRouter()


class Train(Strict):
    families: list[str] = Field(min_length=1, max_length=7)
    task: Literal["any", "alert"]
    variant: int = Field(default=0, ge=0, le=3)
    inputs: Literal["finalist", "core", "counts", "recent", "timed"] = "finalist"
    seed: int = Field(default=42, ge=0, le=2147483647)

    @field_validator("families")
    @classmethod
    def known(cls, v):
        if set(v) - set(family_names) or len(set(v)) != len(v):
            raise ValueError("Choose unique, supported families")
        return v


@router.post("/train", status_code=202)
def train(cfg: Train, db: DB, u: Admin):
    # Serialize admission across concurrent requests on one stable row.
    db.scalar(select(Active).where(Active.task == "alert").with_for_update())
    if db.scalar(select(Job.id).where(Job.state.in_(["Queued", "Running"]))):
        raise HTTPException(409, "Wait for the running comparison to finish.")
    job = Job(user=u.name, config=cfg.model_dump())
    db.add(job)
    db.flush()
    record(
        db, u.name, "Queued", f"Run {job.id} · {cfg.task} · " + ", ".join(cfg.families)
    )
    db.commit()
    return dict(id=job.id)


@router.get("/models")
def registry(db: DB, u: Admin):
    pointers = {a.task: a for a in db.scalars(select(Active))}
    models = [
        dict(
            id=m.id,
            key=m.key,
            task=m.task,
            batch=m.batch,
            name=family_names[m.key[:-1]],
            seed=m.seed,
            inputs=m.inputs,
            created=m.created,
            code=m.code,
            sha=m.sha,
            dataset=m.dataset,
            active=pointers[m.task].current == m.id,
            rollback=pointers[m.task].previous == m.id,
            issues=guard(m),
            **m.stats,
        )
        for m in db.scalars(
            select(Model).options(defer(Model.scores)).order_by(Model.id.desc())
        )
    ]
    return dict(
        models=models,
        families=family_names,
        jobs=[
            dict(
                id=j.id, config=j.config, done=j.done, state=j.state, created=j.created
            )
            for j in db.scalars(select(Job).order_by(Job.id.desc()).limit(25))
        ],
    )


@router.get("/models/{mid}/explore")
def explore(mid: int, db: DB, u: Admin, pid: int = 802, tree: int = Query(0, ge=0)):
    r, _ = visible(pid, u, db)
    m = db.get(Model, mid)
    if not m:
        raise HTTPException(404, "Model not found.")
    if not r["screened"] and m.task == "alert":
        raise HTTPException(
            422, "Patient does not pass the alert screen. Try 802 or select Any record."
        )
    try:
        return inspect(load(m.sha), r["fields"], m.key, tree)
    except IndexError:
        raise HTTPException(422, "Tree outside this ensemble.")


class Activation(Strict):
    current: int
    reason: str = Field(min_length=5, max_length=500)


@router.post("/models/{mid}/activate")
def activate(mid: int, body: Activation, db: DB, u: Admin):
    m = db.get(Model, mid)
    if not m:
        raise HTTPException(404, "Unknown version.")
    a = db.get(Active, m.task, with_for_update=True)
    if a.current != body.current or a.current == m.id:
        raise HTTPException(409, "Refresh the active version.")
    if guard(m):
        raise HTTPException(409, "Candidate did not pass validation gates.")
    load(m.sha)
    verb = "Rolled back" if a.previous == mid else "Activated"
    record(
        db,
        u.name,
        verb,
        f"{m.task} v{a.current} → v{mid} · " + body.reason,
        version=mid,
    )
    a.previous, a.current = a.current, mid
    db.commit()
    return dict(current=a.current)


@router.get("/capacity")
def simulate(db: DB, u: Admin, share: int = Query(20, ge=1, le=100)):
    return capacity(active(db)["alert"], share)


@router.get("/monitor")
def monitoring(db: DB, u: Admin, source: Literal["replay", "intake"] = "replay"):
    m = active(db)["alert"]
    cases = (
        list(db.scalars(select(Case).where(Case.id >= 100000)))
        if source == "intake"
        else []
    )
    result = monitor(m, cases, source)
    ack = db.scalar(
        select(Audit)
        .filter_by(
            event="Investigating",
            version=m.id,
            detail=source + " · " + str(result["n"]),
        )
        .order_by(Audit.id.desc())
    )
    return dict(**result, ack=ack.actor if ack else None)


@router.post("/monitor/ack")
def acknowledge(db: DB, u: Admin, source: Literal["replay", "intake"] = "replay"):
    s = monitoring(db, u, source)
    if not s["alerts"]:
        raise HTTPException(409, "No current incident.")
    record(
        db, u.name, "Investigating", source + " · " + str(s["n"]), version=s["version"]
    )
    db.commit()
    return {"ok": True}
