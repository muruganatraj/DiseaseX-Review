import { useState } from 'react'
import { Activity, BellRing, CheckCircle2, ShieldCheck } from 'lucide-react'
import {
  api,
  Button,
  Bar,
  Link,
  Load,
  Note,
  Panel,
  Select,
  Stats,
  Tag,
  Title,
  Tabs,
  num,
  pct,
  time,
  useData,
  pretty,
  day,
} from './shared'
import type { User, Work, Log, Refresh, Open, Nav, Page } from './types'
type Props = { data: Work; page: Page; rev: number; open: Open; go: Nav; refresh: Refresh }
type Plan = {
  n: number
  found: number
  linked: number
  linked_missing: number
  missed: number
  precision: number
  recall: number
  ids: number[]
}
type Policy = {
  n: number
  total: number
  fixed: Plan
  model: Plan
  rule: Plan
  random: number
  threshold: number
  version: number
}
function Capacity({ open, rev }: Props) {
  const [share, set] = useState(20),
    [choice, choose] = useState('Model')
  const { data: d, error } = useData<Policy>('capacity?share=' + share, rev)
  const plans: [string, Plan][] = d
    ? [
        ['Model', d.model],
        ['Setting rule', d.rule],
        ['Fixed cutoff', d.fixed],
      ]
    : []
  const p = plans.find(([key]) => key === choice)?.[1]
  return (
    <>
      <Title
        title="Review capacity"
        desc="Explore who is reached under different limits. This simulation leaves the operational queue unchanged."
      />
      <Panel
        title="Available review slots"
        desc="Historical test patients who passed screening. Lower predicted treatment scores receive priority."
        aside={<Tag tone="green">{share}% of screened patients</Tag>}
      >
        <input
          aria-label="Review share"
          type="range"
          min="1"
          max="100"
          value={share}
          onChange={(e) => set(+e.target.value)}
        />
        <div className="flexline">
          <small>1%</small>
          <Button kind="ghost" onClick={() => set(20)}>
            Reset to 20%
          </Button>
          <small>100%</small>
        </div>
      </Panel>
      {!d || !p ? (
        <Load error={error} />
      ) : (
        <>
          <Stats
            items={[
              ['Screened', d.n, d.total + ' without a five-day record'],
              ['Review slots', d.model.n, 'Rounded up to a whole case'],
              ['No record found', d.model.found, 'In model review slots'],
              ['Linked to clinician', d.model.linked, d.model.n - d.model.linked + ' need a link'],
            ]}
          />
          <Panel
            title="Who does each approach reach?"
            desc={
              'Random selection would find ' +
              num(d.random, 1) +
              ' patients without a record on average at this capacity.'
            }
          >
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Review policy</th>
                    <th>Reviewed</th>
                    <th>No record</th>
                    <th>Precision</th>
                    <th>Recall</th>
                    <th>Missed</th>
                    <th>Linked</th>
                    <th>
                      Linked &amp;
                      <br />
                      no record
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map(([k, x]) => (
                    <tr key={k}>
                      <td>
                        <b>{k}</b>
                        <small>
                          {k === 'Fixed cutoff' ? '≤ ' + pct(d.threshold, 2) : 'Lowest ' + share + '%'}
                        </small>
                      </td>
                      <td>{x.n}</td>
                      <td>{x.found}</td>
                      <td>{pct(x.precision)}</td>
                      <td>{pct(x.recall)}</td>
                      <td>{x.missed}</td>
                      <td>{x.linked}</td>
                      <td>{x.linked_missing}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="caption">
              Precision is the share of reviews with no five-day record. Recall is the share of all
              patients without a record reached. The setting rule ranks by training treatment rates per
              site type. Ties use seed 42.
            </p>
            <Note>
              At {d.model.n} reviews, the model reaches {d.model.found} without records versus{' '}
              {d.rule.found} for the setting rule. Requiring a clinician link leaves{' '}
              {d.model.linked_missing} versus {d.rule.linked_missing} within those lists. These counts do
              not measure treatment need or benefit.
            </Note>
          </Panel>
          <Panel
            title="Selected patients"
            desc="Select a case to inspect the history and current score."
            aside={
              <Select label="Policy" items={plans.map((x) => x[0])} value={choice} change={choose} />
            }
          >
            <div className="chips ids">
              {p.ids.map((id) => (
                <button className="tag blue" key={id} onClick={() => open(id)}>
                  #{id}
                </button>
              ))}
            </div>
          </Panel>
        </>
      )}
    </>
  )
}
type Perf = {
  n: number
  mature: number
  auc: number | null
  flags: number
  observed: number | null
  expected: number | null
}
type Drift = Perf & {
  version: number
  alerts: string[]
  ack: string
  reference: number
  baseline: number
  days: (Perf & { date: string })[]
  shifts: { name: string; distance: number; bins: { label: string; train: number; current: number }[] }[]
}
function Monitoring({ rev, refresh, go }: Props) {
  const [source, change] = useState('Historical replay'),
    [err, fail] = useState('')
  const key = source === 'Historical replay' ? 'replay' : 'intake'
  const { data: d, error } = useData<Drift>('monitor?source=' + key, rev, 30000)
  const { data: o } = useData<{ count: number; errors: number; invalid: number; p95: number }>(
    'operations',
    rev,
    15000,
  )
  const ack = async () => {
    try {
      await api('monitor/ack?source=' + key, {})
      refresh('Investigation recorded')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <>
      <Title
        title="Model monitoring"
        desc="Check changes in the screened population, predicted scores and later outcomes."
      />
      <Tabs items={['Historical replay', 'New intake']} value={source} change={change} />
      {!d ? (
        <Load error={error} />
      ) : !d.n ? (
        <Panel title="No screened intake cases yet">
          <p>
            Cases created through intake appear here for the active alert version. What-if requests are
            excluded.
          </p>
          <Link onClick={() => go('Simulator')}>Open simulator</Link>
        </Panel>
      ) : (
        <>
          <Note warm={!!d.alerts.length}>
            {key === 'replay'
              ? 'Historical comparison of June 27–30 with training. This is not live deployment evidence.'
              : 'Only screened intake cases pinned to the current alert model are included. Labels require a closed follow-up window.'}{' '}
            {d.n < 100 ? 'Too few cases for drift alerts.' : ''}
          </Note>
          {d.alerts.length > 0 && (
            <Panel
              className="incident"
              title={
                <span className="inlineicon">
                  <BellRing size={19} /> Review changes · v{d.version}
                </span>
              }
              aside={
                d.ack ? (
                  <Tag tone="green">Investigating · {d.ack}</Tag>
                ) : (
                  <Button kind="line" onClick={ack}>
                    Acknowledge
                  </Button>
                )
              }
            >
              {d.alerts.map((a) => (
                <p key={a}>{a}</p>
              ))}
              <p>
                Check source coding, missingness and case mix. Validate on fresh outcomes before
                considering retraining.
              </p>
              {err && <p role="alert">{err}</p>}
              <Link onClick={() => go('Training lab')}>Compare candidates</Link>
            </Panel>
          )}
          <Stats
            items={[
              ['Screened cases', d.n, d.reference + ' in training'],
              ['Flag rate', pct(d.flags / d.n), d.flags + ' flags'],
              ['Outcome coverage', pct(d.mature / d.n), d.mature + ' mature outcomes'],
              ['ROC-AUC', num(d.auc), num(d.baseline) + ' validation'],
            ]}
          />
          <Panel title="Population drift" desc="Select a row to compare the underlying distribution.">
            {d.shifts.map((s) => (
              <details key={s.name} className="shift">
                <summary>
                  <span>{pretty(s.name)}</span>
                  <Bar value={s.distance} max={1} color={s.distance >= 0.1 ? '#d89638' : undefined} />
                  <b>{pct(s.distance, 2)}</b>
                </summary>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Group</th>
                        <th>Training</th>
                        <th>Current</th>
                        <th>Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.bins.map((b) => (
                        <tr key={b.label}>
                          <td className="wrap">{pretty(b.label)}</td>
                          <td>{pct(b.train)}</td>
                          <td>{pct(b.current)}</td>
                          <td>{num((b.current - b.train) * 100, 2)} pp</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
            <p className="caption">
              Total variation is half the sum of absolute differences across groups. Zero means identical
              distributions. A 10% shift triggers review after 100 cases. This heuristic is sensitive to
              rare categories, especially specialty.
            </p>
          </Panel>
          <Panel
            title="Follow-up by diagnosis date"
            desc="Compare predicted and recorded Drug A rates only where the full window is known."
          >
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Screened</th>
                    <th>Flags</th>
                    <th>Mature</th>
                    <th>Predicted</th>
                    <th>Recorded</th>
                    <th>ROC-AUC</th>
                  </tr>
                </thead>
                <tbody>
                  {d.days.map((x) => (
                    <tr key={x.date}>
                      <td>{x.date}</td>
                      <td>{x.n}</td>
                      <td>{x.flags}</td>
                      <td>{x.mature}</td>
                      <td>{pct(x.expected)}</td>
                      <td>{pct(x.observed)}</td>
                      <td>{num(x.auc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="caption">
              AUC requires both outcomes. An overall drop of 0.05 from validation triggers review once
              100 outcomes mature. No model is automatically replaced.
            </p>
          </Panel>
        </>
      )}
      {o && (
        <Panel
          title="Service health"
          desc="Recent API requests in this process, up to 1,000 requests. Excludes health probes."
          aside={<Activity size={19} />}
        >
          <Stats
            items={[
              ['Requests', o.count, 'Recent sample'],
              ['95th percentile', num(o.p95, 0) + ' ms', 'Response start'],
              ['Client errors', o.invalid, 'Includes expired sessions'],
              ['Server errors', o.errors, 'HTTP 5xx'],
            ]}
          />
        </Panel>
      )}
    </>
  )
}
function Access({ rev, data, refresh }: Props) {
  const { data: users, error } = useData<User[]>('users', rev)
  const [err, fail] = useState('')
  async function toggle(u: User) {
    try {
      await api('users/' + u.name + '/toggle', {})
      refresh('Account status updated')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <>
      <Title
        title="Access management"
        desc="The Drug A team manages models and all cases. Physicians see only their own assignments."
      />
      <Panel title="Workspace accounts" aside={<ShieldCheck />}>
        {users ? (
          users.map((u) => (
            <div className="account" key={u.name}>
              <div>
                <h3>{u.label}</h3>
                <p>
                  {u.name} · {pretty(u.role)}
                </p>
              </div>
              <Tag tone={u.enabled ? 'green' : 'orange'}>{u.enabled ? 'Active' : 'Disabled'}</Tag>
              <span>
                {u.role === 'admin'
                  ? 'All patients'
                  : data.rows.filter((r) => r.owner === u.name).length + ' assigned'}
              </span>
              {u.role !== 'admin' && (
                <Button kind="line" onClick={() => toggle(u)}>
                  {u.enabled ? 'Disable' : 'Enable'}
                </Button>
              )}
            </div>
          ))
        ) : (
          <Load error={error} />
        )}
        {err && <p role="alert">{err}</p>}
        <Note>
          Disabling an account revokes its sessions. Route any open reviews to an active physician
          through the case drawer. Demo assignments are synthetic.
        </Note>
      </Panel>
    </>
  )
}
export default function Operations(props: Props) {
  const { page, open, rev } = props
  const { data: logs, error } = useData<Log[]>(page === 'Audit history' ? 'audit' : '', rev)
  const [filter, set] = useState('')
  if (page === 'Review capacity') return <Capacity {...props} />
  if (page === 'Monitoring') return <Monitoring {...props} />
  if (page === 'Access') return <Access {...props} />
  return (
    <>
      <Title title="Audit history" desc="The most recent 250 access, review and model events." />
      <Panel
        title="Activity log"
        aside={
          <label>
            Search events
            <input type="search" value={filter} onChange={(e) => set(e.target.value)} />
          </label>
        }
      >
        {!logs ? (
          <Load error={error} />
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Event</th>
                  <th>Patient</th>
                  <th>Version</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs
                  .filter((l) => JSON.stringify(l).toLowerCase().includes(filter.toLowerCase()))
                  .map((l) => (
                    <tr key={l.id}>
                      <td>{time(l.time)}</td>
                      <td>{pretty(l.actor)}</td>
                      <td>{l.event}</td>
                      <td>
                        {l.patient ? (
                          <button className="patientlink" onClick={() => open(l.patient!)}>
                            #{l.patient}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{l.version ? 'v' + l.version : '—'}</td>
                      <td className="wrap">{l.detail}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  )
}
