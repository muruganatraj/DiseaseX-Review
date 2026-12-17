import os
from math import isclose
import pytest
from scipy.special import expit


@pytest.mark.parametrize("task", ["any", "alert"])
def test_explorer_reconstructs_predictions(app, task):
    from care.db import Session, Model, select, data
    from care.registry import load
    from care.explorer import inspect
    from care.learning import explain

    with Session() as db:
        models = list(db.scalars(select(Model).filter_by(task=task, batch="Notebook")))
        assert len(models) == 7
        row = data()[1][802]["fields"]
        for m in models:
            bundle = load(m.sha)
            d = inspect(bundle, row, m.key)
            expected = m.scores["802"]
            assert d["score"] == pytest.approx(expected)
            result = explain(bundle, row)
            assert result["groups"].keys() == result["effects"].keys()
            displayed = [key for fields in result["groups"].values() for key in fields]
            assert sorted(displayed) == sorted(m.stats["fields"])
            assert result["values"] == {key: row[key] for key in displayed}
            assert result["base"] + sum(result["effects"].values()) == pytest.approx(
                expected
            )
            if d["family"] == "LR":
                value = expit(
                    d["bias"]
                    + sum(x * w for x, w in zip(d["x"], d["weights"], strict=True))
                )
            elif d["family"] == "NN":
                value = d["layers"][-1]["a"][0]
            else:
                value = d["aggregate"][-1]
                for idx in {0, d["total"] // 2, d["total"] - 1}:
                    node = inspect(bundle, row, m.key, idx)["tree"]
                    while node.get("children"):
                        (child,) = [c for c in node["children"] if c["active"]]
                        node = child
                    assert isclose(node["value"], d["steps"][idx], abs_tol=1e-10)
            assert value == pytest.approx(expected)


@pytest.mark.skipif(
    "TEST_WORKBOOK" not in os.environ,
    reason="Original workbook required for parity check",
)
def test_parity(app):
    from care.db import Session, Model, select
    from care.insights import capacity

    with Session() as db:
        m = db.scalar(
            select(Model).filter_by(task="alert", key="NN2", batch="Notebook")
        )
        b = db.scalar(select(Model).filter_by(task="any", key="GB2", batch="Notebook"))
        assert b.stats["validation"]["auc"] == pytest.approx(0.769943653)
        assert b.stats["test"]["auc"] == pytest.approx(0.717738308)
        assert m.stats["validation"]["auc"] == pytest.approx(0.73159861)
        assert m.stats["test"]["auc"] == pytest.approx(0.70804668)
        assert m.stats["threshold"] == pytest.approx(0.06983316875)
        assert m.scores["802"] == pytest.approx(0.036310527)
        plans = capacity(m, 20)
        assert [plans[k]["found"] for k in ("fixed", "model", "rule")] == [92, 86, 84]
        assert plans["fixed"]["n"] == 98 and plans["model"]["linked"] == 56
