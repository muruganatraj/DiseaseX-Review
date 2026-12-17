import { useEffect, useState, ReactNode, ButtonHTMLAttributes } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X, LoaderCircle, AlertCircle, RefreshCw, ArrowRight, Info } from 'lucide-react'
import { cva } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
import type { Row, Task } from './types'

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch('/api/v1/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Review': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!r.ok) {
    if (r.status === 401 && path !== 'login') window.dispatchEvent(new Event('expired'))
    const error = await r.json().catch(() => null)
    throw Error(error?.detail || 'Unable to reach the review service.')
  }
  return r.json()
}
export function useData<T>(path: string, rev = 0, interval = 0) {
  const [res, set] = useState<{ path: string; rev?: number; data?: T; error?: string }>({ path: '' })
  useEffect(() => {
    if (!path) return
    let alive = true
    const get = () =>
      api<T>(path)
        .then((data) => {
          if (alive) set({ path, rev, data })
        })
        .catch((e) => {
          if (alive) set({ path, rev, error: e.message })
        })
    get()
    const timer = interval ? setInterval(get, interval) : undefined
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [path, rev, interval])
  // Hide stale controls immediately when the user has changed a case or deployment.
  return res.path === path && res.rev === rev ? res : { path }
}
export const pct = (v: number | null | undefined, d = 1) =>
  v == null ? '—' : (100 * v).toFixed(d) + '%'
export const num = (n: number | null | undefined, d = 3) => (n == null ? '—' : n.toFixed(d))
export const pretty = (s: string) =>
  s
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace('Unknown', 'Unrecorded')
export const time = (v: number) =>
  new Date(v * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
export const day = (s: string) =>
  new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const taskName = (task: Task) => (task === 'alert' ? 'Five-day alert' : 'Any Drug A record')
export const pending = (r: Row) => ['Open', 'Need information', 'In review'].includes(r.status)
export const worklist = (r: Row) => r.split === 'test' || r.split === 'intake'
export const byScore = (a: Row, b: Row) => (a.probability ?? 2) - (b.probability ?? 2) || a.id - b.id
export const route = (r: Row) => (r.owner ? pretty(r.owner) : !r.linked ? 'Missing link' : 'Unassigned')
const btn = cva('btn', {
  variants: { kind: { main: 'primary', line: 'outlineBtn', ghost: 'ghost', danger: 'danger' } },
  defaultVariants: { kind: 'main' },
})
export function Button({
  kind,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'line' | 'ghost' | 'danger' }) {
  return <button className={twMerge(btn({ kind }), className)} {...props} />
}
export function Tag({ children, tone = 'muted' }: { children: ReactNode; tone?: string }) {
  return <span className={'tag ' + tone}>{children}</span>
}
export function Load({ error }: { error?: string }) {
  return (
    <div className="load">
      {error ? (
        <>
          <AlertCircle />
          {error}
          <Button kind="line" onClick={() => location.reload()}>
            <RefreshCw />
            Retry
          </Button>
        </>
      ) : (
        <>
          <LoaderCircle className="animate-spin" />
          Loading…
        </>
      )}
    </div>
  )
}
export function Title({ title, desc, children }: { title: string; desc: string; children?: ReactNode }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <p>{desc}</p>
      </div>
      {children}
    </div>
  )
}
export function Panel({
  title,
  desc,
  children,
  aside,
  className = '',
}: {
  title?: ReactNode
  desc?: ReactNode
  children: ReactNode
  aside?: ReactNode
  className?: string
}) {
  return (
    <section className={'panel ' + className}>
      {title && (
        <div className="panelhead">
          <div>
            <h2>{title}</h2>
            {desc && <p>{desc}</p>}
          </div>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}
export function Note({ children, warm = false }: { children: ReactNode; warm?: boolean }) {
  return (
    <div className={'note ' + (warm ? 'warm' : '')}>
      <Info size={16} />
      <div>{children}</div>
    </div>
  )
}
export function Stats({ items }: { items: [string, ReactNode, ReactNode][] }) {
  return (
    <div className="stats">
      {items.map(([k, v, sub]) => (
        <div key={k}>
          <div className="kicker">{k}</div>
          <strong>{v}</strong>
          <p>{sub}</p>
        </div>
      ))}
    </div>
  )
}
export function Tabs<T extends string>({
  value,
  items,
  change,
}: {
  value: T
  items: readonly T[]
  change: (t: T) => void
}) {
  return (
    <div className="tabs">
      {items.map((t) => (
        <button key={t} aria-pressed={t === value} onClick={() => change(t)}>
          {t}
        </button>
      ))}
    </div>
  )
}
export function Select({
  label,
  value,
  items,
  change,
}: {
  label: string
  value: string
  items: (string | [string, string])[]
  change: (s: string) => void
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {items.map((it) => {
          const [v, t] = typeof it === 'string' ? [it, it] : it
          return (
            <option key={v} value={v}>
              {t}
            </option>
          )
        })}
      </select>
    </label>
  )
}
export function TaskSwitch({ task, change }: { task: Task; change: (t: Task) => void }) {
  return (
    <Tabs
      value={taskName(task)}
      items={['Five-day alert', 'Any Drug A record']}
      change={(t) => change(t === 'Five-day alert' ? 'alert' : 'any')}
    />
  )
}
export function Drawer({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="scrim" />
        <Dialog.Content aria-describedby={undefined} className={'drawer ' + (wide ? 'wide' : '')}>
          <div className="drawerhead">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="iconbtn">
              <X />
            </Dialog.Close>
          </div>
          <div className="stack drawerbody">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Link({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="link" onClick={onClick}>
      {children}
      <ArrowRight size={15} />
    </button>
  )
}
export function Bar({ value, max = 1, color }: { value: number; max?: number; color?: string }) {
  return (
    <span className="bar">
      <i style={{ width: Math.max(0, Math.min(100, (100 * value) / max)) + '%', background: color }} />
    </span>
  )
}
