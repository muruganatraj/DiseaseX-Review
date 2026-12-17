"""Read-only adapters for the fitted scikit-learn pipelines. No surrogate trees."""

import numpy as np
import pandas as pd
from scipy.special import expit


def inspect(bundle, fields, key, index=0):
    model = bundle["model"]
    enc, m = model[0], model[-1]
    row = pd.DataFrame([fields])[list(model.feature_names_in_)]
    x = enc.transform(row)
    family = key[:-1]
    labels = [s.split("__", 1)[1] for s in enc.get_feature_names_out()]
    result = dict(
        family=family,
        names=labels,
        x=x[0].tolist(),
        score=float(m.predict_proba(x)[0, 1]),
    )
    if family == "LR":
        return dict(
            **result,
            weights=m.coef_[0].tolist(),
            bias=float(m.intercept_[0]),
            logit=float(m.decision_function(x)[0]),
        )
    if family == "NN":
        layers = []
        a = x[0]
        for j, (w, b) in enumerate(zip(m.coefs_, m.intercepts_, strict=True)):
            z = a @ w + b
            last = j == len(m.coefs_) - 1
            a = expit(z) if last else np.maximum(z, 0)
            layers.append(
                dict(
                    weights=w.T.tolist(),
                    bias=b.tolist(),
                    z=z.tolist(),
                    a=a.tolist(),
                    activation="Sigmoid" if last else "ReLU",
                )
            )
        return dict(**result, layers=layers)

    boosted = family in ("GB", "HB")
    hist = family == "HB"
    trees = m._predictors if hist else m.estimators_ if family != "DT" else [m]
    if not 0 <= index < len(trees):
        raise IndexError("Unknown tree")
    if boosted:
        base = (
            float(m._baseline_prediction[0, 0])
            if hist
            else float(m._raw_predict_init(x)[0, 0])
        )
        logits = np.array([a.item() for a in m.staged_decision_function(x)])
        result.update(
            base=base,
            steps=np.diff(np.r_[base, logits]).tolist(),
            aggregate=expit(logits).tolist(),
        )
    else:
        votes = np.array([t.predict_proba(x)[0, 1] for t in trees])
        result.update(
            steps=votes.tolist(),
            aggregate=(votes.cumsum() / np.arange(1, len(votes) + 1)).tolist(),
        )
    tree = trees[index][0] if boosted else trees[index]
    if hist:
        # Numeric columns only after one-hot encoding. Hist leaf values include shrinkage.
        arr = tree.nodes
        left, right, feature, limit, count, value = [
            arr[k]
            for k in ("left", "right", "feature_idx", "num_threshold", "count", "value")
        ]
        leaves = arr["is_leaf"]
        compare = x[0]
    else:
        t = tree.tree_
        left, right, feature, limit, count = (
            t.children_left,
            t.children_right,
            t.feature,
            t.threshold,
            t.n_node_samples,
        )
        leaves = left < 0
        value = t.value[:, 0, 0] * m.learning_rate if boosted else t.value[:, 0, 1]
        compare = x[0].astype(np.float32)
    scaler = enc.named_transformers_["numbers"]

    def node(i, active):
        obj = dict(
            id=int(i), n=int(count[i]), value=float(value[i]), active=bool(active)
        )
        if not leaves[i]:
            f = feature[i]
            raw = (
                float(limit[i] * scaler.scale_[f] + scaler.mean_[f])
                if f < len(scaler.scale_)
                else None
            )
            yes = float(compare[f]) <= limit[i]
            obj.update(
                feature=int(f),
                cut=float(limit[i]),
                raw=raw,
                children=[
                    node(left[i], active and yes),
                    node(right[i], active and not yes),
                ],
            )
        return obj

    return dict(
        **result, boosted=boosted, tree=node(0, True), index=index, total=len(trees)
    )
