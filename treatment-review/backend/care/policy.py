"""Keep operational priority, model classification and observed outcomes distinct."""

from datetime import date
import pandas as pd
from .features import features, exclusions, warning, risks
from .learning import explain
from .registry import load


def score(snapshot, models, explanations=True):
    fields = features(snapshot)
    reasons = exclusions(snapshot)
    details = {}
    for task, m in models.items():
        if task == "alert" and reasons:
            continue
        bundle = load(m.sha)
        raw = pd.DataFrame([fields])[m.stats["fields"]]
        p = float(bundle["model"].predict_proba(raw)[0, 1])
        details[task] = dict(
            version=m.id,
            algorithm=m.key,
            probability=p,
            cut=m.stats["cut"],
            explanation=explain(bundle, fields) if explanations else None,
        )
    threshold = models["alert"].stats["threshold"]
    flag = not reasons and details["alert"]["probability"] <= threshold
    return dict(
        treatment_likelihood=details["any"]["probability"],
        models=details,
        screened=not reasons,
        reasons=reasons,
        threshold=threshold,
        flagged=flag,
        route=("Clinician review" if snapshot.linked_clinician else "Resolve clinician")
        if flag
        else "No alert",
        warning=warning(snapshot),
        risk=risks(snapshot),
        versions={k: m.id for k, m in models.items()},
    )


def incoming(pid, s, models):
    result = score(s, models, False)
    return dict(
        id=pid,
        date=date.today().isoformat(),
        split="intake",
        validation=False,
        state="UNKNOWN",
        insurance="UNKNOWN",
        snapshot=s.model_dump(),
        screened=result["screened"],
        fields=features(s),
        warning=result["warning"],
        risk=result["risk"],
        prediction=result,
    )


def summary(r, c, models):
    pid = r["id"]
    s = r["snapshot"]
    pinned = r.get("prediction")
    if pinned:
        p = pinned["models"].get("alert", {}).get("probability")
        any_p = pinned["treatment_likelihood"]
        flag = pinned["flagged"]
        version = pinned["versions"]["alert"]
    else:
        p = models["alert"].scores.get(str(pid))
        any_p = models["any"].scores[str(pid)]
        flag = p is not None and p <= models["alert"].stats["threshold"]
        version = models["alert"].id
    return dict(
        id=pid,
        date=r["date"],
        split=r["split"],
        validation=r["validation"],
        age=s["age"],
        gender=s["gender"],
        setting=s["setting"],
        specialty=s["specialty"],
        linked=s["linked_clinician"],
        state=r["state"],
        insurance=r["insurance"],
        risk=r["risk"],
        warning=r["warning"],
        probability=p,
        any=any_p,
        flag=flag,
        version=version,
        status=c.status if c else "Reference",
        owner=c.owner if c else None,
        revision=c.revision if c else 0,
    )
