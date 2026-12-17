import { useEffect, useState, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/manrope'
import './style.css'
import {
  Activity,
  ArrowRight,
  Bell,
  Boxes,
  BrainCircuit,
  ChartNoAxesCombined,
  ChevronRight,
  ClipboardList,
  FlaskConical,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Microscope,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  UsersRound,
  X,
  CheckCircle2,
  LucideIcon,
} from 'lucide-react'
import { api, Button, Load, Tag, useData, worklist, pending } from './shared'
import type { Nav, Page, User, Work } from './types'
import { Overview, List } from './Worklist'
import { Patient, Simulator } from './Patient'
const Models = lazy(() => import('./Models'))
const Explorer = lazy(() => import('./Explorer'))
const Operations = lazy(() => import('./Operations'))
const navigation: [string, [Page, LucideIcon][]][] = [
  [
    'Workspace',
    [
      ['Overview', LayoutDashboard],
      ['Review queue', ClipboardList],
      ['Patients', UsersRound],
      ['Simulator', FlaskConical],
    ],
  ],
  [
    'Intelligence',
    [
      ['Review capacity', SlidersHorizontal],
      ['Model registry', Boxes],
      ['Training lab', ChartNoAxesCombined],
      ['Model explorer', BrainCircuit],
      ['Monitoring', Activity],
    ],
  ],
  [
    'Administration',
    [
      ['Audit history', History],
      ['Access', ShieldCheck],
    ],
  ],
]
function Brand() {
  return (
    <div className="brand">
      <img src="/signal.svg" width="35" height="35" alt="" />
      Signal
    </div>
  )
}
function Login({ enter }: { enter: (u: User) => void }) {
  const { data } = useData<{ demo: boolean }>('config')
  const [name, setName] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function login(n: string, p: string) {
    setError('')
    setBusy(true)
    try {
      enter(await api<User>('login', { name: n, password: p }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <section className="intro">
        <Brand />
        <div className="story">
          <div className="eyebrow">DISEASE X &nbsp; / &nbsp; DRUG A</div>
          <h1>
            Find patients who
            <br />
            may need <em>review.</em>
          </h1>
          <p>See why a case surfaced, check the patient history and coordinate a clinician review.</p>
        </div>
        <svg className="wave" viewBox="0 0 700 340" aria-hidden="true">
          {Array.from({ length: 29 }, (_, i) => (
            <path
              key={i}
              fill="none"
              stroke={i % 6 ? '#60e7cf' : '#c3f9ee'}
              strokeOpacity={i % 6 ? 0.27 : 0.65}
              strokeWidth="1.3"
              d={`M -20 ${130 + i * 6} C 150 ${315 - i * 10} 210 ${80 + i * 10} 356 158 S 545 ${23 + i * 10} 730 ${70 + i * 4}`}
            />
          ))}
          {[7, 18, 37].map((r) => (
            <circle
              key={r}
              cx="356"
              cy="158"
              r={r}
              stroke="#8dffe7"
              fill={r === 7 ? '#adffdf' : 'transparent'}
              opacity={r === 37 ? 0.35 : 1}
            />
          ))}
        </svg>
        <small>Decision support &nbsp;·&nbsp; Clinical judgment required</small>
      </section>
      <section className="signin">
        <div>
          <div className="kicker">Treatment review workspace</div>
          <h1>Sign in</h1>
          <p>Use your team or physician account.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              login(name, password)
            }}
            className="stack"
          >
            <label>
              Username
              <input
                required
                autoComplete="username"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy}>
              Sign in <ArrowRight />
            </Button>
          </form>
          {data?.demo && (
            <>
              <div className="divider">Local demo</div>
              {[
                ['team', 'Drug A team', 'Full workspace and model controls'],
                ['avery', 'Physician', 'Dr. Avery’s assigned cases'],
              ].map(([n, label, hint]) => (
                <button
                  disabled={busy}
                  className="persona"
                  key={n}
                  onClick={() => login(n, n + '-demo')}
                >
                  {n === 'team' ? <Microscope /> : <Stethoscope />}
                  <span>
                    <b>{label}</b>
                    <small>{hint}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              <small>Historical replay with simulated assignments. Use exercise data only.</small>
            </>
          )}
        </div>
      </section>
    </main>
  )
}
function Workspace({ user, exit }: { user: User; exit: () => void }) {
  const [page, setPage] = useState<Page>('Overview'),
    [rev, bump] = useState(0),
    [pid, select] = useState<number>(),
    [model, setModel] = useState<number>(),
    [mobile, setMobile] = useState(false),
    [message, toast] = useState('')
  const admin = user.role === 'admin'
  const { data, error } = useData<Work>('patients', rev, 60000)
  const { data: drift } = useData<{ alerts: string[]; ack?: string }>(admin ? 'monitor' : '', rev, 60000)
  const { data: incoming } = useData<{ alerts: string[]; ack?: string }>(
    admin ? 'monitor?source=intake' : '',
    rev,
    60000,
  )
  const urgent = [drift, incoming].some((s) => s?.alerts.length && !s.ack)
  const refresh = (msg?: string) => {
    bump((v) => v + 1)
    if (msg) toast(msg)
  }
  useEffect(() => {
    const t = setTimeout(() => toast(''), 4000)
    return () => clearTimeout(t)
  }, [message])
  const go: Nav = (p, m) => {
    select(undefined)
    setMobile(false)
    setPage(p)
    setModel(m)
    window.scrollTo(0, 0)
  }
  const waiting = data?.rows.filter((r) => r.flag && pending(r) && worklist(r)).length
  return (
    <div className="shell">
      {mobile && <button className="shade" aria-label="Close menu" onClick={() => setMobile(false)} />}
      <aside className={'sidebar ' + (mobile ? 'show' : '')}>
        <Brand />
        <div className="product">
          <span className="cross">+</span>Drug A <span> / </span>Disease X
        </div>
        <nav>
          {navigation.slice(0, admin ? 3 : 1).map(([section, links]) => (
            <div key={section}>
              <div className="navlabel">{section}</div>
              {links.map(([p, Icon]) => (
                <button key={p} aria-current={p === page ? 'page' : undefined} onClick={() => go(p)}>
                  <Icon />
                  {p}
                  {p === 'Review queue' && <b>{waiting}</b>}
                  {p === 'Monitoring' && urgent && <i />}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="who">
          <div className="avatar">{admin ? 'DA' : user.label.slice(4, 6).toUpperCase()}</div>
          <span>
            {user.label}
            <small>{admin ? 'Administrator' : 'Physician'}</small>
          </span>
          <button
            aria-label="Sign out"
            onClick={async () => {
              await api('logout', {})
              exit()
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <button className="hamburger iconbtn" aria-label="Menu" onClick={() => setMobile(!mobile)}>
            {mobile ? <X /> : <Menu />}
          </button>
          <span className="crumb">
            Signal <ChevronRight size={15} />
          </span>
          <b>{page}</b>
          <div className="actions">
            <Tag tone="blue">Historical replay · Jun 2022</Tag>
            <button
              className="iconbtn"
              title="Refresh workspace"
              aria-label="Refresh workspace"
              onClick={() => refresh('Refreshing workspace')}
            >
              <RefreshCw />
            </button>
            {admin && (
              <button
                className="iconbtn"
                aria-label="Monitoring alerts"
                onClick={() => go('Monitoring')}
              >
                <Bell />
                {urgent && <i />}
              </button>
            )}
          </div>
        </header>
        <main className="content stack">
          <Suspense fallback={<Load />}>
            {!data ? (
              <Load error={error} />
            ) : page === 'Overview' ? (
              <Overview {...{ data, admin, go, open: select }} />
            ) : page === 'Review queue' || page === 'Patients' ? (
              <List key={page} {...{ data, admin, open: select }} queue={page === 'Review queue'} />
            ) : page === 'Simulator' ? (
              <Simulator {...{ admin, open: select, refresh }} />
            ) : !admin ? null : page === 'Model explorer' ? (
              <Explorer initial={model} />
            ) : page === 'Training lab' || page === 'Model registry' ? (
              <Models
                key={page}
                {...{ go, refresh, rev }}
                initial={model}
                training={page === 'Training lab'}
              />
            ) : (
              <Operations key={page} {...{ go, page, data, open: select, rev, refresh }} />
            )}
          </Suspense>
        </main>
        <footer>
          Signal &nbsp; / &nbsp; Review support only · No prescriptions or external messages are sent.
        </footer>
      </div>
      {pid != null && (
        <Patient key={pid} {...{ pid, admin, refresh, go }} close={() => select(undefined)} />
      )}
      {message && (
        <div role="status" className="toast">
          <CheckCircle2 size={18} />
          {message}
        </div>
      )}
    </div>
  )
}
function App() {
  const [user, set] = useState<User | null>(),
    [fail, error] = useState('')
  useEffect(() => {
    const expire = () => set(null)
    window.addEventListener('expired', expire)
    api<User | null>('session')
      .then(set)
      .catch((e) => {
        if (!e.message.includes('sign in')) error(e.message)
      })
    return () => window.removeEventListener('expired', expire)
  }, [])
  return user === undefined ? (
    <Load error={fail} />
  ) : user ? (
    <Workspace user={user} exit={() => set(null)} />
  ) : (
    <Login enter={set} />
  )
}
createRoot(document.getElementById('root')!).render(<App />)
