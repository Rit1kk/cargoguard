import { BrowserRouter, Link, MemoryRouter, NavLink, Route, Routes } from 'react-router-dom'
import { Activity, Archive, ArrowLeft, Box, FileText, Gauge } from 'lucide-react'
import { lazy, Suspense } from 'react'
import CargoWorkspace from './components/CargoWorkspace.jsx'
import { IncidentTimeline, RefreshButton, SensorInspector } from './components/TelemetryPanels.jsx'
import Diagnostics from './components/Diagnostics.jsx'
import SectionLink from './components/SectionLink.jsx'
import { apiLabels, packetStatus } from './telemetry/model.js'
import { useTelemetry } from './telemetry/useTelemetry.js'
import './App.css'

const TelemetryPage = lazy(() => import('./components/HistoryPages.jsx').then((page) => ({ default: page.TelemetryPage })))
const BlackBoxPage = lazy(() => import('./components/HistoryPages.jsx').then((page) => ({ default: page.BlackBoxPage })))
const ReportsPage = lazy(() => import('./components/HistoryPages.jsx').then((page) => ({ default: page.ReportsPage })))

const pages = [
  { path: '/', title: 'Command Center', Icon: Gauge },
  { path: '/telemetry', title: 'Telemetry', Icon: Activity, Page: TelemetryPage },
  { path: '/black-box', title: 'Black Box', Icon: Archive, Page: BlackBoxPage },
  { path: '/reports', title: 'Reports', Icon: FileText, Page: ReportsPage },
]

const deviceLabels = {
  live: 'Recent packet', stale: 'Stale packet', empty: 'Awaiting device packet',
  unverified: 'Packet time unverified', simulation: 'Simulated readings',
}

function Sidebar() {
  return (
    <aside className="sidebar">
      <Link className="brand" to="/">
        <span className="brand-icon"><Box size={21} aria-hidden="true" /></span>
        <span>CargoGuard</span>
      </Link>
      <nav aria-label="Primary navigation">
        {pages.map(({ path, Icon, title }) => (
          <NavLink end key={path} to={path} className="nav-link">
            <Icon size={17} aria-hidden="true" /><span>{title}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  )
}

function CommandCenter({ feed }) {
  const reading = feed.data?.latest
  const freshness = packetStatus(reading, feed.now)
  let state = freshness
  if (feed.source === 'demo') state = 'simulation'
  else if (feed.phase !== 'ready' && freshness === 'live') state = 'retained'
  const { alerts, incidents } = feed
  const deviceLabel = deviceLabels[feed.source === 'demo' ? 'simulation' : freshness]

  return (
    <>
      <div className="page-heading">
        <h1>Command Center</h1>
        <div className="actions">
          <label className="source-selector">
            <span>Data source</span>
            <select value={feed.source} onChange={(event) => feed.selectSource(event.target.value)}>
              <option value="live">Live API</option>
              <option value="demo">Local Demo</option>
            </select>
          </label>
          <RefreshButton refresh={feed.refresh} loading={feed.phase === 'loading'} disabled={feed.source === 'demo' || feed.phase === 'limited'} />
        </div>
      </div>
      <div className={'feed-strip state-' + (feed.source === 'demo' ? 'simulation' : freshness)} role="status">
        <strong className="device-state"><span className="status-dot" aria-hidden="true" />{deviceLabel}</strong>
        {feed.message && <span className="feed-note">{feed.message}</span>}
        <span className="feed-source">{feed.source === 'demo' ? 'Local Demo' : reading?.test === true ? 'SIP Collector · Virtual hardware' : 'SIP Collector'}</span>
      </div>
      <div className="work-grid">
        <CargoWorkspace reading={reading} state={state} alerts={alerts} />
        <SensorInspector reading={reading} state={state} alerts={alerts} />
      </div>
      <IncidentTimeline incidents={incidents} reading={reading} state={state} />
      <Diagnostics feed={feed} deviceLabel={deviceLabel} />
    </>
  )
}

function MissingPage() {
  return (
    <>
      <div className="page-heading">
        <h1>Page unavailable</h1>
      </div>
      <section className="panel planned-page">
        <p>This page could not be found.</p>
        <Link className="button" to="/"><ArrowLeft size={16} aria-hidden="true" /> Command Center</Link>
      </section>
    </>
  )
}

function Shell() {
  const feed = useTelemetry()
  const state = feed.phase

  return (
    <div className="shell">
      <SectionLink className="skip-link" to="main">Skip to content</SectionLink>
      <Sidebar />
      <div className="shell-content">
        <header className="top-bar">
          <span className={'top-status state-' + state} role="status"><span className="status-dot" aria-hidden="true" />
            {state === 'simulation' ? 'Live API paused' : apiLabels[state]}
          </span>
        </header>
        <main id="main" tabIndex={-1} className="main-content">
          <Suspense fallback={<p role="status">Loading workspace…</p>}>
            <Routes>
              <Route path="/" element={<CommandCenter feed={feed} />} />
              {pages.slice(1).map(({ Page, path }) => <Route key={path} path={path} element={<Page history={feed.history} />} />)}
              <Route path="*" element={<MissingPage />} />
            </Routes>
          </Suspense>
        </main>
        <footer className="app-footer">
          <span>Ritik Baghel (BTCB25O1106)</span>
          <span>Vinay Gaur (BTCB25O1144)</span>
          <span>Yash Gupta (BTCB25O1150)</span>
        </footer>
      </div>
    </div>
  )
}

export default function App() {
  const Router = import.meta.env.SIP_EMBED ? MemoryRouter : BrowserRouter
  return <Router><Shell /></Router>
}
