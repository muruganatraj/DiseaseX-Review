# Disease X · Who might need a treatment review?

**Recommendation.** Compare a low-score alert with the simpler care-setting rule in a silent pilot. At 92 reviews, the model reached 86 patients without a five-day Drug A record and the rule reached 84. Only 56 of those 92 model-selected patients had a linked clinician. Confirm routing and clinical suitability before testing an intervention.

| Start here | Contents |
|---|---|
| [Executed notebook](DiseaseX_Treatment_Prediction.ipynb) | Steps 1–3c covering cleaning, feature engineering, classification and evaluation |
| [Patient table](model_table.csv) | 4,020 patients, 31 columns, one row per patient |
| [Application and API](treatment-review/README.md) | Steps 4–5 with source, setup, API examples and automated tests |
| [Architecture](#architecture) | Local application, portable deployment plan and AWS example |
| [Architecture and team plan](treatment-review/docs/decisions.md) | Design decisions, deployment runbook and release process for Steps 6–7 |
| [Run Signal locally](#run-signal-locally) | Docker setup, demo accounts and walkthrough |

## Architecture

### Signal on Docker Compose

Signal builds patient histories from the workbook and stores them in PostgreSQL. The review team uses the React interface to request scores through FastAPI. A separate worker trains models in the background.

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

### Portable deployment plan

**The diagram assumes AWS.** Signal runs locally with Docker Compose and needs no cloud account. For a pilot, we would use the organization's existing cloud provider to manage infrastructure. To limit vendor lock-in, we would keep feature preparation, scoring and review rules in versioned Python code and configure cloud integrations separately.

| Capability | What stays portable | Example on AWS |
|---|---|---|
| Scoring and training | Run the existing FastAPI service and training worker as containers. Keep the `POST /api/v1/predict` contract stable. | Amazon ECS on AWS Fargate |
| Experiments and model versions | Use [MLflow](https://mlflow.org/docs/latest/ml/model-registry/) to track experiments and register models. Record the data version, validation metrics and alert cutoff with each release. | [Managed MLflow on SageMaker AI](https://docs.aws.amazon.com/sagemaker/latest/dg/mlflow.html) |
| Data and artifacts | Keep case history in PostgreSQL and verified model bundles in [object storage](https://mlflow.org/docs/latest/self-hosting/architecture/artifact-store/). Configure storage locations outside the model code. | Amazon RDS for PostgreSQL and Amazon S3 |
| Training pipelines | Start with the worker. Add [Kubeflow Pipelines](https://www.kubeflow.org/docs/components/pipelines/overview/) when preparation, training and validation need independent retries or parallel runs. | Run Kubeflow Pipelines on Amazon EKS, a managed Kubernetes service |

**Portability test.** Run the approved container image with the same model bundle and cutoff outside the original cloud. Replay fictional cases, compare scores within a defined tolerance, verify identical review flags and [test rollback](ci-cd-and-release-management.md#stop-and-recover). A full move would also require transferring data and registry history, updating storage paths and reconfiguring identity, networking and monitoring.

#### Proposed AWS deployment

The sketch shows an AWS-specific alternative. SageMaker Pipelines runs training, and separate endpoints serve staging and production. The team would use SageMaker Model Registry for release approvals here. In the portable plan above, MLflow would be the single registry for approved versions.

![Hand-drawn AWS architecture showing model training and approval in development, separate staging and production endpoints, and monitoring of captured predictions](treatment-review/docs/images/aws-ml-deployment-flow.jpg)

[Open the full-size AWS diagram](treatment-review/docs/images/aws-ml-deployment-flow.jpg?raw=true)

## Run Signal locally

### 1. Start Docker

Open a terminal in `Disease_X_Submission`, the folder containing this README. Keep `LT_Interview_Exercise_Director.xlsx` here alongside the `treatment-review` folder. Docker mounts the workbook read-only.

Use [Docker with Compose v2 or later](https://docs.docker.com/compose/install/). The containers include Python, Node.js and PostgreSQL. You can open the executed notebook without starting Docker.

- **Docker Desktop** users can open the application and wait for the engine to start.
- **macOS with [Colima](https://github.com/abiosoft/colima)** users who have the `treatment` profile can run `colima start treatment` after a restart. If the profile is already running, skip this step.
- **Linux** users can use a running Docker Engine with the Compose plugin.

### 2. Build and start the four services

Run these commands from `Disease_X_Submission` on macOS, Linux or Windows PowerShell.

```sh
docker version
docker compose version
docker compose -f treatment-review/compose.yaml up --build -d --wait
```

Check that `docker version` lists both a client and a server. On macOS or Linux, `sh treatment-review/run` is a shortcut for the last command.

The first build needs internet access and can take several minutes. Compose may report `pull access denied` for `treatment-review-api:local` before building that image from the included source. If the build continues, let it finish. Signal prepares 4,020 patient histories and fits 14 models. Subsequent starts reuse saved models and reviews.

### 3. Open the dashboard

Open [Signal](http://127.0.0.1:8080) when the startup command finishes. The [health check](http://127.0.0.1:8080/api/health) should report `ready`.

| Demo account | Username | Password | Access |
|---|---|---|---|
| Drug A team | `team` | `team-demo` | All cases, assignments, training and monitoring |
| Dr. Avery | `avery` | `avery-demo` | Assigned cases |
| Dr. Rivera | `rivera` | `rivera-demo` | Assigned cases |

1. Choose **Drug A team** on the sign-in screen.
2. Search **Review queue** for patient **802**. Compare the 3.63% score with the 6.98% review cutoff. Expand the six risk weights and switch to the broader treatment estimate.
3. Open **Review** to document a reason or assign the case. Sign in as the assigned physician to see the case in their queue.
4. Use **Review capacity** to compare the 98 fixed-cutoff flags with the 92-slot budget. **Model explorer** traces all seven algorithm families. **Monitoring** separates historical shifts from new intake.

Assignments are simulated. No external messages are sent. Keep this demo local and use only the supplied exercise records or fictional cases.

### 4. Stop or restart

Run `docker compose -f treatment-review/compose.yaml down` to stop the services and keep saved reviews and model versions. Avoid `--volumes`, which deletes this data. To restart, start Docker and repeat step 2. If you use the dedicated Colima profile, you can also run `colima stop treatment` after stopping the services.

**If the page does not load**, check the containers and the latest startup messages.

```sh
docker compose -f treatment-review/compose.yaml ps -a
docker compose -f treatment-review/compose.yaml logs --tail 50 api db web worker
```

If port 8080 is busy, run `PORT=8085 sh treatment-review/run` on macOS or Linux and open [Signal on port 8085](http://127.0.0.1:8085). For a workbook mount error, check the file name, location and Docker file-sharing permissions.

**Reproducibility.** Application revision `5d05adc`. The unmodified `LT_Interview_Exercise_Director.xlsx` is required for training and notebook execution. Its dated events supply information beyond the exported patient table.

## Review the evidence

| Question | Notebook reference |
|---|---|
| How do we preserve treatment records through cleaning? | Sections 1.5–1.9 |
| Which diagnosis and treatment count? | Sections 2.2–2.4 |
| How are features and time splits constructed? | Sections 2.5–2.7 and Figure 8 |
| What does each CSV field contain? | Tables 16, 17 and 22 |
| How are both classes evaluated? | Section 3a.1 and Tables 24–25 |
| What won the comparisons? | Section 3a.8 and Table 30 |
| What is the decision rule? | Sections 3b.2–3b.5 |
| Why was a patient flagged? | Section 3c.3 and Figure 20 |
| Who gets a review slot? | Section 3c.5 and Table 40 |
| How much does the model add over a simple rule? | Sections 3c.6–3c.7 |

## Reproduce the results

Use Python 3.12. The original source workbook is included beside the notebook. Run from the submission folder on macOS or Linux.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m nbconvert --to notebook --execute --inplace --ExecutePreprocessor.timeout=180 DiseaseX_Treatment_Prediction.ipynb
```

Alternatively, select the environment in Jupyter or VS Code and run all cells in order. The run refreshes the notebook and replaces `model_table.csv` after a verified readback. It requires no saved model, external analysis scripts or online service. The workbook stays unchanged. Code cells for longer calculations and charts can be expanded in Jupyter.

The notebook reruns the controlled comparisons and family finalists from a broader development search. It fixes seed 42 for selection and tests other seeds separately. CPU timings vary. The June 27–30 test dates were evaluated in earlier work. Results are a retrospective replay and require confirmation on fresh dates.

## Predictions and decisions

Mean validation ROC-AUC ranks the models. Each method gets its own validation cutoff that maximizes balanced accuracy, giving equal weight to recall for both classes. Tables 24–25 pair precision with recall for each class and report macro F1. A dash indicates undefined precision when a class gets no predictions. The separate review rule prioritizes low scores within the screened group.

- **Any Drug A record.** `TARGET` is 1 for 631 patients with any recorded Drug A, including 65 with an earlier record. Gradient boosting uses age, gender, prior condition count, setting, specialty and distinct symptom count over the preceding five days. At the validation cutoff of 17.68%, higher scores predict treatment.
- **Alert.** The separate model screens for estimated age over 12, either age 65 or older or a prior risk condition, and no earlier Drug A. We model recorded treatment on days 0–5 from first diagnosis. True symptom onset and disease severity are unavailable. At or below the fixed validation cutoff of approximately 6.98%, the model flags a patient for review. A separate batch simulation reviews the lowest 20%. The two rules can select different numbers of patients.
- **Feature availability.** Use the selected diagnosis encounter and strictly earlier history. Missing clinician information remains unknown. The alert neural network uses the five shared fields, a three-day symptom score and six 90-day condition scores reconstructed in memory from dated records. The CSV has condition flags but cannot recreate the time weights by itself. Patient IDs, raw dates, labels and Drug A records never enter either classifier.

## Explain one patient

After running the notebook, use a new cell.

```python
result = review_patient(802)
display_review(result)
print(json.dumps(result, indent=2, allow_nan=False))
```

Replace 802 with any patient ID in the workbook. An in-sample explanation illustrates the interface only. For a new patient, the same scoring function accepts a clean snapshot without a target or patient ID.

```python
snapshot = snapshot_for(802)
result = explain_alert(alert_policy, **snapshot)
snapshot["order_known_at_diagnosis"] = True
assert not explain_alert(alert_policy, **snapshot)["flagged"]
```

The adapter takes estimated age, recorded gender, diagnosis setting, specialty, prior condition lags by code, symptom lags and booleans for prior Drug A, clinician linkage and an order already known at diagnosis. Use positive day lags from cleaned earlier events. The workbook replay assumes scoring before same-day orders. In a live workflow, supply the actual order status.
