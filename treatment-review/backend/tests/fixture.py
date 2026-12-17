"""Build fictional, schema-compatible records for CI. No workbook data is committed."""

from datetime import datetime, timedelta
from random import Random
from openpyxl import Workbook


def generate(path):
    rng = Random(27)
    book = Workbook()
    pat = book.active
    pat.title = "dim_patient"
    pat.append(["PATIENT_ID", "BIRTH_YEAR", "GENDER"])
    doc = book.create_sheet("dim_physician")
    doc.append(["PHYSICIAN_ID", "STATE", "PHYSICIAN_TYPE"])
    doc.append([1, "TX", "EMERGENCY MEDICINE"])
    doc.append([2, "NY", "GENERAL PRACTICE"])
    tx = book.create_sheet("fact_txn")
    tx.append(
        [
            "PATIENT_ID",
            "TXN_DT",
            "PHYSICIAN_ID",
            "TXN_LOCATION_TYPE",
            "INSURANCE_TYPE",
            "TXN_TYPE",
            "TXN_DESC",
        ]
    )
    for i in range(1, 1501):
        age = rng.randrange(19, 96)
        pat.append([i, 2022 - age, "F" if i % 3 else "M"])
        day = datetime(2022, 6, 1) + timedelta(days=i % 30)
        low = rng.random() < 0.4
        setting = "EMERGENCY ROOM - HOSPITAL" if low else "OFFICE"
        doctor = None if i % 5 == 0 else 1 if low else 2
        tx.append([i, day, doctor, setting, "OTHER", "CONDITIONS", "DISEASE_X"])
        tx.append(
            [
                i,
                day - timedelta(days=i % 90 + 1),
                doctor,
                setting,
                "OTHER",
                "CONDITIONS",
                "DIABETES",
            ]
        )
        if rng.random() < 0.2:
            tx.append(
                [
                    i,
                    day - timedelta(days=3),
                    doctor,
                    setting,
                    "OTHER",
                    "SYMPTOMS",
                    "COUGH",
                ]
            )
        if rng.random() < (0.05 if low else 0.67):
            tx.append(
                [
                    i,
                    day + timedelta(days=1),
                    doctor,
                    setting,
                    "OTHER",
                    "TREATMENTS",
                    "DRUG A",
                ]
            )
    book.save(path)


if __name__ == "__main__":
    import sys

    generate(sys.argv[1])
