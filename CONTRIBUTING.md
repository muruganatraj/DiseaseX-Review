# Contributing to Signal

Signal is the local Disease X treatment review application. The [notebook](DiseaseX_Treatment_Prediction.ipynb) evaluates two prediction tasks. The [application](treatment-review/README.md) uses only the five-day task to flag cases for clinical review. A missing Drug A record alone cannot establish a need for treatment.

| For help with | Read |
| --- | --- |
| Responsibilities, reviews, monitoring and onboarding | [Team and engineering standards](team-and-engineering-standards.md) |
| Reproducing a result or resolving a conflict | [Code, data and model versioning](code-data-and-model-versioning.md) |
| Tests, delivery, approvals and rollback | [CI/CD and release management](ci-cd-and-release-management.md) |

## Start locally

Use Docker with Compose v2 or later. These commands assume a macOS or Linux shell.

```sh
git clone https://github.com/muruganatraj/DiseaseX-Review.git
cd DiseaseX-Review
sh treatment-review/run
```

Open [Signal](http://127.0.0.1:8080) and follow the [demo walkthrough](README.md). Use the cloned `DiseaseX-Review` directory wherever the README refers to the submission folder. The app reads the supplied workbook from that directory. Keep the demo on your machine and use only the exercise data or fictional examples. To stop the services and retain saved reviews and models, run `sh treatment-review/run down` from the repository root.

## Make a change

Start with a clean working tree. Use a short branch name that describes one change.

```sh
git switch main
git pull --ff-only origin main
git switch -c fix/known-order-screen
```

Before editing, identify the behavior to protect. For example, a known current Drug A order should suppress a review flag even if the estimated treatment probability is low. Add a test that would fail if that behavior changed.

| If you change | Check or update in the same pull request |
| --- | --- |
| Screening or feature timing | [Feature preparation](treatment-review/backend/care/features.py), [scoring policy](treatment-review/backend/care/policy.py), boundary tests and the corresponding notebook assumptions |
| Model inputs, training or thresholds | [Training code](treatment-review/backend/care/learning.py), [model tests](treatment-review/backend/tests/test_models.py) and a comparison at the same review capacity |
| API, assignment or access | [API tests](treatment-review/backend/tests/test_api.py), [TypeScript types](treatment-review/web/src/types.ts) and both team and physician workflows |
| Database schema | [Alembic migrations](treatment-review/backend/migrations/versions), upgrade test and recovery plan |
| An architectural decision | [Decisions and operating plan](treatment-review/docs/decisions.md) and the affected run instructions |

## Submit for review

1. Run the relevant [local checks](ci-cd-and-release-management.md#local-checks) and record the results. The workflow file lives under the application directory. This repository does not run it automatically.
2. Review `git status --short` and `git diff`. Stage specific files, then inspect `git diff --cached`. Keep credentials, additional patient records, local databases, model bundles and generated test output out of commits.
3. Commit one change and push your branch. For the example above, use `git push -u origin fix/known-order-screen` after committing.
4. Open a pull request against `main`. State the problem, expected behavior, tests run, effect on reviewers and how to undo the change. Use fictional examples in screenshots and logs.
5. Request review from the relevant [owners](team-and-engineering-standards.md). Highlight any change to who gets flagged, who can see a case or how many cases need review. Resolve conflicts and repeat affected checks before merging.
