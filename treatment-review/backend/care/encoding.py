from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.pipeline import make_pipeline

blocked = {
    "DISEASE_X",
    "DRUG A",
    "TARGET",
    "PATIENT_ID",
    "DAYS_0_5",
    "PHYSICIAN_ID",
    "DISEASEX_DT",
}


def make_estimator(frame, fields, estimator):
    """Build a fresh transformation pipeline. Fit it only on the current training patients."""
    if not blocked.isdisjoint(fields) or len(fields) != len(set(fields)):
        raise ValueError("Review predictor roles and duplicate inputs.")
    cats = frame[fields].select_dtypes(exclude="number").columns.tolist()
    nums = [f for f in fields if f not in cats]
    encoder = OneHotEncoder(
        min_frequency=12, handle_unknown="infrequent_if_exist", sparse_output=False
    )
    transform = ColumnTransformer(
        [("numbers", StandardScaler(), nums), ("categories", encoder, cats)]
    )
    return make_pipeline(transform, estimator)
