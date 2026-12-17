import { useState } from 'react'
import { Check, Flag, Plus, Save, Trash2, XCircle, History, ArrowRight } from 'lucide-react'
import {
  api,
  Button,
  Drawer,
  Load,
  Note,
  Panel,
  Select,
  Tag,
  Title,
  Tabs,
  TaskSwitch,
  day,
  num,
  pct,
  pending,
  pretty,
  time,
  useData,
  worklist,
  route,
} from './shared'
import type { Detail, Nav, Open, Prediction, Refresh, Snapshot, Task, User } from './types'
import { inputValue, weight } from './inputValues'
import type { Explanation as ScoreExplanation } from './types'

function InputLabel({ name, ex }: { name: string; ex: ScoreExplanation }) {
  const fields = ex.groups[name]
  const values = fields.filter((field) => !field.startsWith('Risk '))
  const risks = fields.filter((field) => field.startsWith('Risk '))
  return (
    <div className="inputLabel">
      <strong>{name}</strong>
      {values.map((field) => (
        <small key={field}>{inputValue(field, ex.values[field])}</small>
      ))}
      {values.includes('SYM_DECAY_3D') && <small>3-day half-life</small>}
      {risks.length > 0 && (
        <details className="riskValues">
          <summary>{risks.length} risk weights</summary>
          <small>{risks[0].split(' ')[1]}-day half-life</small>
          {risks.map((field) => (
            <div key={field}>
              <span>{pretty(field.split(' | ')[1])}</span>
              <b>{weight(Number(ex.values[field]))}</b>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

function Explanation({ p }: { p: Prediction }) {
  const [task, choose] = useState<Task>(p.screened ? 'alert' : 'any')
  const current = p.models[task] || p.models.any,
    ex = current.explanation
  const effects = Object.entries(ex.effects).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
  const max = Math.max(0.001, ...effects.map(([, v]) => Math.abs(v)))
  return (
    <Panel title="What influenced the score?" desc="Grouped Shapley values in percentage points (pp).">
      {p.screened && <TaskSwitch task={task} change={choose} />}
      <div className="explabel">
        <b>Reference {pct(ex.base, 2)}</b>
        <ArrowRight size={16} />
        <b>Patient {pct(current.probability, 2)}</b>
        <Tag>
          {current.algorithm} · v{current.version}
        </Tag>
      </div>
      <div className="effect">
        <small>Model input</small>
        <div className="flexline">
          <small>Lower</small>
          <small>Higher</small>
        </div>
        <small>Change</small>
      </div>
      {effects.map(([key, v]) => (
        <div key={key} className="effect effectRow">
          <InputLabel name={key} ex={ex} />
          <div className="effectbar">
            <i
              style={{
                width: (Math.abs(v) / max) * 49 + '%',
                ...(v < 0 ? { right: '50%', background: '#5072bf' } : { left: '50%' }),
              }}
            />
          </div>
          <b>
            {v > 0 ? '+' : ''}
            {num(v * 100, 2)} pp
          </b>
        </div>
      ))}
      <p className="caption">
        The values under each label are this patient’s inputs. Each bar shows how much that group moved
        the prediction from the average for 128 training examples. A group’s change applies to all its
        inputs together.
        {Object.keys(ex.values).some((k) => k.startsWith('Risk ') || k === 'SYM_DECAY_3D') &&
          ' A half-life is the time it takes an earlier event’s weight to halve.'}{' '}
        These associations cannot establish a cause.
      </p>
      <details>
        <summary>Exact model inputs</summary>
        {Object.entries(ex.values).map(([k, v]) => (
          <div key={k} className="kv">
            <span>{pretty(k)}</span>
            <b>{String(v)}</b>
          </div>
        ))}
      </details>
    </Panel>
  )
}
function Result({ s, p, reference = false }: { s: Snapshot; p: Prediction; reference?: boolean }) {
  const a = p.models.alert,
    b = p.models.any
  return (
    <>
      <section className="decision">
        <div className="flexline">
          <Tag tone={p.flagged ? 'orange' : 'green'}>
            {p.flagged ? <Flag size={14} /> : <Check size={14} />}
            {!a
              ? 'Screened out'
              : p.flagged
                ? reference
                  ? 'Below cutoff · reference'
                  : 'Flagged for review'
                : 'Above review cutoff'}
          </Tag>
          <span>{a ? a.algorithm + ' · v' + a.version : 'Screening rule'}</span>
        </div>
        <div className="resultgrid">
          <div>
            <h1>{pct(a?.probability, 2)}</h1>Drug A within five days
          </div>
          <div>
            <h1>{pct(p.threshold, 2)}</h1>Flag at or below
          </div>
          <div>
            <h1>{pct(b.probability, 2)}</h1>Any Drug A record
          </div>
        </div>
        <p>
          {p.screened
            ? p.flagged
              ? 'A low predicted chance of recorded treatment prompted review.'
              : 'This five-day score is above the review threshold.'
            : 'Screen stopped — ' + p.reasons.join(' · ')}{' '}
          The broader {b.algorithm} score does not trigger alerts.
        </p>
      </section>
      <Panel
        title="Screening evidence"
        desc="At the first Disease X diagnosis, before any same-day order."
        aside={<Tag tone={p.screened ? 'green' : 'orange'}>{p.screened ? 'Passed' : 'Excluded'}</Tag>}
      >
        {[
          [s.age > 12, 'Estimated age over 12', s.age + ' years'],
          [
            s.age >= 65 || p.risk.length > 0,
            'Age 65+ or prior risk condition',
            p.risk.length + ' conditions',
          ],
          [
            !s.previous_drug_a && !s.order_known_at_diagnosis,
            'No prior Drug A or known order',
            s.previous_drug_a
              ? 'Prior record'
              : s.order_known_at_diagnosis
                ? 'Order known'
                : 'None known',
          ],
        ].map(([ok, label, value]) => (
          <div className="kv" key={String(label)}>
            <span>
              {ok ? <Check size={16} color="#128b7b" /> : <XCircle size={16} color="#b06326" />}
              {label}
            </span>
            <b>{value}</b>
          </div>
        ))}
        <div className="chips">
          {p.risk.map((v) => (
            <Tag key={v}>{pretty(v)}</Tag>
          ))}
        </div>
        <Note warm={p.warning !== 'None' || (s.onset_days != null && s.onset_days > 5)}>
          Medication warning in prior year · <b>{p.warning === 'None' ? 'None recorded' : p.warning}</b>.{' '}
          {s.onset_days == null
            ? 'Symptom onset is unknown.'
            : s.onset_days > 5
              ? 'Reported onset was over five days ago.'
              : 'Reported onset ' + s.onset_days + ' days ago.'}{' '}
          The model uses diagnosis day through day five. Confirm onset, severity, interactions and
          suitability separately.
        </Note>
      </Panel>
      <Explanation key={String(p.screened)} p={p} />
    </>
  )
}
function Action({
  d,
  admin,
  reload,
  refresh,
}: {
  d: Detail
  admin: boolean
  reload: () => void
  refresh: Refresh
}) {
  const r = d.row,
    { data: users } = useData<User[]>(admin ? 'users' : '')
  const [action, choose] = useState(!pending(r) ? 'Reopen' : admin && !r.owner ? 'Assign' : 'In review'),
    [note, edit] = useState(''),
    [owner, assign] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  async function save() {
    wait(true)
    fail('')
    try {
      await api('patients/' + r.id + '/review', {
        revision: r.revision,
        version: r.version,
        action,
        note,
        owner: action === 'Assign' ? owner : null,
      })
      refresh('Review saved for #' + r.id)
      reload()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Panel
      title="Record a review"
      desc={'Current owner · ' + route(r)}
      aside={<Tag tone="blue">{r.status}</Tag>}
    >
      <div className="stack compact">
        <Select
          label="Action"
          value={action}
          change={choose}
          items={[
            ...(pending(r)
              ? [
                  'In review',
                  'Need information',
                  'Order confirmed',
                  'Not appropriate',
                  'Patient declined',
                  'Referred',
                  'Dismissed',
                ]
              : ['Reopen']),
            ...(admin ? ['Assign'] : []),
          ]}
        />
        {action === 'Assign' && (
          <Select
            label="Route to physician"
            items={[
              ['', 'Select reviewer'],
              ...(users || [])
                .filter((u) => u.role === 'physician' && u.enabled)
                .map((u) => [u.name, u.label] as [string, string]),
            ]}
            value={owner}
            change={assign}
          />
        )}
        <label>
          Reason or follow-up
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            placeholder="Record the reason without identifying details"
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        {error && (
          <div role="alert">
            {error} <button onClick={reload}>Reload case</button>
          </div>
        )}
        <Button
          onClick={save}
          disabled={busy || note.trim().length < 3 || (action === 'Assign' && !owner)}
        >
          <Save />
          Save review
        </Button>
        <small>
          Assignments are simulated. Saving records a disposition locally and sends no external
          notification.
        </small>
      </div>
    </Panel>
  )
}
export function Patient({
  pid,
  close,
  admin,
  go,
  refresh,
}: {
  pid: number
  close: () => void
  admin: boolean
  go: Nav
  refresh: Refresh
}) {
  const [tab, set] = useState('Evidence'),
    [rev, bump] = useState(0),
    [reveal, toggle] = useState(false),
    [error, fail] = useState('')
  const { data: d, error: problem } = useData<Detail>(
    'patients/' + pid + (reveal ? '?outcomes=true' : ''),
    rev,
  )
  const reload = () => bump((v) => v + 1)
  const r = d?.row,
    s = d?.snapshot
  async function feedback(recorded: boolean) {
    try {
      await api('patients/' + pid + '/feedback', { recorded })
      reload()
      refresh('Outcome recorded')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <Drawer title={'Patient #' + pid} close={close}>
      {!r || !s || !d ? (
        <Load error={problem} />
      ) : (
        <>
          <div>
            <div className="chips">
              <Tag tone="blue">
                {pretty(r.split)} · {r.date}
              </Tag>
              <Tag>
                {r.age} yr · {r.gender}
              </Tag>
              <Tag>{r.linked ? 'Clinician linked' : 'Clinician link missing'}</Tag>
            </div>
            <h2>{pretty(r.setting)}</h2>
            <p>
              {pretty(r.specialty)} · {pretty(r.insurance)} · {route(r)}
            </p>
          </div>
          <Tabs
            items={[
              'Evidence',
              ...(worklist(r) ? ['Review'] : []),
              'Timeline',
              ...(admin ? ['Outcome'] : []),
            ]}
            value={tab}
            change={set}
          />
          {tab === 'Evidence' && (
            <>
              {worklist(r) && (
                <Button kind="line" onClick={() => set('Review')}>
                  Review or route case <ArrowRight />
                </Button>
              )}
              <Result p={d.prediction} s={s} reference={!worklist(r)} />
              {admin && (
                <Button
                  kind="line"
                  onClick={() => {
                    sessionStorage.setItem('explorePatient', String(pid))
                    go('Model explorer', d.prediction.versions[r.probability == null ? 'any' : 'alert'])
                  }}
                >
                  Trace prediction in Model explorer
                  <ArrowRight />
                </Button>
              )}
            </>
          )}
          {tab === 'Review' && (
            <>
              <Action key={r.revision + '-' + rev} {...{ admin, d, reload, refresh }} />
              <Panel title="Case history">
                {d.history.length ? (
                  d.history.map((h) => (
                    <div className="log" key={h.id}>
                      <b>
                        {h.event} · {pretty(h.actor)}
                      </b>
                      <small>
                        {time(h.time)} · v{h.version}
                      </small>
                      <p>{h.detail}</p>
                    </div>
                  ))
                ) : (
                  <p>No actions recorded yet.</p>
                )}
              </Panel>
            </>
          )}
          {tab === 'Timeline' && (
            <Panel
              title="Diagnosis and prior history"
              desc="Only earlier events enter the time-weighted inputs."
            >
              <div className="log">
                <b>{r.date} · First Disease X diagnosis</b>
                <p>{pretty(s.setting)}</p>
              </div>
              {[...new Set(s.events.map((e) => e.days))]
                .sort((a, b) => a - b)
                .map((n) => (
                  <div className="log" key={n}>
                    <b>{n} days earlier</b>
                    <p>
                      {s.events
                        .filter((e) => e.days === n)
                        .map((e) => pretty(e.code))
                        .join(' · ')}
                    </p>
                  </div>
                ))}
              {!s.events.length && <p>No earlier events recorded.</p>}
            </Panel>
          )}
          {tab === 'Outcome' && admin && (
            <Panel title="Retrospective outcome" desc="Kept separate from the diagnosis-time inputs.">
              {!reveal ? (
                <Button kind="line" onClick={() => toggle(true)}>
                  <History />
                  Reveal follow-up
                </Button>
              ) : (
                d.outcome && (
                  <>
                    {r.split === 'intake' && d.outcome.alert == null ? (
                      <>
                        <p>After day five, confirm whether Drug A was recorded in the window.</p>
                        <div className="chips">
                          <Button onClick={() => feedback(true)}>Recorded</Button>
                          <Button kind="line" onClick={() => feedback(false)}>
                            No record
                          </Button>
                        </div>
                        {error && <p role="alert">{error}</p>}
                      </>
                    ) : (
                      <>
                        <div className="kv">
                          Drug A on days 0–5<b>{d.outcome.alert ? 'Recorded' : 'No record'}</b>
                        </div>
                        {r.split !== 'intake' && (
                          <div className="kv">
                            First Drug A anywhere<b>{d.outcome.first || 'No record'}</b>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )
              )}
            </Panel>
          )}
        </>
      )}
    </Drawer>
  )
}
const example: Snapshot = {
  age: 71,
  gender: 'F',
  setting: 'EMERGENCY ROOM - HOSPITAL',
  specialty: 'EMERGENCY MEDICINE',
  linked_clinician: true,
  order_known_at_diagnosis: false,
  previous_drug_a: false,
  onset_days: null,
  events: [
    { code: 'DIABETES', days: 58 },
    { code: 'COUGH', days: 2 },
  ],
}
export function Simulator({ admin, refresh, open }: { admin: boolean; refresh: Refresh; open: Open }) {
  const { data: o, error } = useData<{
    conditions: string[]
    symptoms: string[]
    warnings: string[]
    settings: string[]
    specialties: string[]
  }>('options')
  const [s, set] = useState(example),
    [res, result] = useState<Prediction>(),
    [prior, remember] = useState<number>(),
    [busy, wait] = useState(false),
    [err, fail] = useState(''),
    [pid, id] = useState('')
  const patch = (v: Partial<Snapshot>) => {
    set({ ...s, ...v })
    if (res) {
      remember(res.models.alert?.probability)
      result(undefined)
    }
    fail('')
  }
  async function run(add = false) {
    wait(true)
    fail('')
    try {
      const data = await api<Prediction>(add ? 'intake/' + pid : 'predict', s)
      result(data)
      if (add) {
        refresh('Case added to intake')
        open(+pid)
        id('')
      }
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (!o) return <Load error={error} />
  return (
    <>
      <Title
        title="Patient simulator"
        desc="Score a diagnosis-time snapshot. Editing inputs here leaves the workbook and monitoring data unchanged."
      />
      <div className="grid2 top">
        <div className="stack">
          <Panel
            title="Diagnosis snapshot"
            desc="Start with a fictional example or edit the fields."
            aside={
              <Button kind="ghost" onClick={() => patch(example)}>
                Reset
              </Button>
            }
          >
            <div className="stack compact">
              <div className="grid2">
                <label>
                  Estimated age
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={s.age}
                    onChange={(e) => patch({ age: +e.target.value })}
                  />
                </label>
                <Select
                  label="Recorded gender"
                  items={['F', 'M']}
                  value={s.gender}
                  change={(gender) => patch({ gender })}
                />
              </div>
              <Select
                label="Care setting"
                items={o.settings.map((v) => [v, pretty(v)])}
                value={s.setting}
                change={(setting) => patch({ setting })}
              />
              <Select
                label="Specialty"
                items={o.specialties.map((v) => [v, pretty(v)])}
                value={s.specialty}
                change={(specialty) => patch({ specialty })}
              />
              <label>
                Days since symptom onset (optional)
                <input
                  type="number"
                  min="0"
                  placeholder="Unknown"
                  value={s.onset_days ?? ''}
                  onChange={(e) => patch({ onset_days: e.target.value === '' ? null : +e.target.value })}
                />
              </label>
              {(['previous_drug_a', 'order_known_at_diagnosis', 'linked_clinician'] as const).map(
                (k, i) => (
                  <label key={k} className="check">
                    <input
                      type="checkbox"
                      checked={s[k]}
                      onChange={(e) => patch({ [k]: e.target.checked })}
                    />
                    {['Prior Drug A record', 'Drug A order already known', 'Clinician linked'][i]}
                  </label>
                ),
              )}
            </div>
          </Panel>
          <Panel
            title="Earlier events"
            desc="Enter one row per cleaned occurrence. Days must be positive."
          >
            {s.events.map((v, i) => (
              <div className="eventrow" key={i}>
                <Select
                  label="Event"
                  items={[...o.conditions, ...o.symptoms, ...o.warnings].map((x) => [x, pretty(x)])}
                  value={v.code}
                  change={(code) =>
                    patch({ events: s.events.map((e, j) => (j === i ? { ...e, code } : e)) })
                  }
                />
                <label>
                  Days prior
                  <input
                    type="number"
                    min="1"
                    value={v.days}
                    onChange={(e) =>
                      patch({
                        events: s.events.map((a, j) => (i === j ? { ...a, days: +e.target.value } : a)),
                      })
                    }
                  />
                </label>
                <button
                  className="iconbtn"
                  aria-label={'Remove event ' + (i + 1)}
                  onClick={() => patch({ events: s.events.filter((_, j) => i !== j) })}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <Button
              kind="line"
              onClick={() => patch({ events: [...s.events, { code: 'FEVER', days: 1 }] })}
            >
              <Plus />
              Add event
            </Button>
          </Panel>
          {err && <div role="alert">{err}</div>}
          <Button disabled={busy} onClick={() => run()}>
            Score patient <ArrowRight />
          </Button>
          {admin && res && (
            <Panel
              title="Create an intake case"
              desc="Optional. This stores the snapshot, pins its versions and counts it in intake monitoring. Use synthetic inputs only."
            >
              <div className="filters">
                <label>
                  Unique case ID
                  <input
                    type="number"
                    min="100000"
                    placeholder="100000 or above"
                    value={pid}
                    onChange={(e) => id(e.target.value)}
                  />
                </label>
                <Button kind="line" disabled={busy || +pid < 100000} onClick={() => run(true)}>
                  Add to intake
                </Button>
              </div>
            </Panel>
          )}
        </div>
        <div className="stack">
          {prior != null && (
            <Note>
              Previous five-day estimate · {pct(prior, 2)}
              {res?.screened &&
                ' · Change ' + num(100 * (res.models.alert.probability - prior), 2) + ' pp'}
            </Note>
          )}
          {res ? (
            <Result p={res} s={s} />
          ) : (
            <Panel title="Prediction preview">
              <Note>
                Score the snapshot to see screening, both estimates and the factors behind them. Try
                changing the setting, adding a recent symptom or marking a known order.
              </Note>
              <details>
                <summary>JSON request</summary>
                <pre>{JSON.stringify(s, null, 2)}</pre>
              </details>
            </Panel>
          )}
        </div>
      </div>
    </>
  )
}
