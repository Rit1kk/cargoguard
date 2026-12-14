import { useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { Activity, Archive, ArrowLeft, Box, FileText, FlaskConical, Gauge, Radio, Settings, Truck } from 'lucide-react'
import CargoWorkspace from './components/CargoWorkspace.jsx'
import { IncidentTimeline, RefreshButton, SensorInspector } from './components/TelemetryPanels.jsx'
import { activeConditions, feedLabels, feedStatus, getIncidents, getLatestShock } from './telemetry/model.js'
import { useTelemetry } from './telemetry/useTelemetry.js'
import './App.css'

const pages = [
  { path: '/', title: 'Command Center', Icon: Gauge },
  { path: '/shipments', title: 'Shipments', Icon: Truck, description: 'Shipment records and device assignments are planned for Phase 3.' },
  { path: '/telemetry', title: 'Telemetry', Icon: Activity, description: 'Historical charts and device comparisons are planned for Phase 3. Current readings are available in the Command Center.' },
  { path: '/black-box', title: 'Black Box', Icon: Archive, description: 'Persistent device history and incident replay are planned for Phase 4.' },
  { path: '/reports', title: 'Reports', Icon: FileText, description: 'Shipment summaries and report exports are planned for Phase 5.' },
  { path: '/settings', title: 'Settings', Icon: Settings, description: 'Device and alert configuration are planned for Phase 5. The collector URL is configured in the environment.' },
]

const feedNotes = {
  loading: 'Contacting the SIP Collector.',
  live: 'Polling the SIP Collector every 15 seconds.',
  empty: 'The collector responded without any readings.',
  offline: 'The browser is offline.',
  error: 'The collector request failed.',
  setup: 'Set VITE_SIP_COLLECTOR_URL to connect the SIP Collector.',
  stale: 'The latest collector receipt is at least 90 seconds old.',
  unverified: 'The latest reading has no reliable collector receipt time.',
  simulation: 'Recorded values and incidents on this screen are simulated.',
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

function CommandCenter({ feed, simulating, changeMode }) {
  const state = feedStatus(feed)
  const reading = feed.data?.latest
  const readings = feed.data?.readings ?? []
  const conditions = activeConditions(reading)
  const shock = getLatestShock(readings, reading)
  const alerts = shock ? [...conditions, shock] : conditions
  const incidents = getIncidents(readings, reading)
  const retained = reading && ['offline', 'error', 'loading'].includes(state)

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="technical page-kicker">SHIPMENT CONDITION MONITORING</span>
          <h1>Command Center</h1>
        </div>
        <div className="actions">
          <button type="button" className="button mode-button" onClick={changeMode} aria-pressed={simulating}>
            <FlaskConical size={15} aria-hidden="true" /> Simulation
          </button>
          <RefreshButton refresh={feed.refresh} loading={state === 'loading'} disabled={simulating || state === 'setup'} />
        </div>
      </div>
      <div className={'feed-strip state-' + state} role="status">
        <Radio size={17} aria-hidden="true" />
        <strong>{feedLabels[state]}</strong>
        <span className="feed-note">{feed.message ?? feedNotes[state]}{retained ? ' Showing the last received reading.' : ''}</span>
        <span className="feed-source technical">{simulating ? 'LOCAL SIMULATION' : 'SIP COLLECTOR'}</span>
      </div>
      <div className="work-grid">
        <CargoWorkspace reading={reading} state={state} alerts={alerts} />
        <SensorInspector reading={reading} state={state} alerts={alerts} />
      </div>
      <IncidentTimeline incidents={incidents} reading={reading} state={state} />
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
  const [simulating, setSimulating] = useState(false)
  const feed = useTelemetry(simulating)
  const state = feedStatus(feed)

  function changeMode() {
    if (!simulating) feed.startSimulation()
    setSimulating(!simulating)
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <Sidebar />
      <div className="shell-content">
        <header className="top-bar">
          <span className="technical top-label"><span>OPERATIONS</span><span className="top-slash">/</span>CARGOGUARD</span>
          <span className={'top-status state-' + state}><span className="status-dot" />{feedLabels[state]}</span>
        </header>
        <main id="main" tabIndex={-1} className="main-content">
          <Routes>
            <Route path="/" element={<CommandCenter feed={feed} simulating={simulating} changeMode={changeMode} />} />
            {pages.slice(1).map((page) => <Route key={page.path} path={page.path} element={<PlannedPage {...page} />} />)}
            <Route path="*" element={<PlannedPage title="Page unavailable" Icon={Box} />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

export default function App() {
  return <BrowserRouter><Shell /></BrowserRouter>
}
