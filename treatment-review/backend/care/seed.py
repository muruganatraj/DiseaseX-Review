"""Single bootstrap writer. Preserve existing decisions and fail closed on a changed export."""

import hashlib
import os
from pathlib import Path
from sqlalchemy import select
from .db import Session, Data, Case, User, Active, Model, record, password, DEMO, data
from .features import prepare
from .learning import RECIPES, CHAMPIONS
from .registry import fit, load


def seed(path):
    fingerprint = hashlib.sha256(path.read_bytes()).hexdigest()
    with Session.begin() as db:
        old = db.scalar(select(Data.id))
        if old and old != fingerprint:
            raise RuntimeError("Workbook changed. Bootstrap into new volumes.")
        if not old:
            print("Validating source and building snapshots", flush=True)
            rows = prepare(path)
            db.add(Data(id=fingerprint, rows=rows))
            for name, role, label in [
                ("team", "admin", "Drug A team"),
                ("avery", "physician", "Dr. Avery"),
                ("rivera", "physician", "Dr. Rivera"),
            ]:
                secret = os.environ.get(name.upper() + "_PASSWORD")
                if DEMO and not secret:
                    secret = name + "-demo"
                if not secret:
                    raise ValueError(
                        "Provide credentials or explicitly enable demo mode"
                    )
                db.add(
                    User(name=name, role=role, label=label, password=password(secret))
                )
            db.flush()
            for r in rows:
                if r["split"] == "test":
                    owner = (
                        ("avery" if r["id"] % 2 == 0 else "rivera")
                        if r["snapshot"]["linked_clinician"]
                        else None
                    )
                    db.add(Case(id=r["id"], owner=owner))
            record(
                db,
                "system",
                "Imported",
                f"{len(rows)} patient snapshots · {fingerprint[:12]}",
            )
    data()
    for task, entries in RECIPES.items():
        for key, *_ in entries:
            with Session.begin() as db:
                model = db.scalar(
                    select(Model).filter_by(task=task, key=key, batch="Notebook")
                )
                if not model:
                    print("Fitting", task, key, flush=True)
                    model = fit(db, task, key[:-1])
                if key == CHAMPIONS[task] and not db.get(Active, task):
                    db.add(Active(task=task, current=model.id))
                    record(db, "system", "Activated", task, version=model.id)
    with Session() as db:
        for a in db.scalars(select(Active)):
            load(db.get(Model, a.current).sha)


if __name__ == "__main__":
    seed(Path(os.environ["WORKBOOK"]))
