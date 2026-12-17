"""Versioned bundles and resumable, independently committed training jobs."""

import time
import hashlib
import logging
import tempfile
from functools import lru_cache
import joblib
from sqlalchemy import select
from .db import ART, Model, Active, Job, Session, data, record
from .learning import train, recipe


def fit(db, task, family, variant=0, inputs="finalist", seed=42, batch="Notebook"):
    dataset, rows = data()
    key, label, fields = recipe(task, family, variant, inputs)
    bundle, stats, scores = train(rows.values(), task, key, fields, seed)
    ART.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(dir=ART, delete=False) as out:
        joblib.dump(bundle, out, compress=3)
    path = ART / out.name
    sha = hashlib.sha256(path.read_bytes()).hexdigest()
    path.replace(ART / (sha + ".joblib"))
    model = Model(
        task=task,
        key=key,
        inputs=label,
        seed=seed,
        stats=stats,
        dataset=dataset,
        sha=sha,
        scores=scores,
        batch=batch,
    )
    db.add(model)
    db.flush()
    return model


@lru_cache(maxsize=12)
def load(sha):
    import io

    raw = (ART / (sha + ".joblib")).read_bytes()
    if hashlib.sha256(raw).hexdigest() != sha:
        raise RuntimeError("Artifact integrity failure")
    return joblib.load(io.BytesIO(raw))


def active(db):
    return {
        m.task: m
        for m in db.scalars(select(Model).join(Active, Active.current == Model.id))
    }


def guard(m):
    s = m.stats
    faults = []
    if m.dataset != data()[0]:
        faults.append("Dataset mismatch")
    if s["validation"]["auc"] < 0.65:
        faults.append("Validation AUC below 0.65")
    if s["validation"]["balanced"] < 0.55:
        faults.append("Balanced accuracy below 55%")
    if m.task == "alert" and not 0 < s["threshold"] < 1:
        faults.append("Invalid review cutoff")
    return faults


def next_job():
    with Session.begin() as db:
        job = db.scalar(
            select(Job)
            .where(
                (Job.state == "Queued")
                | ((Job.state == "Running") & (Job.updated < time.time() - 900))
            )
            .order_by(Job.id)
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        if job is None:
            return False
        job.state = "Running"
        job.updated = time.time()
        ident = job.id
    try:
        cfg = job.config.copy()
        todo = cfg.pop("families")
        for family in todo[job.done :]:
            with Session.begin() as db:
                current = db.get(Job, ident, with_for_update=True)
                model = fit(db, family=family, batch=f"Run {ident}", **cfg)
                current.done += 1
                current.updated = time.time()
                if current.done == len(todo):
                    current.state = "Complete"
                record(
                    db,
                    "worker",
                    "Trained",
                    f"Run {ident} · {model.key}",
                    version=model.id,
                )
    except Exception:
        logging.exception("Training failed for job %s", ident)
        with Session.begin() as db:
            db.get(Job, ident).state = "Failed"
            record(db, "worker", "Training failed", f"Run {ident}")
    return True


if __name__ == "__main__":
    while True:
        if not next_job():
            time.sleep(1)
