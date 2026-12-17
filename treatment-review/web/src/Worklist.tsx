import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Search,
  CalendarDays,
  UsersRound,
  ChevronDown,
} from 'lucide-react'
import {
  Button,
  Tag,
  Title,
  Panel,
  Note,
  Stats,
  Link,
  Select,
  Bar,
  byScore,
  pct,
  pretty,
  day,
  pending,
  route,
  worklist,
} from './shared'
import type { Row, Work, Nav, Open } from './types'
type Props = { data: Work; admin: boolean; open: Open }

function Table({
  rows,
  open,
  admin,
  all = false,
  sort,
}: {
  rows: Row[]
  open: Open
  admin: boolean
  all?: boolean
  sort?: (s: string) => void
}) {
  const th = (name: string) => (
    <th>
      {sort ? (
        <button onClick={() => sort(name)}>
          {name}
          <ArrowUpDown size={12} />
        </button>
      ) : (
        name
      )}
    </th>
  )
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {th('Patient')}
            {th('Diagnosis')}
            <th>Care setting</th>
            {th('5-day score')}
            {all && th('Any record')}
            {admin && <th>Routing</th>}
            <th>Review</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} onClick={() => open(r.id)} className="clickable">
              <td>
                <button className="patientlink">#{r.id}</button>
                <small>
                  {r.age} yr · {r.gender}
                </small>
              </td>
              <td>
                {day(r.date)}
                <small>
                  {r.split === 'intake' ? 'Intake' : r.validation ? 'Validation¹' : pretty(r.split)}
                </small>
              </td>
              <td className="wrap setting">
                {pretty(r.setting)}
                <small>{pretty(r.specialty)}</small>
              </td>
              <td>
                {r.probability == null ? (
                  <span className="dim">Screened out</span>
                ) : (
                  <div className="scorecell">
                    <b>{pct(r.probability, 2)}</b>
                    {r.flag && <Tag tone="orange">{worklist(r) ? 'Flag' : 'Low'}</Tag>}
                  </div>
                )}
              </td>
              {all && <td>{pct(r.any)}</td>}
              {admin && (
                <td>
                  {worklist(r) ? (
                    <span className={!r.owner ? 'amber' : ''}>{route(r)}</span>
                  ) : r.linked ? (
                    'Linked'
                  ) : (
                    'No link'
                  )}
                </td>
              )}
              <td>
                <Tag
                  tone={
                    r.status === 'Open' ? 'blue' : pending(r) ? 'orange' : worklist(r) ? 'green' : ''
                  }
                >
                  {r.status}
                </Tag>
              </td>
              <td>
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <div className="empty">No matching cases. Try another filter.</div>}
    </div>
  )
}
export function Overview({ data, open, admin, go }: Props & { go: Nav }) {
  const pool = data.rows.filter(worklist),
    replay = pool.filter((r) => r.split === 'test'),
    flags = pool.filter((r) => r.flag),
    todo = flags.filter(pending).sort(byScore),
    unassigned = todo.filter((r) => !r.owner).length
  const counts = ['Open', 'In review', 'Need information', 'Closed'].map((s, i) => ({
    label: s,
    n: flags.filter((r) => (i === 3 ? !pending(r) : r.status === s)).length,
    color: ['#0b928a', '#4671c9', '#f2ae54', '#c8dbdf'][i],
  }))
  let pos = 0
  const stops = counts
    .map((s) => {
      const start = pos
      pos += (100 * s.n) / (flags.length || 1)
      return s.color + ' ' + start + '% ' + pos + '%'
    })
    .join(',')
  const dates = Array.from(new Set(replay.map((r) => r.date))).sort()
  const days = dates.map((d) => {
    const cohort = replay.filter((r) => r.date === d && r.flag)
    return { date: d, total: cohort.length, linked: cohort.filter((r) => r.linked).length }
  })
  const max = Math.max(4, Math.ceil(Math.max(...days.map((d) => d.total)) / 4) * 4)
  return (
    <>
      <Title
        title={admin ? 'Review overview' : 'My case overview'}
        desc={
          admin
            ? 'Disease X diagnoses prioritized for a Drug A treatment review.'
            : 'Only cases assigned to you are shown.'
        }
      >
        <Button onClick={() => go('Review queue')}>
          Open review queue
          <ArrowRight />
        </Button>
      </Title>
      <Stats
        items={[
          [
            admin ? 'Diagnoses' : 'Assigned cases',
            pool.length.toLocaleString(),
            replay.length + ' replay · ' + (pool.length - replay.length) + ' intake',
          ],
          [
            'Passed screen',
            pool.filter((r) => r.probability != null).length,
            'Age, risk and order checks',
          ],
          ['Flagged for review', flags.length, 'Replay score ≤ ' + pct(data.threshold, 2)],
          [
            admin ? 'Needs assignment' : 'Awaiting review',
            admin ? unassigned : todo.length,
            admin ? 'Among pending flags' : 'Includes open follow-ups',
          ],
        ]}
      />
      <div className="grid2 uneven">
        <Panel
          title="Flags by diagnosis date"
          desc="Historical test patients only"
          aside={
            <Tag>
              <CalendarDays size={13} /> Jun 27–30
            </Tag>
          }
        >
          <div className="chartlegend">
            <span>
              <i />
              Clinician linked
            </span>
            <span>
              <i style={{ background: '#b7deda' }} />
              Link missing
            </span>
          </div>
          <div className="daychart">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="tick" style={{ bottom: i * 25 + '%' }}>
                <small>{Math.round((i * max) / 4)}</small>
              </div>
            ))}
            {days.map((d) => (
              <div key={d.date} className="daycol">
                <div
                  className="column"
                  title={d.linked + ' linked, ' + (d.total - d.linked) + ' missing'}
                  style={{ height: (d.total / max) * 100 + '%' }}
                >
                  <b>{d.total}</b>
                  <i style={{ height: pct(d.linked / (d.total || 1)) }} />
                </div>
                <small>{day(d.date)}</small>
              </div>
            ))}
          </div>
          <p className="caption">
            A missing link requires routing before a physician can review the case.
          </p>
        </Panel>
        <Panel title="Review progress" desc="All flagged cases in your workspace">
          <div className="donutrow">
            <div
              className="donut"
              style={{ background: flags.length ? 'conic-gradient(' + stops + ')' : '#d3e1e5' }}
            >
              <div>
                <h1>{todo.length}</h1>
                <small>Pending</small>
              </div>
            </div>
            <div className="legend">
              {counts.map((c) => (
                <div key={c.label}>
                  <i style={{ background: c.color }} />
                  {c.label}
                  <b>{c.n}</b>
                </div>
              ))}
            </div>
          </div>
          <div className="lineTop flexline">
            <span>
              {flags.length - todo.length} of {flags.length} closed
            </span>
            <b>{pct((flags.length - todo.length) / (flags.length || 1), 0)}</b>
          </div>
          <Bar value={flags.length - todo.length} max={flags.length || 1} />
        </Panel>
      </div>
      <Panel
        title="Next for review"
        desc="Lowest predicted chance of a Drug A record within five days, including diagnosis day."
        aside={<Link onClick={() => go('Review queue')}>View all {todo.length}</Link>}
        className="tablepanel"
      >
        <Table rows={todo.slice(0, 5)} {...{ open, admin }} />
      </Panel>
      <Note>
        Flags identify possible gaps in recorded treatment. Confirm symptom onset, severity, medications
        and suitability with a clinician. A missing record does not establish a missed treatment.
      </Note>
    </>
  )
}
export function List({ data, open, admin, queue }: Props & { queue: boolean }) {
  const [filters, set] = useState<Record<string, string>>({}),
    [more, toggle] = useState(false),
    [offset, page] = useState(0),
    [sort, order] = useState('5-day score'),
    [dir, flip] = useState(1)
  const base = data.rows.filter((r) => !queue || (worklist(r) && r.flag))
  const change = (k: string, v: string) => {
    set({ ...filters, [k]: v })
    page(0)
  }
  const match = (r: Row) =>
    Object.entries(filters).every(
      ([k, v]) =>
        !v ||
        (k === 'id'
          ? String(r.id).includes(v.replace('#', '').trim())
          : k === 'split'
            ? v === 'validation'
              ? r.validation
              : r.split === v
            : k === 'flag'
              ? v === 'Yes'
                ? r.flag
                : v === 'Screened out'
                  ? r.probability == null
                  : !r.flag && r.probability != null
              : k === 'risk'
                ? r.risk.includes(v)
                : k === 'owner'
                  ? route(r) === v
                  : k === 'status'
                    ? v === 'Pending'
                      ? pending(r)
                      : v === 'Closed'
                        ? !pending(r) && worklist(r)
                        : r.status === v
                    : k === 'age'
                      ? v === '65+'
                        ? r.age >= 65
                        : r.age < 65
                      : k === 'linked'
                        ? r.linked === (v === 'Yes')
                        : String(r[k as keyof Row]) === v),
    )
  const rows = base
    .filter(match)
    .sort(
      (a, b) =>
        dir *
        (sort === 'Patient'
          ? a.id - b.id
          : sort === 'Diagnosis'
            ? a.date.localeCompare(b.date)
            : sort === 'Any record'
              ? a.any - b.any
              : byScore(a, b)),
    )
  function field(k: string, label: string, options?: string[]) {
    const vals = options || Array.from(new Set(base.map((r) => String(r[k as keyof Row])))).sort()
    return (
      <Select
        label={label}
        items={[['', 'All'], ...vals.map((v) => [v, pretty(v)] as [string, string])]}
        value={filters[k] || ''}
        change={(v) => change(k, v)}
      />
    )
  }
  const start = Math.min(offset, Math.max(0, Math.floor((rows.length - 1) / 15) * 15))
  return (
    <>
      <Title
        title={queue ? 'Review queue' : admin ? 'Patient directory' : 'My patients'}
        desc={
          queue
            ? 'Flagged replay and intake cases. Lower five-day scores appear first.'
            : admin
              ? 'Explore all historical splits and new intake cases.'
              : 'See flagged and unflagged cases assigned to you.'
        }
      >
        <Tag tone="green">
          <UsersRound size={15} />
          {rows.length.toLocaleString()} patients
        </Tag>
      </Title>
      {queue && (
        <Note>
          Replay flags require a passed screen and a five-day Drug A score ≤ {pct(data.threshold, 2)}.
          Intake uses the version active at entry. Confirm routing and suitability before acting.
        </Note>
      )}
      <Panel className="tablepanel">
        <div className="filters">
          <label>
            Find patient
            <div className="search">
              <Search />
              <input
                placeholder="Patient ID"
                value={filters.id || ''}
                onChange={(e) => change('id', e.target.value)}
              />
            </div>
          </label>
          {field('status', 'Review status', [
            'Pending',
            'Open',
            'In review',
            'Need information',
            'Closed',
            ...(!queue ? ['Reference'] : []),
          ])}
          {queue
            ? field('linked', 'Clinician linked', ['Yes', 'No'])
            : field('flag', 'Low score', ['Yes', 'No', 'Screened out'])}
          {admin &&
            field(
              'split',
              'Cohort',
              queue ? ['test', 'intake'] : ['training', 'validation', 'gap', 'test', 'intake'],
            )}
          <Button kind="line" onClick={() => toggle(!more)}>
            <Filter />
            Filters
            <ChevronDown />
          </Button>
          <Button
            kind="ghost"
            onClick={() => {
              set({})
              page(0)
            }}
          >
            Clear
          </Button>
        </div>
        {more && (
          <div className="filters extended">
            {field('setting', 'Care setting')}
            {field('specialty', 'Specialty')}
            {field('risk', 'Condition', Array.from(new Set(base.flatMap((r) => r.risk))).sort())}
            {field('warning', 'Medication warning')}
            {field('age', 'Age', ['Under 65', '65+'])}
            {field('gender', 'Gender')}
            {field('date', 'Diagnosis date')}
            {admin && field('owner', 'Route', Array.from(new Set(base.filter(worklist).map(route))))}
            {field('insurance', 'Insurance')}
            {field('state', 'Clinician state')}
          </div>
        )}
        <Table
          rows={rows.slice(start, start + 15)}
          {...{ open, admin }}
          all={!queue}
          sort={(v) => {
            flip(v === sort ? -dir : 1)
            order(v)
            page(0)
          }}
        />
        <div className="pagination">
          <p>
            {rows.length ? start + 1 : 0}–{Math.min(rows.length, start + 15)} of{' '}
            {rows.length.toLocaleString()}
          </p>
          <Button kind="line" disabled={!start} onClick={() => page(start - 15)}>
            <ChevronLeft />
            Previous
          </Button>
          <Button kind="line" disabled={start + 15 >= rows.length} onClick={() => page(start + 15)}>
            Next
            <ChevronRight />
          </Button>
        </div>
      </Panel>
      {!queue && admin && (
        <p>
          ¹ Validation dates are part of the final training period. Training, validation and gap scores
          are reference values only. Only the test replay and intake cases are actionable.
        </p>
      )}
    </>
  )
}
