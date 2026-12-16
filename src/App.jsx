import { BrowserRouter, Link, MemoryRouter, NavLink, Route, Routes } from 'react-router-dom'
import { Activity, Archive, ArrowLeft, Box, FileText, Gauge, Radio, Settings, Truck } from 'lucide-react'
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
  { path: '/shipments', title: 'Shipments', Icon: Truck, description: 'Shipment records and device assignments are planned for Phase 3.' },
  { path: '/telemetry', title: 'Telemetry', Icon: Activity, Page: TelemetryPage },
  { path: '/black-box', title: 'Black Box', Icon: Archive, Page: BlackBoxPage },
  { path: '/reports', title: 'Reports', Icon: FileText, Page: ReportsPage },
  { path: '/settings', title: 'Settings', Icon: Settings, description: 'Device and alert configuration are planned for Phase 5. The collector URL is configured in the environment.' },
]

const deviceLabels = {
  live: 'Device · Recent packet', stale: 'Device status unknown · stale packet',
  empty: 'No device packet',
  unverified: 'Device receipt time unverified', simulation: 'Local demo readings',
}

function Sidebar() {
  return (
    <aside className="sidebar">
      <Link className="brand" to="/">
        <span className="brand-icon"><Box size={21} aria-hidden="true" /></span>
        <span>CargoGuard<small>CARGO INTEGRITY</small></span>
      </Link>
      <nav aria-label="Primary navigation">
        <span className="nav-label technical">WORKSPACE</span>
        {pages.map(({ path, Icon, title, description }) => (
          <NavLink end key={path} to={path} className="nav-link">
            <Icon size={17} aria-hidden="true" /><span>{title}</span>
            {description && <small>Planned</small>}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-footer"><span className="phase-mark" /> SIP PROJECT <span>PHASE 2</span></div>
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
        <div>
          <span className="technical page-kicker">SHIPMENT CONDITION MONITORING</span>
          <h1>Command Center</h1>
        </div>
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
      <div className={'feed-strip state-' + state} role="status">
        <Radio size={17} aria-hidden="true" />
        <strong>{deviceLabel}</strong>
        {feed.message && <span className="feed-note">{feed.message}</span>}
        <span className="feed-source technical">{feed.source === 'demo' ? 'LOCAL DEMO' : reading?.test === true ? 'SIP COLLECTOR · VIRTUAL HARDWARE' : 'SIP COLLECTOR'}</span>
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

function PlannedPage({ title, description, Icon }) {
  return (
    <>
      <div className="page-heading">
        <div><span className="technical page-kicker">{description ? 'PLANNED SECTION' : 'CARGOGUARD'}</span><h1>{title}</h1></div>
      </div>
      <section className="panel planned-page">
        <Icon size={27} aria-hidden="true" />
        <p>{description ?? 'This page could not be found.'}</p>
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
          <span className="technical top-label"><span>OPERATIONS</span><span className="top-slash">/</span>CARGOGUARD</span>
          <span className={'top-status state-' + state}><span className="status-dot" />{apiLabels[state]}</span>
        </header>
        <main id="main" tabIndex={-1} className="main-content">
          <Suspense fallback={<p role="status">Loading workspace…</p>}>
            <Routes>
              <Route path="/" element={<CommandCenter feed={feed} />} />
              {pages.slice(1).map(({ Page, ...page }) => <Route key={page.path} path={page.path}
                element={Page ? <Page history={feed.history} /> : <PlannedPage {...page} />} />)}
              <Route path="*" element={<PlannedPage title="Page unavailable" Icon={Box} />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  )
}

export default function App() {
  const Router = import.meta.env.SIP_EMBED ? MemoryRouter : BrowserRouter
  return <Router><Shell /></Router>
}
