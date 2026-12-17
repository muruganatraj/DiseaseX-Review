"""Replay policies on a fixed cohort. No test outcome is used for ranking."""

from collections import Counter
from math import ceil
import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score
from .db import data


def capacity(model, share):
    study = [r for r in data()[1].values() if r["screened"]]
    tr = pd.DataFrame(
        [
            {"site": r["snapshot"]["setting"], "label": r["outcome"]["alert"]}
            for r in study
            if r["split"] == "training"
        ]
    )
    grouped = tr.groupby("site").label.agg(["size", "mean"])
    rates = grouped.loc[grouped["size"] >= 20, "mean"]
    base = tr.label.mean()
    frame = pd.DataFrame(
        [
            dict(
                id=r["id"],
                model=model.scores[str(r["id"])],
                rule=rates.get(r["snapshot"]["setting"], base),
                linked=r["snapshot"]["linked_clinician"],
                missing=1 - r["outcome"]["alert"],
            )
            for r in study
            if r["split"] == "test"
        ]
    ).set_index("id")
    count = ceil(len(frame) * share / 100)
    frame = frame.sort_index().sample(frac=1, random_state=42)
    total = int(frame.missing.sum())

    def view(sub):
        n = len(sub)
        found = int(sub.missing.sum())
        return dict(
            n=n,
            found=found,
            linked=int(sub.linked.sum()),
            linked_missing=int(sub[sub.linked].missing.sum()),
            missed=total - found,
            precision=found / n if n else None,
            recall=found / total,
            ids=sub.index.tolist(),
        )

    return dict(
        n=len(frame),
        total=total,
        fixed=view(frame[frame.model <= model.stats["threshold"]]),
        model=view(frame.nsmallest(count, "model")),
        rule=view(frame.nsmallest(count, "rule")),
        random=total * count / len(frame),
        threshold=model.stats["threshold"],
        version=model.id,
    )


def histogram(ref, sample):
    a, b = Counter(ref), Counter(sample)
    keys = sorted(set(a) | set(b), key=lambda k: -a[k] - b[k])
    bins = [
        dict(label=str(k), train=a[k] / len(ref), current=b[k] / len(sample))
        for k in keys
    ]
    return dict(
        distance=sum(abs(x["train"] - x["current"]) for x in bins) / 2, bins=bins
    )


def monitor(m, cases, source):
    rows = list(data()[1].values())
    tr = [r for r in rows if r["split"] == "training" and r["screened"]]
    group = [r for r in rows if r["split"] == "test" and r["screened"]]
    if source == "intake":
        group = [
            dict(c.intake, feedback=c.feedback)
            for c in cases
            if c.intake
            and c.intake["screened"]
            and c.intake["prediction"]["versions"]["alert"] == m.id
        ]
    if not group:
        return dict(n=0, version=m.id, alerts=[])

    def score(r):
        return (
            r["prediction"]["models"]["alert"]["probability"]
            if "prediction" in r
            else m.scores[str(r["id"])]
        )

    bins = [0.05, 0.1, 0.2, 0.4]
    checks = {
        "Age": lambda r: "Under 45"
        if r["snapshot"]["age"] < 45
        else "45–64"
        if r["snapshot"]["age"] < 65
        else "65+",
        "Gender": lambda r: r["snapshot"]["gender"],
        "Setting": lambda r: r["snapshot"]["setting"],
        "Specialty": lambda r: r["snapshot"]["specialty"],
        "Conditions": lambda r: str(len(r["risk"])),
        "Medication warnings": lambda r: r["warning"],
        "Clinician link": lambda r: "Present"
        if r["snapshot"]["linked_clinician"]
        else "Missing",
        "Symptom days": lambda r: "Recent"
        if r["fields"]["SYMPTOMS_5"]
        else "No recent symptoms",
        "Score": lambda r: ["<5%", "5–10%", "10–20%", "20–40%", "40%+"][
            sum(score(r) >= k for k in bins)
        ],
        "Flag": lambda r: "Flagged" if score(r) <= m.stats["threshold"] else "No flag",
    }
    for col in m.stats["fields"]:
        if col.startswith("Risk ") or col in [
            "SYM_DECAY_3D",
            "MED_LEVELS_365",
            "CARE_DAYS_365",
        ]:
            checks[col] = (
                lambda r, k=col: "Zero"
                if r["fields"][k] == 0
                else "≤0.25"
                if r["fields"][k] <= 0.25
                else "≤1"
                if r["fields"][k] <= 1
                else ">1"
            )
    shifts = [
        dict(name=key, **histogram(list(map(fn, tr)), list(map(fn, group))))
        for key, fn in checks.items()
    ]
    alerts = [
        s["name"] + " moved by at least 10 percentage points"
        for s in shifts
        if s["distance"] >= 0.1 and len(group) >= 100
    ]

    def performance(sub):
        known = [r for r in sub if source == "replay" or r["feedback"] is not None]
        y = [
            r["outcome"]["alert"] if source == "replay" else int(r["feedback"])
            for r in known
        ]
        p = [score(r) for r in known]
        return dict(
            n=len(sub),
            mature=len(y),
            auc=float(roc_auc_score(y, p)) if len(set(y)) == 2 else None,
            flags=sum(score(r) <= m.stats["threshold"] for r in sub),
            observed=float(np.mean(y)) if y else None,
            expected=float(np.mean(p)) if y else None,
        )

    perf = performance(group)
    if (
        perf["mature"] >= 100
        and perf["auc"] is not None
        and perf["auc"] < m.stats["validation"]["auc"] - 0.05
    ):
        alerts.append("ROC-AUC fell by at least 0.05 versus validation")
    days = [
        dict(date=d, **performance([r for r in group if r["date"] == d]))
        for d in sorted({r["date"] for r in group})
    ]
    return dict(
        **perf,
        version=m.id,
        reference=len(tr),
        baseline=m.stats["validation"]["auc"],
        alerts=alerts,
        days=days,
        shifts=sorted(shifts, key=lambda s: -s["distance"]),
    )
