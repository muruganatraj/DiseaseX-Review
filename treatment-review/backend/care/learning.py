"""Chronological validation, final fitting and an independent decision policy."""

from pathlib import Path
import json
from math import comb
from time import perf_counter
import numpy as np
import pandas as pd
from sklearn.metrics import (
    roc_curve,
    roc_auc_score,
    average_precision_score,
    precision_recall_curve,
    confusion_matrix,
    f1_score,
    brier_score_loss,
)
from sklearn.calibration import calibration_curve
from .algorithms import classifier
from .encoding import make_estimator
from .features import CORE, COUNTS, TIMED, FIVE, GROUPS

FINAL = json.loads(Path(__file__).with_name("finalists.json").read_text())
RECIPES = {"alert": FINAL["Alert"], "any": FINAL["Any Drug A record"]}
INPUTS = {"core": CORE, "counts": COUNTS, "timed": TIMED, "recent": FIVE}
CHAMPIONS = {"alert": "NN2", "any": "GB2"}


def recipe(task, family, variant=0, inputs="finalist"):
    name, label, fields = next(x for x in RECIPES[task] if x[0][:-1] == family)
    return (
        family + str(variant) if variant else name,
        label if inputs == "finalist" else inputs,
        INPUTS.get(inputs, fields),
    )


def cutoff(y, p):
    f, t, c = roc_curve(y, p, drop_intermediate=False)
    ok = np.isfinite(c)
    j = (t - f)[ok]
    return float(c[ok][np.isclose(j, j.max(), atol=1e-12, rtol=0)][0])


def metrics(y, p, cut):
    h = p >= cut
    tn, fp, fn, tp = map(int, confusion_matrix(y, h, labels=[0, 1]).ravel())
    return dict(
        auc=float(roc_auc_score(y, p)),
        ap=float(average_precision_score(y, p)),
        brier=float(brier_score_loss(y, p)),
        matrix=[tn, fp, fn, tp],
        n=len(y),
        precision=tp / (tp + fp) if tp + fp else None,
        recall=tp / (tp + fn),
        precision_no=tn / (tn + fn) if tn + fn else None,
        recall_no=tn / (tn + fp),
        balanced=(tn / (tn + fp) + tp / (tp + fn)) / 2,
        accuracy=(tn + tp) / len(y),
        f1=float(f1_score(y, h, average="macro")),
    )


def curves(y, p):
    def pairs(a, b):
        idx = np.unique(np.linspace(0, len(a) - 1, min(len(a), 151), dtype=int))
        return [[float(a[i]), float(b[i])] for i in idx]

    x, z, _ = roc_curve(y, p)
    pp, r, _ = precision_recall_curve(y, p)
    frac, mean = calibration_curve(y, p, n_bins=10, strategy="quantile")
    return dict(
        roc=pairs(x, z), pr=pairs(r[::-1], pp[::-1]), calibration=pairs(mean, frac)
    )


def trajectory(key, m, x, y, rounds):
    family = key[:-1]
    est = m[-1]
    arr = m[0].transform(x)
    if family == "NN":
        return "Training loss by epoch", list(map(float, est.loss_curve_))
    if family in ("GB", "HB"):
        return "Training AUC by stage", [
            float(roc_auc_score(y, p[:, 1])) for p in est.staged_predict_proba(arr)
        ]
    if family in ("RF", "ET"):
        sums = np.zeros(len(x))
        vals = []
        for i, t in enumerate(est.estimators_, 1):
            sums += t.predict_proba(arr)[:, 1]
            vals.append(float(roc_auc_score(y, sums / i)))
        return "Training AUC by tree count", vals
    return "Validation AUC by round", [r["auc"] for r in rounds]


def train(rows, task, key, fields, seed=42):
    cohort = [r for r in rows if task == "any" or r["screened"]]
    ids = [r["id"] for r in cohort]
    x = pd.DataFrame([r["fields"] for r in cohort], index=ids)[fields].sort_index()
    dates = pd.Series(
        pd.to_datetime([r["date"] for r in cohort]), index=ids
    ).sort_index()
    first = pd.Series(
        pd.to_datetime([r["outcome"]["first"] for r in cohort]), index=ids
    ).sort_index()
    actual = pd.Series([r["outcome"][task] for r in cohort], index=ids).sort_index()

    def known(start):
        return first.lt(start).astype(int) if task == "any" else actual

    folds = []
    oof = []
    final = pd.Timestamp("2022-06-27")
    for day in [10, 14, 18, 27]:
        start = final.replace(day=day)
        tr = x.loc[dates < start - pd.Timedelta(days=5)]
        va = x.loc[(dates >= start) & (dates < start + pd.Timedelta(days=4))]
        y = known(start).loc[tr.index]
        before = perf_counter()
        m = make_estimator(x, fields, classifier(key, seed)).fit(tr, y)
        fit_ms = (perf_counter() - before) * 1e3
        p = pd.Series(m.predict_proba(va)[:, 1], index=va.index)
        if day < 27:
            oof.append(p)
            folds.append(
                dict(
                    day=day,
                    training=len(tr),
                    validation=len(va),
                    train_auc=float(roc_auc_score(y, m.predict_proba(tr)[:, 1])),
                    auc=float(roc_auc_score(known(final).loc[va.index], p)),
                )
            )
    pooled = pd.concat(oof)
    truth = known(final).loc[pooled.index]
    cut = cutoff(truth, pooled)
    threshold = float(pooled.quantile(0.2)) if task == "alert" else None
    val = metrics(truth, pooled, cut)
    val.update(pooled_auc=val["auc"], auc=float(np.mean([f["auc"] for f in folds])))
    test = metrics(actual.loc[p.index], p, cut)
    timings = []
    for _ in range(12):
        t = perf_counter()
        m.predict_proba(va.iloc[:1])
        timings.append((perf_counter() - t) * 1e3)
    t = perf_counter()
    scores = m.predict_proba(x)[:, 1]
    batch = (perf_counter() - t) * 1e6 / len(x)
    title, series = trajectory(key, m, tr, y, folds)
    ref = tr.sample(n=min(128, len(tr)), random_state=42).reset_index(drop=True)
    stats = dict(
        validation=val,
        test=test,
        folds=folds,
        cut=cut,
        threshold=threshold,
        train_n=len(tr),
        width=m[-1].n_features_in_,
        fit_ms=fit_ms,
        latency=float(np.median(timings)),
        batch_us=batch,
        params=m[-1].get_params(),
        fields=fields,
        curves=curves(truth, pooled),
        series=series,
        series_title=title,
    )
    return (
        dict(model=m, reference=ref),
        stats,
        dict(zip(map(str, x.index), map(float, scores), strict=True)),
    )


def explain(bundle, row):
    """Exact group Shapley values with a fixed empirical training background."""
    ref, m = bundle["reference"], bundle["model"]
    groups = {
        label: [field for field in cols if field in ref.columns]
        for label, cols in GROUPS.items()
        if set(cols).intersection(ref.columns)
    }
    n = len(groups)
    bits = np.arange(2**n)
    group_of = {col: i for i, g in enumerate(groups.values()) for col in g}
    hybrids = pd.DataFrame(
        {
            col: np.where(
                ((bits >> group_of[col]) & 1)[:, None],
                row[col],
                ref[col].to_numpy()[None, :],
            ).ravel()
            for col in ref
        }
    )
    v = m.predict_proba(hybrids)[:, 1].reshape(len(bits), len(ref)).mean(axis=1)
    effects = {}
    for i, label in enumerate(groups):
        masks = [b for b in range(2**n) if not b & (1 << i)]
        effects[label] = float(
            sum(
                (v[b | (1 << i)] - v[b]) / (n * comb(n - 1, b.bit_count()))
                for b in masks
            )
        )
    return dict(
        base=float(v[0]),
        effects=effects,
        groups=groups,
        score=float(v[-1]),
        values={k: row[k] for k in ref},
    )
