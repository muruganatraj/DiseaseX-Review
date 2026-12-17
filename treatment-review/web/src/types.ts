export type User = { name: string; label: string; role: 'admin' | 'physician'; enabled: boolean }
export type Task = 'alert' | 'any'
export type Row = {
  id: number
  age: number
  gender: string
  date: string
  split: string
  validation: boolean
  linked: boolean
  setting: string
  specialty: string
  state: string
  insurance: string
  warning: string
  risk: string[]
  probability: number | null
  any: number
  flag: boolean
  version: number
  owner: string | null
  status: string
  revision: number
}
export type Work = {
  rows: Row[]
  threshold: number
  active: Record<Task, { key: string; id: number; auc: number }>
}
export type Snapshot = {
  age: number
  gender: string
  setting: string
  specialty: string
  linked_clinician: boolean
  order_known_at_diagnosis: boolean
  previous_drug_a: boolean
  onset_days: number | null
  events: { days: number; code: string }[]
}
export type Explanation = {
  base: number
  effects: Record<string, number>
  groups: Record<string, string[]>
  values: Record<string, string | number>
}
export type Prediction = {
  risk: string[]
  screened: boolean
  reasons: string[]
  flagged: boolean
  threshold: number
  warning: string
  route: string
  versions: Record<Task, number>
  models: Record<
    Task,
    { version: number; algorithm: string; probability: number; cut: number; explanation: Explanation }
  >
}
export type Log = {
  id: number
  event: string
  detail: string
  time: number
  actor: string
  version: number | null
  patient: number | null
}
export type Detail = {
  row: Row
  snapshot: Snapshot
  prediction: Prediction
  history: Log[]
  outcome: null | { any?: number; alert: boolean | number | null; first?: string }
}
export type Metrics = {
  auc: number
  precision: number
  recall: number
  precision_no: number
  recall_no: number
  balanced: number
  accuracy: number
  f1: number
  matrix: number[]
  n: number
  ap: number
  brier: number
}
export type Run = {
  id: number
  task: Task
  key: string
  name: string
  batch: string
  inputs: string
  active: boolean
  rollback: boolean
  issues: string[]
  threshold: number
  cut: number
  seed: number
  train_n: number
  width: number
  fit_ms: number
  latency: number
  batch_us: number
  fields: string[]
  params: Record<string, unknown>
  sha: string
  dataset: string
  code: string
  created: number
  validation: Metrics
  test: Metrics
  series: number[]
  series_title: string
  curves: Record<string, number[][]>
  folds: { day: number; training: number; validation: number; train_auc: number; auc: number }[]
}
export type Registry = {
  models: Run[]
  families: Record<string, string>
  jobs: {
    id: number
    state: string
    done: number
    config: { families: string[]; task: Task }
    created: number
  }[]
}
export type Page =
  | 'Overview'
  | 'Review queue'
  | 'Patients'
  | 'Simulator'
  | 'Review capacity'
  | 'Model registry'
  | 'Training lab'
  | 'Model explorer'
  | 'Monitoring'
  | 'Audit history'
  | 'Access'
export type Nav = (page: Page, model?: number) => void
export type Open = (id: number) => void
export type Refresh = (message?: string) => void
