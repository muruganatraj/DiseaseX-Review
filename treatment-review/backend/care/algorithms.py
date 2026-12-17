from sklearn.tree import DecisionTreeClassifier
from sklearn.ensemble import (
    RandomForestClassifier,
    ExtraTreesClassifier,
    GradientBoostingClassifier,
    HistGradientBoostingClassifier,
)
from sklearn.neural_network import MLPClassifier
from sklearn.linear_model import LogisticRegression

# Three reproducible variants per family. The middle variant anchors the common-input comparison.
family_names = {
    "LR": "Logistic regression",
    "DT": "Decision tree",
    "RF": "Random forest",
    "ET": "Extra trees",
    "GB": "Gradient boosting",
    "HB": "Histogram boosting",
    "NN": "Neural network",
}


def classifier(key, seed=42):
    family, i = key[:-1], int(key[-1]) - 1
    if family == "LR":
        return LogisticRegression(C=[0.1, 1, 4][i], max_iter=1500, random_state=seed)
    if family == "DT":
        return DecisionTreeClassifier(
            max_depth=[2, 4, 6][i], min_samples_leaf=20, random_state=seed
        )
    if family in ["RF", "ET"]:
        tree = RandomForestClassifier if family == "RF" else ExtraTreesClassifier
        return tree(
            n_estimators=140,
            min_samples_leaf=[5, 12, 24][i],
            random_state=seed,
            n_jobs=1,
        )
    if family == "GB":
        depth, trees, rate, leaf = [
            (1, 120, 0.08, 15),
            (2, 100, 0.05, 15),
            (3, 80, 0.05, 15),
            (2, 70, 0.05, 15),
            (2, 140, 0.05, 15),
            (2, 100, 0.05, 8),
            (3, 55, 0.05, 15),
            (3, 120, 0.05, 15),
            (3, 80, 0.05, 8),
        ][i]
        return GradientBoostingClassifier(
            max_depth=depth,
            n_estimators=trees,
            learning_rate=rate,
            min_samples_leaf=leaf,
            random_state=seed,
        )
    if family == "HB":
        return HistGradientBoostingClassifier(
            max_iter=75,
            max_leaf_nodes=[3, 5, 9][i],
            learning_rate=0.06,
            l2_regularization=3,
            early_stopping=False,
            random_state=seed,
        )
    if family == "NN":
        return MLPClassifier(
            hidden_layer_sizes=[(4,), (8,), (16, 8)][i],
            alpha=1,
            learning_rate_init=0.01,
            max_iter=800,
            random_state=seed,
        )
    raise ValueError(f"Unknown family {family}")
