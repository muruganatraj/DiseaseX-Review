import { useEffect, useState } from 'react'
import {
  LineChart,
  Line,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from 'recharts'
import { ArrowRight, Play, RotateCcw, ChartSpline } from 'lucide-react'
import type { Nav, Run, Registry, Task, Refresh } from './types'
import {
  api,
  Button,
  Drawer,
  Load,
  Note,
  Panel,
  Select,
  Stats,
  Tag,
  TaskSwitch,
  Title,
  Tabs,
  num,
  pct,
  taskName,
  time,
  useData,
  Bar,
} from './shared'
type Props = { initial?: number; training: boolean; go: Nav; rev: number; refresh: Refresh }
function Curves({ m }: { m: Run }) {
  const [chart, set] = useState('ROC')
  const i = ['ROC', 'Precision–recall', 'Calibration', 'Progress'].indexOf(chart)
  const points =
    i === 3
      ? m.series.map((y, x) => ({ x: x + 1, y }))
      : m.curves[['roc', 'pr', 'calibration'][i]].map(([x, y]) => ({ x, y }))
  return (
    <Panel
      title="Performance curves"
      desc={i === 3 ? m.series_title : 'Pooled chronological validation predictions'}
    >
      <Tabs value={chart} items={['ROC', 'Precision–recall', 'Calibration', 'Progress']} change={set} />
      <div className="plot">
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={points} margin={{ right: 18, top: 14, bottom: 6, left: -9 }}>
            <CartesianGrid stroke="#dce9e9" strokeDasharray="3 3" />
            <XAxis
              dataKey="x"
              type="number"
              domain={i === 3 ? ['dataMin', 'dataMax'] : [0, 1]}
              tick={{ fontSize: 11 }}
              tickFormatter={(v) => num(v, i === 3 ? 0 : 1)}
            />
            <YAxis
              type="number"
              domain={i === 3 ? ['auto', 'auto'] : [0, 1]}
              tick={{ fontSize: 11 }}
              tickFormatter={(v) => num(v, 2)}
            />
            <Tooltip
              formatter={(v) => num(Number(v), 4)}
              labelFormatter={(v) => 'x = ' + num(Number(v), 4)}
            />
            {(i === 0 || i === 2) && (
              <ReferenceLine
                segment={[
                  { x: 0, y: 0 },
                  { x: 1, y: 1 },
                ]}
                stroke="#9fb2b9"
                strokeDasharray="5 4"
              />
            )}
            <Line
              dataKey="y"
              stroke="#03877b"
              dot={points.length < 20}
              strokeWidth={2.6}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="caption">
        {
          [
            'False positive rate (x) versus recall (y). The diagonal represents random ranking.',
            'Recall (x) versus precision (y) for recorded Drug A.',
            'Mean prediction (x) versus observed record rate (y) per score group. Closer to the diagonal is better.',
            'Step (x) versus ' +
              m.series_title.toLowerCase() +
              ' (y). Training progress alone does not show generalization.',
          ][i]
        }
      </p>
    </Panel>
  )
}
function Detail({
  m,
  active,
  close,
  go,
  refresh,
}: {
  m: Run
  active: Run
  close: () => void
  go: Nav
  refresh: Refresh
}) {
  const [reason, edit] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  async function activate() {
    wait(true)
    try {
      await api('models/' + m.id + '/activate', { current: active.id, reason })
      refresh(m.key + ' v' + m.id + ' activated')
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Drawer title={m.name + ' · ' + m.key + ' · v' + m.id} close={close}>
      <div className="chips">
        <Tag tone="green">{taskName(m.task)}</Tag>
        <Tag>{m.batch}</Tag>
        <Tag>{m.inputs}</Tag>
      </div>
      <Button kind="line" onClick={() => go('Model explorer', m.id)}>
        Explore architecture <ArrowRight />
      </Button>
      <Panel
        title="Classification report"
        desc={
          'Decision cutoff ' +
          pct(m.cut, 2) +
          ' from validation. Scores at or above this predict a Drug A record.'
        }
      >
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Validation</th>
                <th>Test replay</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['ROC-AUC', 'auc'],
                  ['Average precision', 'ap'],
                  ['Brier loss', 'brier'],
                  ['Balanced accuracy', 'balanced'],
                  ['Macro F1', 'f1'],
                  ['Accuracy', 'accuracy'],
                  ['Drug A precision', 'precision'],
                  ['Drug A recall', 'recall'],
                  ['No record precision', 'precision_no'],
                  ['No record recall', 'recall_no'],
                ] as const
              ).map(([label, key], i) => (
                <tr key={key}>
                  <td>{label}</td>
                  {[m.validation, m.test].map((v, j) => (
                    <td key={j}>{i < 3 ? num(v[key], 4) : pct(v[key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {m.task === 'alert' && (
          <Note>
            Review uses a separate rule. Flag when the score is at or below {pct(m.threshold, 2)}, the
            validation 20th percentile.
          </Note>
        )}
        <details>
          <summary>Test confusion matrix · {m.test.n} patients</summary>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Actual outcome</th>
                  <th>Predicted no record</th>
                  <th>Predicted Drug A</th>
                </tr>
              </thead>
              <tbody>
                {['No record', 'Drug A'].map((t, i) => (
                  <tr key={t}>
                    <td>{t}</td>
                    <td>{m.test.matrix[i * 2]}</td>
                    <td>{m.test.matrix[i * 2 + 1]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
      <Curves m={m} />
      <Panel
        title="Chronological validation"
        desc="Three four-day rounds with a five-day gap before each."
      >
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>June</th>
                <th>Fit / valid</th>
                <th>Fit AUC</th>
                <th>Valid AUC</th>
              </tr>
            </thead>
            <tbody>
              {m.folds.map((f) => (
                <tr key={f.day}>
                  <td>
                    {f.day}–{f.day + 3}
                  </td>
                  <td>
                    {f.training} / {f.validation}
                  </td>
                  <td>{num(f.train_auc, 4)}</td>
                  <td>{num(f.auc, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Lineage and runtime">
        {[
          ['Recipe', m.inputs],
          ['Seed', m.seed],
          ['Final fit', m.train_n + ' patients · ' + num(m.fit_ms, 1) + ' ms'],
          ['Pipeline latency', num(m.latency, 2) + ' ms per patient'],
          ['Batch cost', num(m.batch_us, 2) + ' μs per patient'],
          ['Build', m.code],
          ['Dataset SHA-256', m.dataset.slice(0, 18)],
          ['Artifact SHA-256', m.sha.slice(0, 18)],
        ].map(([k, v]) => (
          <div className="kv" key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
        <details>
          <summary>Inputs and hyperparameters</summary>
          <pre>
            {JSON.stringify(
              { fields: m.fields, params: m.params, artifact: m.sha, dataset: m.dataset },
              null,
              2,
            )}
          </pre>
        </details>
      </Panel>
      {!m.active && (
        <Panel
          title={m.rollback ? 'Restore previous version' : 'Change active version'}
          desc={
            'Replace ' + active.key + ' v' + active.id + ' for ' + taskName(m.task).toLowerCase() + '.'
          }
        >
          {m.issues.length ? (
            <Note warm>{m.issues.join(' · ')}</Note>
          ) : (
            <div className="stack compact">
              <Note warm>
                Review the validation evidence before switching. This updates replay scores and new
                predictions. Existing intake cases retain their saved model and review history.
              </Note>
              <label>
                Reason for change
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => edit(e.target.value)}
                  maxLength={500}
                />
              </label>
              {error && <p role="alert">{error}</p>}
              <Button disabled={busy || reason.trim().length < 5} onClick={activate}>
                {m.rollback ? (
                  <>
                    <RotateCcw />
                    Roll back
                  </>
                ) : (
                  'Activate version ' + m.id
                )}
              </Button>
            </div>
          )}
        </Panel>
      )}
    </Drawer>
  )
}
function Train({ reg, task, refresh }: { reg: Registry; task: Task; refresh: Refresh }) {
  const [families, select] = useState(Object.keys(reg.families)),
    [variant, set] = useState('0'),
    [inputs, change] = useState('finalist'),
    [seed, edit] = useState(42),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const running = reg.jobs.some((j) => ['Running', 'Queued'].includes(j.state))
  async function start() {
    wait(true)
    fail('')
    try {
      const v = await api<{ id: number }>('train', { task, families, variant: +variant, inputs, seed })
      refresh('Run ' + v.id + ' queued')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="grid2 uneven top">
      <Panel
        title="Compare algorithms"
        desc="Fit on the versioned workbook. Each run refits preprocessing within each round."
      >
        <div className="stack">
          <div className="choices">
            {Object.entries(reg.families).map(([k, v]) => (
              <label key={k} className="check">
                <input
                  type="checkbox"
                  checked={families.includes(k)}
                  onChange={(e) =>
                    select(e.target.checked ? [...families, k] : families.filter((x) => x !== k))
                  }
                />
                {v}
              </label>
            ))}
          </div>
          <div className="grid2">
            <Select
              label="Input recipe"
              value={inputs}
              change={change}
              items={[
                ['finalist', 'Notebook finalists'],
                ['core', 'Five shared inputs'],
                ['recent', 'Core + symptom count'],
                ['timed', 'Core + decay and risks'],
                ['counts', 'Core + history counts'],
              ]}
            />
            <Select
              label="Model configuration"
              value={variant}
              change={set}
              items={[
                ['0', 'Notebook winner per family'],
                ['1', 'Variant 1'],
                ['2', 'Variant 2'],
                ['3', 'Variant 3'],
              ]}
            />
          </div>
          <label>
            Random seed
            <input type="number" min="0" value={seed} onChange={(e) => edit(+e.target.value)} />
          </label>
          <p>
            Use the five shared inputs with variant 2 for the common-input comparison. The finalist
            setting restores each family’s selected recipe for this objective.
          </p>
          <Button onClick={start} disabled={!families.length || running || busy}>
            <Play />
            Train {families.length} {families.length === 1 ? 'model' : 'models'}
          </Button>
          {error && <p role="alert">{error}</p>}
        </div>
      </Panel>
      <Panel title="Run activity" desc="Training runs separately from the review service.">
        {reg.jobs.length ? (
          reg.jobs.slice(0, 5).map((j) => (
            <div className="job" key={j.id}>
              <div className="flexline">
                <b>
                  Run {j.id} · {taskName(j.config.task)}
                </b>
                <Tag tone={j.state === 'Failed' ? 'orange' : 'green'}>{j.state}</Tag>
              </div>
              <p>
                {time(j.created)} · {j.done} / {j.config.families.length} fitted
              </p>
              <Bar value={j.done} max={j.config.families.length} />
            </div>
          ))
        ) : (
          <p>No additional comparisons yet. The original 14 models are ready to inspect below.</p>
        )}
        <Note>
          New candidates stay inactive until the team reviews validation metrics and records a reason.
          Training reuses the original dates and cannot establish future performance.
        </Note>
      </Panel>
    </div>
  )
}
export default function Models({ initial, training, go, refresh, rev }: Props) {
  const [task, select] = useState<Task>('alert'),
    [chosen, show] = useState(initial),
    [batch, filter] = useState('all'),
    [poll, tick] = useState(0)
  const { data: reg, error } = useData<Registry>('models', rev, poll)
  const running = reg?.jobs.some((j) => ['Running', 'Queued'].includes(j.state))
  useEffect(() => {
    tick(running ? 1300 : 0)
  }, [running])
  if (!reg) return <Load error={error} />
  const available = reg.models.filter((m) => m.task === task)
  const rows = available
    .filter((m) => batch === 'all' || batch === m.batch)
    .sort((a, b) => b.validation.auc - a.validation.auc)
  const active = available.find((m) => m.active)!,
    selected = reg.models.find((m) => m.id === chosen)
  return (
    <>
      <Title
        title={training ? 'Training lab' : 'Model registry'}
        desc={
          training
            ? 'Compare the seven notebook families on the same chronological rounds.'
            : 'Compare validation evidence and manage active versions for each objective.'
        }
      >
        <Button kind="line" onClick={() => go(training ? 'Model registry' : 'Training lab')}>
          <ChartSpline />
          {training ? 'View registry' : 'New comparison'}
        </Button>
      </Title>
      <TaskSwitch
        task={task}
        change={(v) => {
          select(v)
          filter('all')
        }}
      />
      {training ? (
        <Train {...{ reg, task, refresh }} />
      ) : (
        <Stats
          items={[
            ['Active model', active.key + ' · v' + active.id, active.name],
            ['Validation AUC', num(active.validation.auc, 4), 'Mean of three folds'],
            ['Test AUC', num(active.test.auc, 4), 'Historical replay'],
            ['Inference', num(active.latency, 2) + ' ms', 'Median per patient'],
          ]}
        />
      )}
      <Panel
        className="tablepanel"
        title="Ranked by validation ROC-AUC"
        desc="Select any model for curves, paired precision and recall, the test matrix and version controls."
        aside={
          <Select
            label="Comparison"
            items={[['all', 'All runs'], ...new Set(available.map((m) => m.batch))]}
            value={batch}
            change={filter}
          />
        }
      >
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Version</th>
                <th>ROC-AUC</th>
                <th>
                  Balanced
                  <br />
                  accuracy
                </th>
                <th>Macro F1</th>
                <th>Accuracy</th>
                <th>ms / case</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className="clickable" onClick={() => show(m.id)}>
                  <td>
                    <button className="patientlink">{m.name}</button>
                    <small>
                      {m.key} · {m.inputs}
                    </small>
                  </td>
                  <td>
                    v{m.id}{' '}
                    {m.active ? (
                      <Tag tone="green">Active</Tag>
                    ) : m.rollback ? (
                      <Tag tone="blue">Previous</Tag>
                    ) : null}
                    <small>{m.batch}</small>
                  </td>
                  <td>
                    <b>{num(m.validation.auc, 4)}</b>
                    <Bar value={m.validation.auc} />
                  </td>
                  <td>{pct(m.validation.balanced)}</td>
                  <td>{pct(m.validation.f1)}</td>
                  <td>{pct(m.validation.accuracy)}</td>
                  <td>{num(m.latency, 2)}</td>
                  <td>
                    <ArrowRight size={15} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Note>
        Classification metrics use each model’s validation cutoff that maximizes balanced accuracy.
        Latency is the median of 12 single-row pipeline calls, excluding network and explanation time.
        Activation requires validation AUC ≥ 0.65 and balanced accuracy ≥ 55%.
      </Note>
      {selected && (
        <Detail m={selected} active={active} go={go} refresh={refresh} close={() => show(undefined)} />
      )}
    </>
  )
}
