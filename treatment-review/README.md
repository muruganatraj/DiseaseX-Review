# Signal · Drug A treatment review

**An offline case-review pilot for Disease X.** The app uses the two selected Track-2 models to prioritize review, explain a score and document a disposition. Every patient in the historical queue comes from the June 27–30 test replay. No message, order or prescription is sent.

## Run locally

1. Install Docker with Compose v2 or later. Start the Docker engine.
2. Place the original `LT_Interview_Exercise_Director.xlsx` one directory above this repository. Alternatively set `WORKBOOK_PATH` to its absolute path. The file is mounted read-only.
3. From this directory run the following command.

```sh
./run
```

Open [Signal](http://127.0.0.1:8080). The first build downloads dependencies, migrates PostgreSQL, reconstructs 4,020 snapshots and fits 14 models. Later starts reuse the database and fitted pipelines. Only the web port is published, on loopback. `PORT=8085 ./run` selects another port. The executed notebook and model table are one directory above the application. Rebuilding from dated events preserves decay features that the CSV alone cannot recover.

| Local identity | Username | Demo password | Scope |
|---|---|---|---|
| Drug A team | team | team-demo | All cases, assignments, models and monitoring |
| Dr. Avery | avery | avery-demo | Assigned test and intake cases |
| Dr. Rivera | rivera | rivera-demo | Assigned test and intake cases |

Use only exercise data and fictional scenarios. Assignments are simulated. Linked test cases alternate by ID parity. Unlinked cases start unassigned. Demo shortcuts cover the first two accounts. Demo access is intentionally convenient and unsuitable for exposure outside the laptop.

```sh
./run ps
./run logs --tail 40 api worker
python3 scripts/smoke.py
./run down
```

Stopping preserves the named volumes. A different workbook requires a **new database and model volume**. Use a separate Compose project, for example `PORT=8085 WORKBOOK_PATH=/absolute/path/to/export.xlsx ./run -p review-next up --build -d --wait`, and review any schema and date changes first. Avoid deleting volumes with review history. A fresh install can disable demo shortcuts with `DEMO_MODE=false` and explicit `TEAM_PASSWORD`, `AVERY_PASSWORD`, `RIVERA_PASSWORD` and `DB_PASSWORD`. Changing bootstrap variables does not rotate existing accounts.

## Walk through the decision

1. **Review queue** — search for **802**. The baseline five-day Drug A score is **3.63%**, below the **6.98%** review cutoff. See each model input value next to its signed contribution. Expand the risk weights to inspect all six condition values. Switch objectives to compare the two input recipes. The broader score is **21.60%**. Only the five-day score can flag the patient.
2. **Review** — record a reason, request information, route to a physician or close a case. Sign in as the assigned physician to verify visibility. The Outcome tab is team-only and opt-in. A reviewed case can be reopened. The audit history tracks who acted, when and under which version.
3. **Patients** — explore every historical split. Validation dates are nested in final training. Gap and development cases are reference-only. **Simulator** accepts earlier events, compares scenarios and can optionally persist a new synthetic case. A known order suppresses the alert.
4. **Review capacity** — the fixed threshold flags **98** of 458 screened patients, including **92** with no recorded Drug A in the window. Only **61** have clinician links. Under a separate 20% capacity policy, 92 slots reach **86** without records versus **84** for the setting rule and **74.3** expected at random. Of those 86, only **53** have links, versus **63** for the rule. Test routing and a simpler comparator in a silent pilot before asking clinicians to act.
5. **Model explorer** — choose either objective and any model version. Trace an individual score through coefficients, splits, every ensemble tree or neural units. The explorer reads the actual fitted estimator. The patient drawer explains the whole pipeline using exact grouped Shapley values.
6. **Training lab** — run all seven algorithms together or select a subset. Compare notebook finalists, common-input variants or alternative history recipes. In **Model registry**, select a row for validation curves, both classes’ metrics, latency, configuration, deployment and rollback. Activation updates historical scores and future intake. Saved intake cases retain their original versions.
7. **Monitoring** — inspect historical shift or new intake, acknowledge an incident and investigate. New intake starts empty. Performance monitoring uses confirmed labels after follow-up. The operational tabulation measures recent API activity on this process.

## REST example

Sign in and submit one snapshot. Replace the demo credentials in any private deployment. The browser uses the same API.

```sh
api=http://127.0.0.1:8080/api/v1
jar=$(mktemp)
curl -fsS -c "$jar" -H 'X-Review: 1' -H 'Content-Type: application/json' \
  -d '{"name":"team","password":"team-demo"}' "$api/login"
curl -fsS -b "$jar" -H 'X-Review: 1' -H 'Content-Type: application/json' \
  -d '{"age":71,"gender":"F","setting":"EMERGENCY ROOM - HOSPITAL",
       "specialty":"EMERGENCY MEDICINE","linked_clinician":true,
       "previous_drug_a":false,"order_known_at_diagnosis":false,
       "events":[{"code":"DIABETES","days":58},{"code":"COUGH","days":2}]}' \
  "$api/predict" | python3 -m json.tool
curl -fsS -b "$jar" -X POST -H 'X-Review: 1' "$api/logout"
rm -f "$jar"
```

`treatment_likelihood` is the estimated probability of **any** Drug A record. `models.alert.probability` applies to screened cases on diagnosis day through day five. Suppressed cases omit this second model. `flagged`, `threshold`, `reasons`, `route` and `versions` describe the review policy. Effects are probability differences. Multiply by 100 to read percentage points. Print the [OpenAPI contract](http://127.0.0.1:8080/api/openapi.json) or use [interactive API documentation](http://127.0.0.1:8080/api/docs) after signing in.

| Endpoint under `/api/v1` | Use |
|---|---|
| `GET /options` | Supported events, settings and specialties |
| `POST /predict/batch` | Array of 1–100 snapshots, scores without explanations |
| `POST /intake/{id}` | Team-only case creation with a unique numeric ID from 100000 to 2000000000 |
| `GET /patients/{id}` | Scoped evidence and review history |
| `POST /patients/{id}/review` | Record action, reason, revision and alert model version |
| `POST /patients/{id}/feedback` | Confirm a new case’s outcome once the entire window closes |
| `GET /models/{id}/explore?pid=802&tree=0` | Inspect a fitted model with zero-based tree index |

## Engineering handoff

A modular Python service keeps cleaning, training, inference and explanations consistent. FastAPI exposes a typed boundary. React and TypeScript provide interactive traces and a role-specific worklist. A separate worker shares the domain code and persists jobs in PostgreSQL so training can finish independently. Nginx serves the frontend and proxies the API on one origin.

| Location | Responsibility |
|---|---|
| `backend/care/features.py`, `encoding.py` | Raw source validation, snapshots, feature preparation and fold-specific transforms |
| `algorithms.py`, `learning.py`, `policy.py`, `explorer.py` | Recipes, evaluation, explanations, screening and fitted-model adapters |
| `registry.py`, `db.py`, `seed.py`, `backend/migrations` | Jobs, immutable model versions, persistence and bootstrap |
| `main.py`, `auth.py`, `reviews.py`, `management.py`, `insights.py` | API, authorization, decisions and monitoring |
| `web/src`, `web/tests`, `backend/tests` | UI, browser workflows, numerical checks and service contracts |

Read the [design decisions, operational runbook and team plan](docs/decisions.md) for Steps 4–7. The [CI workflow](.github/workflows/verify.yml) uses a generated fictional workbook. For a local parity run with Python 3.12 and Node 22, activate a disposable Python environment first.

```sh
python -m pip install -r backend/dev.txt
(cd backend && TEST_WORKBOOK="$PWD/../../LT_Interview_Exercise_Director.xlsx" OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 python -m pytest -q)
(cd web && npm ci && npm test && npm run build)
```

For browser tests, bring up a disposable project on port 8081 and install Playwright Chromium. Only use `WRITE_TESTS=1` on disposable storage. Those tests assign cases, train models, activate one and roll back.

```sh
PORT=8081 ./run -p review-check up --build -d --wait
(cd web && npx playwright install chromium && WRITE_TESTS=1 npm run e2e)
./run -p review-check down
```
