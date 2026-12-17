# Decisions and operating plan

**Decision.** Start with a silent comparison against the care-setting rule. At 20% capacity, the neural network finds two more patients without a recorded treatment. The rule reaches ten more *linked* patients without a record within its own shortlist. Before optimizing the classifier again, measure whether routing repairs that loss and whether reviewers find the cases actionable.

## 4a–4f · Architecture decisions

```mermaid
flowchart LR
  X[Read-only workbook] --> F[Validate and build snapshots]
  F --> P[(PostgreSQL)]
  B[Team or physician] --> N[Nginx and React]
  N --> A[FastAPI]
  A --> S[Shared features and scoring]
  S --> R[(Verified pipeline bundles)]
  A --> P
  P --> W[Training worker]
  W --> R
  W --> P
  P --> M[Monitoring and audit]
  M --> A
```

**One repository and one Python domain.** At this scale, separate services for feature preparation, inference and explanations would duplicate contracts and increase operational burden. Keep these as importable modules. Run fitting in a separate process from the same image so slow jobs can be retried independently. The UI can scale as static files. The API can scale to multiple instances sharing the same database and read-only artifacts after moving bootstrap to a single release job.

**Stack.** Python and scikit-learn preserve the notebook's fitted transforms and model behavior. FastAPI and Pydantic validate the JSON boundary. PostgreSQL gives transactional assignment, version changes and job claims without another queue service. React and TypeScript support patient-specific diagrams and keyboard-accessible controls. D3 lays out actual splits. Recharts displays fitted performance curves. A notebook UI would couple interactive state to model execution. The trade-off here is a separate frontend toolchain and two sets of types. Keep contract tests across the boundary and generate TypeScript types from the OpenAPI schema as the API grows.

**Scale limit.** For 4,020 records, cache one immutable dataset per process and return compact, role-filtered summaries with client-side filtering and pagination. Fetch details on demand. Cache up to 12 pipelines and precompute replay scores. For larger deployments, partition encounter and outcome tables, materialize versioned scores, index on owner, status, score and date, and switch to server-side cursor pagination. Keep expensive explanations lazy. Use signed object storage, bounded training compute and a durable event stream when throughput or isolation justifies them.

### Prediction contract

| Question | Any record | Review screen |
|---|---|---|
| Population | All first diagnoses | Estimated age over 12, age 65+ or a prior listed condition, no earlier Drug A or known order |
| Target | Any Drug A record in the export, including earlier records | Recorded Drug A on diagnosis day through day five |
| Initial pipeline | GB2, 100 depth-two boosting trees | NN2, 39 encoded inputs, eight ReLU units and one sigmoid output |
| Train / pooled validation / test | 2,718 / 1,350 / 706 | 1,775 / 842 / 458 |
| Mean validation / replay ROC-AUC | 0.7699 / 0.7177 | 0.7316 / 0.7080 |
| Interpretation | Descriptive treatment likelihood | Low scores prioritize review after screening |

- Use the first diagnosis, prefer a linked encounter and resolve ties deterministically. Age is estimated from birth year. Historical scoring assumes an encounter before same-day orders. True event ordering, onset and severity cannot be recovered. The API can capture a known order and reported onset. Onset is review context. The fitted target remains diagnosis-based.
- Use only earlier history. The alert model adds one score per risk condition with a 90-day half-life, plus distinct symptom days over the last year with a three-day half-life. Medication warnings inform review. They cannot establish a current contraindication. The broader model adds distinct five-day symptom types to the five shared inputs.
- Fit transforms within the training portion of each chronological round. Validation starts June 10, 14 and 18, each lasting four days. Hold a five-day gap before each round and before the June 27–30 test. Censor broad labels at each training boundary. Development dates were used before this replay. Reusing test dates for exploration requires fresh prospective confirmation.
- Rank by mean validation ROC-AUC. For classification, maximize sensitivity minus false positive rate on pooled validation scores, breaking ties toward the highest cutoff. For review, freeze the 20th percentile of validation treatment scores. A lower score raises review priority. At deployment this fixed threshold does not guarantee a daily workload. The separate capacity simulation takes the lowest scores at a fixed budget and breaks ties with seed 42.
- Explain the estimate with exact grouped Shapley values against 128 fixed training rows. For each subset, substitute the patient's values for that subset, average predictions and weight marginal changes over all group orders. Keep related risk inputs together. The reference plus contributions equals the patient's score. Correlated features and unrealistic combinations limit interpretation. Explanations describe model behavior, never the medical reason for a decision.

### Review and failure handling

A team member can resolve a missing route and assign a case. A physician sees only assigned work. A reason accompanies every disposition. Status, revision and audit event commit together. Stale revisions and changed active alert versions return 409. Intake IDs are unique. Intake scores retain their original versions. Historical replay scores follow the current deployment. Reassignment changes ownership without rewriting the historical clinician link.

Reject invalid event codes, nonpositive lags, unexpected keys and out-of-range ages at the boundary. Return 404 for cases outside a physician’s scope. Return a reference ID on unexpected failures. Requests are logged by path template and duration without request bodies. If a model cannot load, fail the request and preserve normal care. Never interpret a service failure as a low score or permission to act.

## 5 · Container operations

The API applies Alembic migrations and fits missing baseline versions after the database is healthy. The worker and web service start after API readiness. The worker commits one candidate at a time. It can reclaim a running comparison after 15 minutes of inactivity. A failed candidate leaves earlier successful versions available and does not alter deployment.

| Symptom | First response | Recovery evidence |
|---|---|---|
| Startup fails | Check `./run logs api db`, workbook path, mount permissions and fingerprint | `/api/health` is ready and the smoke test passes |
| Scoring fails or an artifact changes | Pause routing. Check request IDs, model digest and dependency versions | Restore a trusted matched bundle or roll back to a verified version. Recheck a known snapshot |
| Queue grows | Separate missing links from clinician backlog. Compare available capacity with the fixed threshold | Confirm routing and review age improve without increasing missed cases |
| Drift appears | Acknowledge in Monitoring. Check missingness, specialty coding, site mix, score distribution and delayed labels | Document the explanation, owner and follow-up. Compare challengers only after correcting data defects |

**Monitoring policy.** In-app alerts compare screened training cases to historical replay or new intake under the active alert model. Total variation is half the sum of absolute bin-share differences. It measures population change. A value of 0.10 or more after 100 cases triggers investigation. A ROC-AUC drop of at least 0.05 from validation also triggers review once 100 labels mature and both outcomes occur. Monitor calibration alongside ranking. These starting heuristics require site-level tuning and uncertainty checks. Specialty has many sparse categories. A changed mix alone does not prove performance loss. The demo uses cumulative intake and process-local service metrics. Production needs rolling cohorts, independent telemetry, alert ownership and escalation.

## 6 · Reproducibility and releases

| Asset | Local control | Release practice |
|---|---|---|
| Code | Git commits, dependency manifests, frontend lockfile, Alembic revisions | Short-lived branches, protected main, reviewed merges, signed release tag and pinned image digests |
| Data | SHA-256 of read-only workbook, schema checks and feature contract version | Immutable access-controlled snapshots with source, availability timestamp, quality report, retention and lineage |
| Model | Version ID, seed, fields, transforms, parameters, metrics, reference sample, cutoff and artifact hash | Signed registry entries linking code, environment, data, threshold and approval. Archive past versions |
| Deployment | Active and previous version per objective with reason and actor | Independent reviewer, shadow traffic, canary by site, then expansion or rollback |

Branch from current main for a single change. Rebase your own branch before review. Resolve conflicting feature logic with its owner and rerun parity tests. Regenerate lockfiles from resolved manifests and create a merge migration for divergent schema heads. Never merge generated model binaries or datasets. Require status checks and owner approval, squash merge and tag the immutable build. Prefer reverting a bad change over rewriting shared history.

The registry checks dataset compatibility, validation ROC-AUC ≥ 0.65, balanced accuracy ≥ 55% and a valid alert cutoff. These are demo minimums. Review evidence and enter a reason to activate. The previous version becomes the rollback target. For a code or schema incident, revert the image and use an expand/contract migration or tested restore. Back up database and artifact storage together and rehearse restoration.

## 7 · Leading the team

- **Accountability.** The director owns outcomes and release decisions with a clinical safety lead and product owner. A clinical operations partner defines actionability and routing. Data and ML engineers own the availability contract, leakage tests, calibration and drift. API and frontend engineers own the workflow, accessibility and audit trail. Platform, quality and privacy partners own reliability, threat review and incident response. Name a primary and backup for every component.
- **Review standards.** Keep changes small. Require a test, design note for material decisions, operational impact and rollback. Assign a second reviewer across disciplines for data, authorization, threshold or clinical workflow changes. Block changes that leak future information, expose another clinician’s cases or silently alter active policies.
- **CI and delivery.** Each pull request runs Python lint and formatting, fictional-data tests with an 85% coverage floor, frontend formatting, unit tests, TypeScript build, Compose startup, API smoke checks and browser workflows. Run original-data parity privately. Before production add dependency, secret and image scans, load tests, accessibility review and restore drills. Promote the same signed image through staging, silent evaluation and limited release. Stop on cross-scope access, wrong routing, score mismatch or unacceptable alert burden.
- **Onboarding.** On day one, run the stack and explain patient 802 end to end. Pair on a failing boundary test in week one. By week two, ship a small improvement with a clinical reviewer, teach back its failure modes and practice rollback. Rotate design reviews and incident shadowing. Use blameless incident reviews to turn failures into tests and runbook changes.
- **Measure value.** In a silent pilot compare the model and simple rule at identical review capacity. Track reliable linkage, timely reviews, clinician-confirmed actionable gaps, time to resolution, dismissals and burden by site and subgroup. Only a governed prospective experiment can estimate changes in care. Keep clinical suitability and prescribing decisions with credentialed professionals.

**Deployment boundary.** This exercise uses fictional assignments and local sessions. A real program needs approved identity and access controls, tenant and care-team boundaries, restricted de-identified business views, encryption, auditable retention, external immutable logs, independent approvals and a validated clinical integration. Current intake is a local JSON demonstration. No patient contact or EMR write occurs.
