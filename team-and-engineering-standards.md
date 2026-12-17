# Signal team and engineering standards

**Pilot objective.** Find out whether Signal helps a clinician identify more cases worth reviewing while there is still time to act. Start at one site with a silent comparison. The software ranks cases in the background, and reviewers assess them without sending alerts or changing care.

This is a proposed operating plan for the [local application](treatment-review/README.md). The demo uses simulated assignments and sends no messages or orders.

## Why routing comes first

In the [historical replay](DiseaseX_Treatment_Prediction.ipynb), both methods selected 92 of 458 screened patients. The results depend on which question the team asks.

| Among the 92 selected patients | Signal model | Care-setting rule |
| --- | ---: | ---: |
| How many had no Drug A record through day five? | 86 | 84 |
| How many of those also had a clinician linked? | 53 | 63 |

The model found two more cases without a record. The simple rule found ten more with a clinician link among those cases. A link still needs verification, and a missing record can reflect appropriate care or treatment elsewhere. Clinical operations should test routing before engineering invests in a more complex model.

## Ownership for the pilot

Keep one cross-functional team responsible for the full workflow. Give every component a primary owner and a backup. The director owns delivery and makes the decision to proceed or pause with the clinical lead and product owner. Clinicians retain responsibility for eligibility and prescribing.

| Owner | Decision or deliverable | Evidence to review |
| --- | --- | --- |
| Clinical lead and operations partner | Define what makes a review timely and useful, verify the intended recipient and assess ambiguous cases | Review rubric, routing failures and a sample of cases outside both lists |
| Product owner | Set the review budget with site staff and prioritize changes | Staff minutes, unresolved cases, feedback and differences across groups |
| Data engineer and data scientist | Define what was available at diagnosis, verify labels, compare models and investigate drift | [Feature definitions](treatment-review/backend/care/features.py), [training logic](treatment-review/backend/care/learning.py) and notebook comparisons |
| Backend engineer | Own the API, physician access, audit trail and database migrations | [Review logic](treatment-review/backend/care/reviews.py) and [API tests](treatment-review/backend/tests/test_api.py) |
| Frontend engineer | Own the queue, explanation, assignment and accessible user experience | [Web application](treatment-review/web/src) and [browser walkthroughs](treatment-review/web/tests/app.spec.ts) |
| Platform, quality and privacy partners | Own environment isolation, release evidence, access review and recovery exercises | [Compose configuration](treatment-review/compose.yaml), failure tests and restore evidence |

If multiple sites create competing workloads, separate model and data work from application and integration work. Keep a shared prediction contract and one owner for the end-to-end outcome.

## How the team works

- **Every two weeks**, agree on one measurable goal with product and clinical operations. Demonstrate a working case at the end of the cycle and assign an owner to one improvement.
- **Daily**, surface blockers involving data availability, access or patient routing. Escalate unsafe behavior immediately.
- **Weekly**, review workload, unresolved assignments and examples that clinicians disagree on. Record decisions and owners in the [operating plan](treatment-review/docs/decisions.md).
- **For each model change**, compare the candidate, active model and care-setting rule using the same later dates and review budget. Explain how the change affects the people selected and the staff time required.

## Review standards

Keep pull requests small enough for one decision. Ask a component owner to review routine changes. Add an independent reviewer from another discipline for changes to data, models, access, thresholds or the clinical workflow. Ask clinical operations and product to approve changes to screening, routing or review capacity. These are proposed team practices. The [contributing guide](CONTRIBUTING.md) explains how to prepare the change.

| Review question | Acceptance evidence |
| --- | --- |
| Could the model see the future? | Features use the selected diagnosis encounter and earlier history. Future events, identifiers and treatment labels stay out of predictors. A test covers the boundary. |
| Does the alert match its purpose? | A known Drug A order suppresses review. The five-day model uses diagnosis as a proxy because symptom onset is unavailable in the workbook. The explanation describes the score and leaves the clinical decision to the reviewer. |
| Can the right person act? | Verify assigned and unassigned cases, physician visibility, stale updates and the reason recorded with each action. Check keyboard navigation, focus and mobile layout. |
| Can the team detect and undo a failure? | Include relevant [test results and recovery steps](ci-cd-and-release-management.md), a named owner, monitoring signals and a way to restore the prior version. |

A change is ready when the author can demonstrate the expected behavior, show a test that catches the failure, explain the impact on reviewers and identify the recovery path. Keep secrets, patient details and request bodies out of logs, screenshots and pull requests.

## Monitoring and retraining

The [monitoring code](treatment-review/backend/care/insights.py) separates historical replay from new intake. For intake, it evaluates screened cases saved under the active alert version. Acknowledging a warning records who is investigating.

| Signal in the demo | First response |
| --- | --- |
| With at least 100 cases, total variation reaches 0.10 for a monitored distribution. This measures how much the mix has shifted relative to training. | The data owner checks missing fields, specialty codes and site mix. Correct feed problems before evaluating a new model. |
| With at least 100 known outcomes and both classes present, ROC-AUC falls more than 0.05 below validation. This signals weaker ranking. | The model owner checks follow-up completeness, observed versus predicted rates and subgroup results on later dates. |
| Scores disagree, cases go to the wrong person or a physician can see another physician's queue. | Pause affected routing, preserve the audit trail and investigate with clinical operations. Verify the fix and recovery steps before resuming. |

For example, the historical specialty mix shifted by 0.1088, above the 0.10 investigation threshold. The team should check how sites recorded specialties before drawing conclusions about model quality.

The first two warnings come from the application. The third is a proposed operational stop condition. For a site pilot, add independent service monitoring, a named responder and a backup. Track availability, latency, failed requests, queue age and unresolved routes.

**Retrain when the evidence supports a change.** Review performance regularly. If a real shift persists after correcting data issues, freeze a new snapshot, train a candidate and validate it on later cases. Compare it at equal workload with both alternatives. Keep the current version if the candidate offers no useful improvement. A recorded review action tells the team what happened in the workflow. Confirm the treatment outcome separately after follow-up.

## Onboarding and development

On day one, pair a new contributor with an owner to trace a case from the input snapshot through the score, review decision and audit event. In week one, write a failing boundary test and review the fix together. In week two, demonstrate the change and practice rollback on disposable data. Rotate review and incident-shadowing duties, use regular one-to-ones for coaching and turn incident findings into tests and runbook updates.

## First 90 days

| Period | Decision |
| --- | --- |
| Days 1–30 | Agree with clinical operations on the time window, review budget and minimum worthwhile improvement. Confirm site approvals, data access and stop conditions. |
| Days 31–60 | Validate data timing, routing, role boundaries and recovery in an isolated environment. Begin silent evaluation only when those checks pass. |
| Days 61–90 | Have clinicians assess cases without knowing which method selected them. Compare timely, useful reviews per 100 slots, staff time and subgroup differences. Audit a sample outside both lists. |

If the simple rule performs as well, prefer it. If neither approach helps, keep alerts off. Consider a limited live evaluation only after the team has enough evidence and separate approval.
