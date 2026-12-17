# Signal code, data and model versioning

A score depends on the patient information available at diagnosis, the fitted model and the review rule in effect. To investigate a decision, start with the version used for that case. The active model may have changed since then.

## What Signal records today

| Asset | Identifier | Where to find it |
| --- | --- | --- |
| Application code | Git commit and `BUILD_VERSION` | The [run script](treatment-review/run) uses the short Git commit when available. Direct Compose starts default to `local` unless a build version is supplied. |
| Dependencies and database | Python requirements, npm lockfile and Alembic revision | [Backend dependencies](treatment-review/backend/requirements.txt), [web lockfile](treatment-review/web/package-lock.json) and [migrations](treatment-review/backend/migrations/versions) |
| Input data | SHA-256 fingerprint of the workbook bytes | [Bootstrap](treatment-review/backend/care/seed.py) stores the fingerprint as the dataset ID in PostgreSQL. |
| Feature definitions | `FEATURE_VERSION`, currently `track2.v1` | [Feature code](treatment-review/backend/care/features.py) defines the version. The [data loader](treatment-review/backend/care/db.py) checks it before using saved snapshots. |
| Fitted model | Numeric version ID in this database and a SHA-256 digest of the saved pipeline | The [registry](treatment-review/backend/care/registry.py) stores metadata in PostgreSQL and a file named `<digest>.joblib` in the `models` volume. |
| Active deployment | Current and previous model IDs for each objective | [Model management](treatment-review/backend/care/management.py) records the actor, version change and reason when a user activates a model or rolls back. |
| Case decision | Case revision and alert version | [Review handling](treatment-review/backend/care/reviews.py) records the action against the version shown. A stale revision or version returns HTTP 409 and requires a refresh. |

A model number is local to one database. A build marked `local` cannot identify a unique commit. Record the full Git revision, working-tree status, dataset ID, model digest and environment when sharing results across installations.

## Distinguish the two objectives

| Objective | Initial model | What the score describes |
| --- | --- | --- |
| `any` | GB2, gradient boosting | Any recorded Drug A in the export, including earlier records |
| `alert` | NN2, neural network | A Drug A record from diagnosis through day five among patients who pass the screen |

Only the alert objective can put a patient on the review list. The [training code](treatment-review/backend/care/learning.py) stores the classification cutoff as `cut` and the operational review cutoff as `threshold`. The latter is the 20th percentile of pooled validation scores, about **6.98%** for the initial alert model. The separate capacity comparison ranks patients to fill a set number of review slots.

## Trace a prediction

1. Inspect `versions` in the response from `POST /api/v1/predict` or the saved intake record. Check the screening reasons first. A known Drug A order suppresses the alert calculation even though the response lists the active version IDs.
2. As a team user, open **Model registry** or call `GET /api/v1/models`. Match the objective and version ID. Record the model key, inputs, seed, code version, dataset ID, cutoff, validation results and artifact digest.
3. Check which record you are reviewing. Historical replay uses the active models. Saved intake retains the model IDs and prediction from the time of intake. The review history associates actions with the alert version in use.
4. To reproduce the original decision, use the corresponding code, input snapshot, feature definitions and trusted model bundle. When loading a bundle from disk, Signal checks its digest before deserialization. Keep the database and model files together when backing up or restoring.

## Reproduce the exercise baseline

Run these read-only checks from the repository root.

```sh
git rev-parse HEAD
git status --short
python3 -c 'from pathlib import Path; import hashlib; print(hashlib.sha256(Path("LT_Interview_Exercise_Director.xlsx").read_bytes()).hexdigest())'
```

Compare the printed digest with `dataset` for the selected model. Start the application using the [contributor guide](CONTRIBUTING.md). On a fresh database, bootstrap fits seven model families per objective and selects the initial GB2 and NN2 versions. A restart reuses saved state. For a baseline check, follow the [notebook comparison instructions](ci-cd-and-release-management.md#check-agreement-with-the-notebook).

The [patient table](model_table.csv) cannot reconstruct the dated history needed for the three-day symptom and 90-day condition weights. Use the original workbook. If it changes, bootstrap refuses to reuse the old dataset. Use a separate Compose project and empty volumes as described in the [application guide](treatment-review/README.md). Preserve the existing review history.

## Train, activate and roll back

- **Train.** A team member queues a comparison in **Training lab**. The worker saves each successful candidate separately. Training alone leaves the active models in place.
- **Review.** The [activation checks](treatment-review/backend/care/registry.py) require a matching dataset, mean validation ROC-AUC of at least **0.65**, validation balanced accuracy of at least **55%** and, for the alert objective, a review cutoff strictly between zero and one. ROC-AUC measures ranking. Balanced accuracy averages sensitivity and specificity.
- **Activate.** Compare the candidate with the active version on the same dates. For the alert model, also compare the care-setting rule at equal capacity. Supply the expected current version and a reason. A successful activation moves the former version into the previous slot for that objective.
- **Recover.** Select the previous compatible version and enter a rollback reason. Verify a known score, the review decision and the audit event. Model rollback leaves application code and database migrations unchanged.

These are local controls. For a site pilot, retain an approved record tying the build, environment, data snapshot, rule set and model files to the decision to deploy. See [CI/CD and release management](ci-cd-and-release-management.md).

## Resolve conflicts without losing evidence

Use a short-lived branch for a single change. Fetch the latest `origin/main` and update your branch before review. Rebase only private work. Merge shared branches without rewriting another contributor's history.

| Conflict | Resolution |
| --- | --- |
| Feature or screening logic | Resolve intent with the feature owner. For eligibility or routing changes, involve clinical operations. Recheck boundary cases and notebook agreement. |
| Notebook or exported CSV | Resolve source cells and assumptions first. Re-execute in a clean working copy and verify the generated table. Avoid hand-merging rows or saved outputs. |
| Web dependencies | Reconcile `package.json`, regenerate the lockfile with npm and repeat `npm ci`, tests and the build. |
| Divergent schema revisions | Inspect both migrations, create a merge revision if needed and test upgrades from each path on disposable data. |

Review the final diff, rerun affected checks and explain any changed scores or workload in the pull request.
