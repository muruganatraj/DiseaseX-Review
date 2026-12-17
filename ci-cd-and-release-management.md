# Signal CI/CD and release management

**Current status.** Signal runs locally with Docker Compose. The [verification workflow](treatment-review/.github/workflows/verify.yml) describes continuous integration (CI) for the application. It sits under `treatment-review/`, outside the repository's top-level workflow directory. GitHub Actions does not run it here. Image publishing, continuous delivery (CD) and deployment to a clinical site are proposed steps.

## Local checks

Start at the [DiseaseX-Review](README.md) repository root. Use Python 3.12, Node.js 22 with npm and a macOS or Linux shell. Stay in `treatment-review/` for the remaining commands. The notebook has its own [dependencies](requirements.txt).

```sh
cd treatment-review
python3.12 -m venv .local/venv
. .local/venv/bin/activate
python -m pip install -r backend/dev.txt
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
unset TEST_WORKBOOK
ruff check backend scripts
ruff format --check backend scripts
(cd backend && python -m pytest -q --cov=care --cov-fail-under=85)
(cd web && npm ci && npx prettier --check src tests && npm test && npm run build)
```

| Check | What a passing run establishes |
| --- | --- |
| [Python tests](treatment-review/backend/tests) | Fictional records exercise scoring, explanations, access controls and rollback. The command requires at least 85% coverage of the `care` package. |
| [Web checks](treatment-review/web/package.json) | Prettier verifies formatting, Vitest checks UI logic and the build runs TypeScript checks before Vite bundles the application. |
| [API smoke test](treatment-review/scripts/smoke.py) | The stack is ready. Authentication, prediction, explanation totals, input validation and suppression of an existing order work through the web proxy. |
| [Browser tests](treatment-review/web/tests/app.spec.ts) | Playwright exercises both roles, the model explorer and mobile layout. Optional write tests cover assignment, training, activation and rollback. |

### Run the full stack with fictional data

Start Docker and use a free port 8081. The block creates a separate Compose project and a generated workbook. Run it after the local checks above. **Use write tests only with disposable storage.** They change assignments and active models.

```sh
(
  set -e
  project="signal-check-$$"
  export PORT=8081 WORKBOOK_PATH="$PWD/.local/$project.xlsx"
  python backend/tests/fixture.py "$WORKBOOK_PATH"
  (cd web && npx playwright install chromium)
  trap 'sh ./run -p "$project" down --volumes' EXIT
  sh ./run -p "$project" up --build -d --wait
  python scripts/smoke.py http://127.0.0.1:8081
  (cd web && BASE_URL=http://127.0.0.1:8081 WRITE_TESTS=1 npm run e2e)
)
```

The cleanup command removes only that test project's volumes. For a normal demo, use `sh ./run down` to keep the review history. The generated workbook remains in the ignored `.local/` directory.

### Check agreement with the notebook

The default test run skips the original-workbook comparison. For changes to feature timing, model selection or thresholds, run this check privately with the supplied exercise workbook. Keep the workbook and row-level output out of build logs and published artifacts.

```sh
(
  export TEST_WORKBOOK="$PWD/../LT_Interview_Exercise_Director.xlsx"
  cd backend && python -m pytest -q tests/test_models.py::test_parity
)
```

The [parity test](treatment-review/backend/tests/test_models.py) compares both models' validation and replay scores, the alert cutoff, a sample prediction and the review counts. A mismatch needs investigation before changing the expected values. The 85% requirement above measures test coverage. The [model activation checks](code-data-and-model-versioning.md#train-activate-and-roll-back) separately assess the candidate using validation data.

## Proposed automation

To enable CI for this repository, place a workflow in the root `.github/workflows/` directory. Run application commands in `treatment-review/`, set the web steps to `treatment-review/web` and update the Python and npm cache paths relative to the repository root. Exercise the workflow on a test branch before making it a required pull request check. Keep the shared run on fictional data.

For delivery, build the API and web images once per reviewed commit. The training worker uses the API image. Scan and sign the images, record their digests and promote those same builds through each environment. Keep candidate training and model activation separate.

## Proposed release process

| Stage | Decision and evidence |
| --- | --- |
| Review | The change owner documents what changed, reports the checks above and names a rollback owner. A second reviewer examines changes to scoring, routing or access. |
| Staging | The platform engineer tests the migration and restore procedure. The application team replays both user roles, compares scores and confirms that one physician cannot see another's cases. |
| Silent pilot | After site approval, run both ranking methods without sending alerts. At the same review capacity, compare timely, actionable reviews, clinician linkage, staff time and subgroup differences. |
| Limited rollout | The clinical lead, product owner and engineering lead review the pilot evidence and agree on stop conditions. Enable a limited rollout only after approval and expand only if the checks hold. |

Tag the approved commit as `vMAJOR.MINOR.PATCH`. Reserve major changes for incompatible contracts or a new meaning of the alert, minor changes for compatible capabilities and patches for fixes. Record the commit, image digests, database revision, [model and data versions](code-data-and-model-versioning.md), approvals and recovery steps in the release notes.

### Stop and recover

Pause routing immediately for wrong-recipient access, incorrect scores or an unsafe review backlog. Preserve normal care while the team investigates.

- **Model problem.** In **Model registry**, select the previous compatible version for the affected objective, enter a reason and roll back. Confirm the active version and recheck a known example.
- **Application or schema problem.** Restore the last compatible build. If a migration prevents that, use a rehearsed recovery plan for the database and model files together.
- **Before resuming.** Confirm readiness, run the smoke test, verify access and routing, and record who approved the restart. See the [operating plan](treatment-review/docs/decisions.md) for failure handling.
