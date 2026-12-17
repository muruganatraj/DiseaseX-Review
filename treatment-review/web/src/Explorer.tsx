import { useState, useMemo, useEffect } from 'react'
import { hierarchy, tree as layout } from 'd3'
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Search } from 'lucide-react'
import {
  Button,
  Load,
  Note,
  Panel,
  Select,
  Stats,
  Tag,
  TaskSwitch,
  Title,
  num,
  pct,
  pretty,
  taskName,
  useData,
} from './shared'
import type { Registry, Run, Task } from './types'

export type Node = {
  id: number
  value: number
  active: boolean
  n: number
  feature?: number
  cut?: number
  raw?: number | null
  children?: Node[]
}
type Layer = { a: number[]; z: number[]; weights: number[][]; bias: number[]; activation: string }
type Trace = {
  family: string
  names: string[]
  x: number[]
  score: number
  weights: number[]
  bias: number
  logit: number
  layers: Layer[]
  boosted: boolean
  total: number
  tree: Node
  index: number
  steps: number[]
  aggregate: number[]
  base: number
}
const short = (s: string) =>
  pretty(
    s
      .replace('LOCATION_TYPE_', 'Site · ')
      .replace('PHYSICIAN_TYPE_', 'Specialty · ')
      .replace('PATIENT_', '')
      .replace('infrequent_sklearn', 'rare group'),
  )
function Signed({ v, max }: { v: number; max: number }) {
  return (
    <div className="effectbar">
      <i
        style={{
          width: (Math.abs(v) / Math.max(0.000001, max)) * 49 + '%',
          ...(v < 0 ? { right: '50%', background: '#5875ba' } : { left: '50%' }),
        }}
      />
    </div>
  )
}
function Linear({ d }: { d: Trace }) {
  const [basis, set] = useState('Patient contribution')
  const values = d.weights
    .map((w, i) => ({ i, w, x: d.x[i], v: basis === 'Coefficient' ? w : w * d.x[i] }))
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v))
  return (
    <Panel
      title="Logistic regression"
      desc="Each encoded value multiplies its coefficient. Add those products to the intercept, then apply the sigmoid function to get a probability."
      aside={
        <Select
          label="Order by magnitude"
          items={['Patient contribution', 'Coefficient']}
          value={basis}
          change={set}
        />
      }
    >
      <Stats
        items={[
          ['Intercept', num(d.bias), 'Starting log-odds'],
          ['Sum of products', num(d.logit - d.bias), 'Patient contribution'],
          ['Final log-odds', num(d.logit), 'Before sigmoid'],
          ['Probability', pct(d.score, 2), 'After sigmoid'],
        ]}
      />
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Encoded feature</th>
              <th>Value</th>
              <th>Coefficient</th>
              <th>Product</th>
              <th>− &nbsp; {basis} &nbsp; +</th>
            </tr>
          </thead>
          <tbody>
            {values.map(({ i, w, x, v }) => (
              <tr key={i}>
                <td className="wrap">{short(d.names[i])}</td>
                <td>{num(x)}</td>
                <td>{num(w)}</td>
                <td>{num(w * x)}</td>
                <td>
                  <Signed v={v} max={Math.abs(values[0].v)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
function Network({ d }: { d: Trace }) {
  const [choice, pick] = useState([d.layers.length, 0]),
    [all, toggle] = useState(false)
  const [l, j] = choice
  const layers = [d.x, ...d.layers.map((a) => a.a)],
    names = [
      'Inputs',
      ...d.layers.map((a, i) => (a.activation === 'Sigmoid' ? 'Output' : 'Hidden ' + (i + 1))),
    ]
  const label = (n: number, i: number) => (n === 0 ? short(d.names[i]) : names[n] + ' · ' + (i + 1))
  const height = Math.max(...layers.map((a) => a.length)) * 19 + 65
  const px = (n: number) => 170 + n * (440 / (layers.length - 1)),
    py = (n: number, i: number) => 50 + ((height - 75) * (i + 0.5)) / layers[n].length
  const weights = l > 0 ? d.layers[l - 1].weights[j] : d.layers[0].weights.map((w) => w[j])
  const max = Math.max(...weights.map(Math.abs))
  const active = d.layers[l - 1]
  return (
    <>
      <Panel
        title={'Neural network · ' + layers.map((a) => a.length).join(' → ')}
        desc="Select any unit to see its exact weights. Teal connections are positive, blue connections are negative."
        aside={
          <label className="check">
            <input type="checkbox" checked={all} onChange={(e) => toggle(e.target.checked)} />
            All connections
          </label>
        }
      >
        <div className="networkgrid">
          <div className="canvas">
            <svg width="665" height={height} role="group" aria-label="Fitted neural network">
              {d.layers.map((a, k) =>
                a.weights.map((ws, t) =>
                  ws.map((w, i) => {
                    const focus = (k + 1 === l && t === j) || (k === l && i === j)
                    return focus || all ? (
                      <line
                        key={k + '-' + t + '-' + i}
                        x1={px(k)}
                        y1={py(k, i)}
                        x2={px(k + 1)}
                        y2={py(k + 1, t)}
                        stroke={w >= 0 ? '#009884' : '#486ac4'}
                        strokeWidth={focus ? Math.min(4, 0.7 + Math.abs(w) * 2) : 0.6}
                        opacity={focus ? 0.85 : 0.16}
                      />
                    ) : null
                  }),
                ),
              )}
              {layers.map((a, k) => (
                <g key={k}>
                  <text x={px(k)} y="23" textAnchor="middle" fontSize="11" fontWeight="700">
                    {names[k]} ({a.length})
                  </text>
                  {a.map((v, i) => (
                    <g
                      key={i}
                      transform={`translate(${px(k)},${py(k, i)})`}
                      className="node"
                      role="button"
                      tabIndex={0}
                      aria-label={label(k, i)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') pick([k, i])
                      }}
                      onClick={() => pick([k, i])}
                    >
                      <title>
                        {label(k, i)} · {num(v, 5)}
                      </title>
                      {k === 0 && (
                        <>
                          <rect x="-170" width="181" y="-9" height="18" fill="transparent" />
                          <text x="-15" y="3" textAnchor="end" fontSize="10">
                            {label(k, i).slice(0, 27)}
                          </text>
                        </>
                      )}
                      <circle
                        r={k === 0 ? 6.5 : 12}
                        fill={k === l && i === j ? '#ffbd66' : v ? '#138c83' : '#e5efef'}
                        stroke={k === l && i === j ? '#9d510e' : '#147571'}
                      />
                      {k > 0 && (
                        <text
                          textAnchor="middle"
                          fontSize="9"
                          y="3"
                          fill={v && !(k === l && i === j) ? 'white' : '#11343d'}
                        >
                          {i + 1}
                        </text>
                      )}
                    </g>
                  ))}
                </g>
              ))}
            </svg>
          </div>
          <div className="inspect">
            <div className="kicker">Selected unit</div>
            <h2>{label(l, j)}</h2>
            {active ? (
              <>
                <div className="kv">
                  Activation<b>{active.activation}</b>
                </div>
                <div className="kv">
                  Bias<b>{num(active.bias[j], 5)}</b>
                </div>
                <div className="kv">
                  Weighted sum + bias<b>{num(active.z[j], 5)}</b>
                </div>
              </>
            ) : null}
            <div className="kv">
              Value<b>{num(layers[l][j], 6)}</b>
            </div>
            <p>
              {l === 0
                ? 'Outgoing weights'
                : active.activation === 'ReLU'
                  ? 'ReLU replaces negative values with zero.'
                  : 'Sigmoid converts the sum to a probability.'}
            </p>
            <div className="weightlist">
              <table>
                <thead>
                  <tr>
                    <th>{l ? 'From' : 'To'}</th>
                    <th>Weight</th>
                  </tr>
                </thead>
                <tbody>
                  {weights.map((w, i) => (
                    <tr key={i}>
                      <td className="wrap">
                        {label(l ? l - 1 : 1, i)}
                        <Signed v={w} max={max} />
                      </td>
                      <td>{num(w, 5)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Panel>
    </>
  )
}
export function patientPath(root: Node): Node[] {
  const child = root.children?.find((c) => c.active)
  return child ? [root, ...patientPath(child)] : [root]
}
function Trees({ d, change }: { d: Trace; change: (i: number) => void }) {
  const [zoom, scale] = useState(1),
    [focus, pick] = useState<number>(),
    [only, filter] = useState(false)
  const n = d.index,
    total = d.total
  const path = patientPath(d.tree)
  const { nodes, links, min, w, h } = useMemo(() => {
    const group = hierarchy(d.tree, (r) => (only ? r.children?.filter((c) => c.active) : r.children))
    const root = layout<Node>().nodeSize([182, 104])(group)
    const nodes = root.descendants(),
      xs = nodes.map((a) => a.x),
      min = Math.min(...xs) - 94
    return {
      nodes,
      links: root.links(),
      min,
      w: Math.max(...xs) - min + 94,
      h: (root.height + 1) * 104 + 18,
    }
  }, [d.tree, only])
  const node = nodes.find((a) => a.data.id === focus)?.data || path.at(-1)!
  const title = d.boosted ? 'Log-odds update' : total === 1 ? 'Leaf probability' : 'Tree probability'
  const metric = (v: number) => (d.boosted ? num(v, 5) : pct(v, 2))
  const label = (r: Node) => (r.feature == null ? 'Leaf ' + r.id : short(d.names[r.feature]))
  const rule = (r: Node) => (r.feature == null ? metric(r.value) : '≤ ' + num(r.cut, 4))
  return (
    <>
      <Panel
        title={d.boosted ? 'Boosting stages' : total === 1 ? 'Decision tree' : 'Tree ensemble'}
        desc={
          d.boosted
            ? 'Each tree adds a correction to the running log-odds. The sigmoid converts the running total to a probability.'
            : 'Each leaf reports the proportion for Drug A. Forests average all tree probabilities.'
        }
      >
        {total > 1 && (
          <>
            <div className="treecontrols">
              <Button kind="line" aria-label="Previous tree" disabled={!n} onClick={() => change(n - 1)}>
                <ChevronLeft />
              </Button>
              <Select
                label={'Tree of ' + total}
                value={String(n)}
                change={(v) => change(+v)}
                items={d.steps.map((_, i) => [String(i), String(i + 1)])}
              />
              <Button
                kind="line"
                aria-label="Next tree"
                disabled={n === total - 1}
                onClick={() => change(n + 1)}
              >
                <ChevronRight />
              </Button>
              <div className="spark">
                {d.aggregate.map((a, i) => (
                  <button
                    key={i}
                    aria-label={'Tree ' + (i + 1)}
                    title={'Tree ' + (i + 1) + ' · ' + pct(a, 3)}
                    style={{
                      height: Math.max(3, (100 * a) / Math.max(...d.aggregate, 0.0001)) + '%',
                      background: n === i ? '#ef9d40' : i < n ? '#168e82' : '#a2cdc8',
                    }}
                    onClick={() => change(i)}
                  />
                ))}
              </div>
            </div>
            <p className="caption">
              Select any bar to inspect its tree. Height shows the combined probability through that
              tree.
            </p>
          </>
        )}
        <Stats
          items={[
            [title, metric(d.steps[n]), 'Tree ' + (n + 1)],
            [
              'Running estimate',
              pct(d.aggregate[n], 2),
              d.boosted ? 'Initial log-odds ' + num(d.base) : 'Mean through tree ' + (n + 1),
            ],
            ['Final probability', pct(d.score, 2), total + ' tree' + (total === 1 ? '' : 's')],
            ['Patient path', path.length - 1, 'Splits to leaf ' + path.at(-1)!.id],
          ]}
        />
        <div className="treebar">
          <label className="check">
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => {
                filter(e.target.checked)
                pick(undefined)
              }}
            />
            Patient path only
          </label>
          <button
            className="iconbtn"
            aria-label="Zoom out"
            onClick={() => scale(Math.max(0.25, zoom - 0.25))}
          >
            <ZoomOut />
          </button>
          <button className="link" onClick={() => scale(1)}>
            {pct(zoom, 0)}
          </button>
          <button
            className="iconbtn"
            aria-label="Zoom in"
            onClick={() => scale(Math.min(2, zoom + 0.25))}
          >
            <ZoomIn />
          </button>
          <Button kind="line" onClick={() => scale(Math.min(1, 840 / w))}>
            Fit
          </Button>
        </div>
        <div
          className="canvas"
          ref={(el) => {
            if (el && el.dataset.tree !== String(n)) {
              el.dataset.tree = String(n)
              el.scrollLeft = Math.max(0, -min * zoom - el.clientWidth / 2)
            }
          }}
        >
          <svg
            width={w * zoom}
            height={h * zoom}
            viewBox={`${min} -10 ${w} ${h}`}
            aria-label="Tree structure"
          >
            {links.map(({ source: a, target: b }) => (
              <g key={b.data.id}>
                <path
                  d={`M${a.x} ${a.y + 61} V${a.y + 82} H${b.x} V${b.y}`}
                  fill="none"
                  stroke={b.data.active ? '#078779' : '#b6ccce'}
                  strokeWidth={b.data.active ? 2.7 : 1.3}
                />
                <text x={b.x + 6} y={b.y - 7} fontSize={10}>
                  {a.data.children![0] === b.data ? 'Yes' : 'No'}
                </text>
              </g>
            ))}
            {nodes.map(({ x, y, data: r }) => (
              <g
                key={r.id}
                transform={`translate(${x},${y})`}
                className="node"
                role="button"
                tabIndex={0}
                onClick={() => pick(r.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') pick(r.id)
                }}
              >
                <title>
                  {label(r)} {rule(r)}
                </title>
                <rect
                  x="-82"
                  width="164"
                  height="62"
                  rx="8"
                  fill={r.id === node.id ? '#ffefd5' : r.active ? '#dbf6ee' : 'white'}
                  stroke={r.id === node.id ? '#c98629' : r.active ? '#168579' : '#c8dadf'}
                />
                <text textAnchor="middle" fontSize="11">
                  <tspan x="0" y="17" fontWeight="700">
                    {label(r).slice(0, 25)}
                  </tspan>
                  <tspan x="0" y="33">
                    {rule(r)}
                  </tspan>
                  <tspan x="0" y="49" fill="#57737a">
                    #{r.id} · n = {r.n}
                  </tspan>
                </text>
              </g>
            ))}
          </svg>
        </div>
        <div className="chips">
          {path.map((r, i) => (
            <button
              className={'tag ' + (r === node ? 'green' : '')}
              key={r.id}
              onClick={() => pick(r.id)}
            >
              {i ? '→ ' : ''}Node {r.id}
            </button>
          ))}
        </div>
        <Note>
          <b>
            Node {node.id} · {label(node)}
          </b>{' '}
          · {node.n} training samples.{' '}
          {node.feature == null ? (
            title + ' ' + metric(node.value) + '.'
          ) : (
            <>
              Encoded split ≤ {num(node.cut, 6)}
              {node.raw != null
                ? ' (original scale ≤ ' + num(node.raw, 5) + ')'
                : ' (one-hot indicator)'}
              . Patient value {num(d.x[node.feature], 6)}.{' '}
              {node.active
                ? 'The patient follows the ' + (node.children![0].active ? 'Yes' : 'No') + ' branch.'
                : 'Outside this patient’s path.'}
            </>
          )}
        </Note>
      </Panel>
    </>
  )
}
export default function Explorer({ initial }: { initial?: number }) {
  const { data: reg, error } = useData<Registry>('models')
  const [task, choose] = useState<Task>(),
    [mid, set] = useState(initial),
    [index, tree] = useState(0)
  const [pid, patient] = useState(() => sessionStorage.getItem('explorePatient') || '802'),
    [typed, type] = useState(pid)
  useEffect(() => {
    sessionStorage.removeItem('explorePatient')
  }, [])
  const objective = task || reg?.models.find((m) => m.id === initial)?.task || 'alert'
  const choices =
    reg?.models
      .filter((m) => m.task === objective)
      .sort((a, b) => b.validation.auc - a.validation.auc) || []
  const model = choices.find((m) => m.id === mid) || choices.find((m) => m.active)
  const res = useData<Trace>(
    model ? 'models/' + model.id + '/explore?pid=' + encodeURIComponent(pid) + '&tree=' + index : '',
  )
  const d = res.data
  if (!reg || !model) return <Load error={error} />
  return (
    <>
      <Title
        title="Model explorer"
        desc="Inspect the fitted parameters and follow one patient through the actual estimator."
      />
      <Panel>
        <TaskSwitch
          task={objective}
          change={(t) => {
            choose(t)
            set(undefined)
            tree(0)
          }}
        />
        <div className="filters flush">
          <Select
            label="Model version"
            value={String(model.id)}
            change={(s) => {
              set(+s)
              tree(0)
            }}
            items={choices.map((m) => [
              String(m.id),
              m.name + ' · ' + m.key + ' · v' + m.id + (m.active ? ' · Active' : ''),
            ])}
          />
          <form
            className="flexline"
            onSubmit={(e) => {
              e.preventDefault()
              patient(typed)
            }}
          >
            <label>
              Patient ID
              <input
                type="number"
                value={typed}
                required
                min={1}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <Button>
              <Search />
              Trace
            </Button>
          </form>
        </div>
        <div className="chips">
          <Tag tone="green">
            {model.key} · v{model.id}
          </Tag>
          <Tag>
            {model.fields.length} inputs → {model.width} encoded
          </Tag>
          <Tag>{model.inputs}</Tag>
          <b>
            #{pid} &nbsp; {d ? pct(d.score, 3) : '—'}
          </b>
        </div>
      </Panel>
      {res.error ? (
        <Note warm>{res.error}</Note>
      ) : !d ? (
        <Load />
      ) : d.family === 'LR' ? (
        <Linear d={d} />
      ) : d.family === 'NN' ? (
        <Network key={model.id} d={d} />
      ) : (
        <Trees key={model.id} d={d} change={tree} />
      )}
      <p className="caption">
        The {taskName(objective).toLowerCase()} score uses standardized numbers and one-hot categories. A
        value of 1 marks a present category. Rare levels may be pooled.
      </p>
    </>
  )
}
