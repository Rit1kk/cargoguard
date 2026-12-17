import { BrowserRouter, Link, MemoryRouter, NavLink, Route, Routes } from 'react-router-dom'
import { useLocation } from 'react-router-dom'
import { Activity, Archive, ArrowLeft, Box, FileText, Gauge } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import CargoWorkspace from './components/CargoWorkspace.jsx'
import DemoControls from './components/DemoControls.jsx'
import { IncidentTimeline, ReceiptAge, RefreshButton, SensorInspector } from './components/TelemetryPanels.jsx'
import Diagnostics from './components/Diagnostics.jsx'
import SectionLink from './components/SectionLink.jsx'
import { apiLabels, packetStatus } from './telemetry/model.js'
import { loadShipments, saveShipments } from './telemetry/shipments.js'
import { collectorEndpoint, useTelemetry } from './telemetry/useTelemetry.js'
import './App.css'

const TelemetryPage = lazy(() => import('./components/HistoryPages.jsx').then((page) => ({ default: page.TelemetryPage })))
const BlackBoxPage = lazy(() => import('./components/HistoryPages.jsx').then((page) => ({ default: page.BlackBoxPage })))
const ReportsPage = lazy(() => import('./components/HistoryPages.jsx').then((page) => ({ default: page.ReportsPage })))
const shipmentKey = 'cargoguard:shipments:v1:' + (collectorEndpoint ?? 'sip-default')

const pages = [
  { path: '/', title: 'Command Center', Icon: Gauge },
  { path: '/telemetry', title: 'Telemetry', Icon: Activity, Page: TelemetryPage },
  { path: '/black-box', title: 'Black Box', Icon: Archive, Page: BlackBoxPage },
  { path: '/reports', title: 'Reports', Icon: FileText, Page: ReportsPage },
]

const deviceLabels = {
  live: 'Recent packet', stale: 'Last known reading', retained: 'Last known reading', empty: 'Awaiting device packet',
  unverified: 'Packet time unverified', simulation: 'Simulated readings',
}

function ApiStatus({ phase }) {
  return <span className={'top-status state-' + phase} role="status"><span className="status-dot" aria-hidden="true" />
    {phase === 'simulation' ? 'Live API paused' : apiLabels[phase]}
  </span>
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
  const deviceLabel = deviceLabels[state]
  const observed = reading?.sampledAt ?? reading?.receivedAt

  return (
    <>
      <div className="page-heading">
        <h1>Command Center</h1>
        <div className="actions">
          <label className="source-selector">
            <select aria-label="Data source" value={feed.source} onChange={(event) => feed.selectSource(event.target.value)}>
              <option value="live">Live API</option>
              <option value="demo">Local Demo</option>
            </select>
          </label>
          <RefreshButton refresh={feed.refresh} loading={feed.phase === 'loading'} disabled={feed.source === 'demo' || feed.phase === 'limited'} />
        </div>
      </div>
      <div className={'feed-strip state-' + state}>
        <div className="feed-device">
          <strong className="device-state" role="status"><span className="status-dot" aria-hidden="true" />{deviceLabel}</strong>
          {observed != null && state !== 'simulation' && state !== 'unverified' && <ReceiptAge timestamp={observed} />}
          {feed.source !== 'demo' && reading?.test === true && <span className="feed-note">Virtual hardware</span>}
        </div>
        <ApiStatus phase={feed.phase} />
        {feed.message && <p className="feed-note feed-message">{feed.message}</p>}
      </div>
      {state === 'simulation' && reading && <DemoControls reading={reading} update={feed.updateDemo} />}
      <div className="work-grid command-grid">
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
  const { pathname } = useLocation()
  const [shipments, setShipments] = useState(() => loadShipments(shipmentKey))
  const activeShipment = shipments.rows.find(({ endedAt }) => endedAt == null)

  function startShipment(details) {
    if (activeShipment || feed.source !== 'live') return null
    const startedAt = Date.now()
    const id = 'shipment-' + startedAt + '-' + shipments.rows.length
    setShipments(saveShipments(shipmentKey, [{ ...details, id, startedAt, endedAt: null }, ...shipments.rows]))
    return id
  }

  function endShipment() {
    if (!activeShipment) return
    const endedAt = Math.max(Date.now(), activeShipment.startedAt)
    setShipments(saveShipments(shipmentKey, shipments.rows.map((row) =>
      row.id === activeShipment.id ? { ...row, endedAt } : row)))
  }

  return (
    <div className="shell">
      <SectionLink className="skip-link" to="main">Skip to content</SectionLink>
      <Sidebar />
      <div className="shell-content">
        {pathname !== '/' && <header className="top-bar"><ApiStatus phase={feed.phase} /></header>}
        <main id="main" tabIndex={-1} className="main-content">
          <Suspense fallback={<p role="status">Loading workspace…</p>}>
            <Routes>
              <Route path="/" element={<CommandCenter feed={feed} />} />
              {pages.slice(1).map(({ Page, path }) => <Route key={path} path={path} element={path === '/reports'
                ? <Page history={feed.history} source={feed.source} now={feed.now} shipments={shipments}
                  activeShipment={activeShipment} startShipment={startShipment} endShipment={endShipment} />
                : <Page history={feed.history} />} />)}
              <Route path="*" element={<MissingPage />} />
            </Routes>
          </Suspense>
        </main>
        <footer className="app-footer">
          <div className="footer-team">
            <span className="team-pill">Resurrection</span>
            <ul aria-label="Team members">
              <li>Ritik Baghel <span>— BTCB25O1106</span></li>
              <li>Vinay Gaur <span>— BTCB25O1144</span></li>
              <li>Yash Gupta <span>— BTCB25O1150</span></li>
            </ul>
          </div>
          <span className="footer-credit">Developed by <a href="https://github.com/Rit1kk/cargoguard" target="_blank" rel="noopener noreferrer">Ritik Baghel</a></span>
        </footer>
      </div>
    </div>
  )
}

export default function App() {
  const Router = import.meta.env.SIP_EMBED ? MemoryRouter : BrowserRouter
  return <Router><Shell /></Router>
}
