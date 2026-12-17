"""Diagnosis-time contract. Both raw workbook events and JSON requests use this path."""

import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path
from typing import Literal
import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, field_validator

FEATURE_VERSION = "track2.v1"
RISK = (
    "DIABETES",
    "HEART_DISEASE",
    "HYPERTENSION",
    "IMMUNOCOMPROMISED",
    "MENTAL_HEALTH_DISORDERS",
    "OBESITY",
)
SYMPTOMS = (
    "ACUTE_PHARYNGITIS",
    "ACUTE_URI",
    "CHILLS",
    "CONGESTION",
    "COUGH",
    "DIARRHEA",
    "DIFFICULTY_BREATHING",
    "FATIGUE",
    "FEVER",
    "HEADACHE",
    "LOSS_OF_TASTE_OR_SMELL",
    "MUSCLE_ACHE",
    "NAUSEA_AND_VOMITING",
    "SORE_THROAT",
)
WARNINGS = ("LOW_CONTRAINDICATION", "MEDIUM_CONTRAINDICATION", "HIGH_CONTRAINDICATION")
SITES = {
    "CLINIC - RURAL HEALTH": "RURAL HEALTH CLINIC",
    "CLINIC - FEDERALLY QUALIFIED HEALTH CENTER (FQHC)": "FEDERALLY QUALIFIED HEALTH CENTER",
    "AMBULATORY SURGERY CENTER": "AMBULATORY SURGICAL CENTER",
}
CORE = [
    "PATIENT_AGE",
    "PATIENT_GENDER",
    "NUM_CONDITIONS",
    "LOCATION_TYPE",
    "PHYSICIAN_TYPE",
]
FIVE = CORE + ["SYMPTOMS_5"]
TIMED = CORE + [f"Risk 90 | {k}" for k in RISK] + ["SYM_DECAY_3D"]
COUNTS = CORE + ["CARE_DAYS_365", "SYMPTOMS_5", "MED_LEVELS_365"]
GROUPS = {
    "Age": ["PATIENT_AGE"],
    "Gender": ["PATIENT_GENDER"],
    "Prior conditions": ["NUM_CONDITIONS"]
    + [f"Risk {h} | {k}" for h in (90, 730) for k in RISK],
    "Care setting": ["LOCATION_TYPE"],
    "Specialty": ["PHYSICIAN_TYPE"],
    "Recent symptoms": ["SYM_DECAY_3D", "SYMPTOMS_5"],
    "Care days": ["CARE_DAYS_365"],
    "Medication warnings": ["MED_LEVELS_365"],
}


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class Event(Strict):
    code: str
    days: int = Field(ge=1, le=45000)

    @field_validator("code")
    @classmethod
    def supported(cls, v):
        if v not in RISK + SYMPTOMS + WARNINGS:
            raise ValueError("Unsupported prior event")
        return v


class Snapshot(Strict):
    age: int = Field(ge=0, le=120)
    gender: Literal["F", "M"]
    setting: str = Field(min_length=1, max_length=180)
    specialty: str = Field(min_length=1, max_length=180)
    previous_drug_a: bool
    order_known_at_diagnosis: bool
    linked_clinician: bool
    events: list[Event] = Field(max_length=5000)
    onset_days: int | None = Field(default=None, ge=0, le=365)

    @field_validator("setting", "specialty")
    @classmethod
    def normalize(cls, v):
        key = " ".join(v.upper().split())
        return SITES.get(key, key)


def risks(s):
    return sorted({e.code for e in s.events if e.code in RISK})


def exclusions(s):
    reasons = []
    if s.age <= 12:
        reasons.append("Age is 12 or younger")
    if s.age < 65 and not risks(s):
        reasons.append("No recorded age or condition risk signal")
    if s.previous_drug_a:
        reasons.append("Prior Drug A record")
    if s.order_known_at_diagnosis:
        reasons.append("Drug A order already known")
    return reasons


def features(s):
    """One item per cleaned occurrence. A symptom day contributes once across codes."""
    times = defaultdict(list)
    for e in s.events:
        times[e.code].append(e.days)
    days = {e.days for e in s.events if e.days <= 365 and e.code in SYMPTOMS}
    result = dict(
        PATIENT_AGE=s.age,
        PATIENT_GENDER=s.gender,
        NUM_CONDITIONS=len(risks(s)),
        LOCATION_TYPE=s.setting,
        PHYSICIAN_TYPE=s.specialty,
        SYMPTOMS_5=len(
            {e.code for e in s.events if e.code in SYMPTOMS and e.days <= 5}
        ),
        CARE_DAYS_365=len({e.days for e in s.events if e.days <= 365}),
        MED_LEVELS_365=len(
            {e.code for e in s.events if e.code in WARNINGS and e.days <= 365}
        ),
        SYM_DECAY_3D=math.fsum(2 ** (-d / 3) for d in days),
    )
    for code in RISK:
        for half in (90, 730):
            result[f"Risk {half} | {code}"] = math.fsum(
                2 ** (-d / half) for d in times[code]
            )
    return result


def warning(s):
    return next(
        (
            code.split("_")[0].title()
            for code in reversed(WARNINGS)
            if any(e.code == code and e.days <= 365 for e in s.events)
        ),
        "None",
    )


def prepare(path: Path):
    """Clean the supplied workbook, preserve full encounter rows, and isolate outcomes."""
    tables = pd.read_excel(
        path,
        sheet_name=["fact_txn", "dim_patient", "dim_physician"],
        keep_default_na=False,
        na_values=[""],
    )
    tx, pt, dr = tables["fact_txn"], tables["dim_patient"], tables["dim_physician"]
    for frame in [tx, pt, dr]:
        for col in frame:
            if col in ["PATIENT_ID", "PHYSICIAN_ID", "BIRTH_YEAR"]:
                frame[col] = frame[col].astype("Int64")
            elif col == "TXN_DT":
                frame[col] = pd.to_datetime(frame[col], errors="raise")
            else:
                frame[col] = (
                    frame[col]
                    .astype("string")
                    .str.strip()
                    .str.upper()
                    .str.replace(r"\s+", " ", regex=True)
                    .replace("", pd.NA)
                )
    pid = "PATIENT_ID"
    pt = pt.set_index(pid, verify_integrity=True).sort_index()
    dr = dr.set_index("PHYSICIAN_ID", verify_integrity=True)
    if (
        not tx[pid].isin(pt.index).all()
        or not tx.PHYSICIAN_ID.dropna().isin(dr.index).all()
        or tx.TXN_DT.isna().any()
    ):
        raise ValueError("Invalid patient, date or physician link")
    tx.TXN_LOCATION_TYPE = tx.TXN_LOCATION_TYPE.replace(SITES)
    tx = tx.drop_duplicates()
    dx = tx[tx.TXN_DESC == "DISEASE_X"]
    dates = dx.groupby(pid).TXN_DT.min()
    if not dates.index.equals(pt.index):
        raise ValueError("Missing diagnosis")
    first = dx[dx.TXN_DT == dx[pid].map(dates)]
    order = first[
        [pid, "TXN_DT", "PHYSICIAN_ID", "TXN_LOCATION_TYPE", "INSURANCE_TYPE"]
    ].apply(
        lambda r: hashlib.sha256(
            json.dumps(["v1", *map(str, r)], separators=(",", ":")).encode()
        ).hexdigest(),
        axis=1,
    )
    encounter = (
        first.assign(missing=first.PHYSICIAN_ID.isna(), order=order)
        .sort_values([pid, "missing", "order"])
        .drop_duplicates(pid)
        .set_index(pid)
    )
    lag = (tx[pid].map(dates) - tx.TXN_DT).dt.days
    prev = tx.loc[
        lag.gt(0) & tx.TXN_TYPE.ne("TREATMENTS") & tx.TXN_DESC.ne("DISEASE_X"),
        [pid, "TXN_DESC"],
    ].assign(days=lag)
    events = defaultdict(list)
    for k, code, d in prev.itertuples(index=False, name=None):
        events[int(k)].append(Event(code=code, days=int(d)))
    rx = tx[tx.TXN_DESC == "DRUG A"]
    first_rx = rx.groupby(pid).TXN_DT.min().reindex(pt.index)
    window = set(rx.loc[lag.loc[rx.index].between(-5, 0), pid])
    rows = []

    def text(v):
        return "UNKNOWN" if pd.isna(v) else str(v)

    for k, birth, gender in pt[["BIRTH_YEAR", "GENDER"]].itertuples():
        k = int(k)
        date = dates[k]
        v = encounter.loc[k]
        doc = v.PHYSICIAN_ID
        clinician = dr.loc[doc] if pd.notna(doc) else {}
        early = bool(first_rx[k] < date)
        snap = Snapshot(
            age=int(date.year - birth),
            gender=gender,
            setting=text(v.TXN_LOCATION_TYPE),
            specialty=text(clinician.get("PHYSICIAN_TYPE")),
            previous_drug_a=early,
            linked_clinician=pd.notna(doc),
            order_known_at_diagnosis=False,
            events=sorted(events[k], key=lambda e: e.days),
        )
        split = (
            "test"
            if date >= pd.Timestamp("2022-06-27")
            else "gap"
            if date >= pd.Timestamp("2022-06-22")
            else "training"
        )
        rows.append(
            dict(
                id=k,
                date=str(date.date()),
                split=split,
                validation="2022-06-10" <= str(date.date()) <= "2022-06-21",
                state=text(clinician.get("STATE")),
                insurance=text(v.INSURANCE_TYPE),
                risk=risks(snap),
                warning=warning(snap),
                snapshot=snap.model_dump(),
                screened=not exclusions(snap),
                fields=features(snap),
                outcome=dict(
                    first=str(first_rx[k].date()) if pd.notna(first_rx[k]) else None,
                    alert=int(k in window),
                    any=int(pd.notna(first_rx[k])),
                ),
            )
        )
    return rows
