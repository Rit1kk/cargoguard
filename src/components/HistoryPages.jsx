import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Printer, Search } from 'lucide-react'
import { groupHistory, historyIncidents, HISTORY_LIMIT, packetsCsv, packetSource, summarizeSession } from '../telemetry/history.js'
import { activeConditions, formatReading, formatTime, observedAt, packetKey } from '../telemetry/model.js'
import { summarizeShipment } from '../telemetry/shipments.js'
import CargoWorkspace from './CargoWorkspace.jsx'
import { SensorInspector } from './TelemetryPanels.jsx'
import './HistoryPages.css'

const HistoryChart = lazy(() => import('./HistoryChart.jsx'))
const EMPTY = []
const STEP = 30
const metrics = [
  ['temperature', 'Temperature', '°C'], ['humidity', 'Humidity', '%'],
  ['acceleration', 'Acceleration', 'g'], ['tilt', 'Total tilt', '°'],
  ['pitch', 'Pitch', '°'], ['roll', 'Roll', '°'],
]
const windows = [[15, 'Last 15 minutes'], [60, 'Last hour'], [0, 'All retained packets']]

function HistoryHeading({ title, history }) {
  return <div className="page-heading">
    <div>
      <h1>{title}</h1>
      <p className="history-note">{history.packets.length} retained packets · {history.persistent ? 'Saved in this browser' : 'Kept for this visit'}</p>
    </div>
  </div>
}

function GroupSelector({ label, groups, value, onChange }) {
  return <label className="history-field history-group">{label}
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      {groups.map((group) => <option key={group.id} value={group.id}>{group.label}</option>)}
    </select>
  </label>
}

function Empty({ children }) {
  return <p className="panel history-empty">{children}</p>
}

function PacketInspection({ reading, incident, onClose }) {
  const heading = useRef(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'nearest' })
  }, [reading])
  if (!reading) return null
  const alerts = activeConditions(reading)
  if (incident?.type === 'shock') alerts.push(incident)
  return <section className="history-inspection" aria-label="Historical replay">
    <div className="page-heading">
      <div>
        <h2 ref={heading} tabIndex={-1}>Historical replay</h2>
        <p className="history-note">{reading.device ?? 'Unknown device'} · {packetSource(reading)}<br />{formatTime(observedAt(reading))}
          {reading.sequence != null && ' · Packet ' + reading.sequence}</p>
      </div>
      <button className="button" type="button" onClick={onClose}>Close replay</button>
    </div>
    {incident && <div className="replay-event"><strong>{incident.title}</strong><span>{incident.detail}</span></div>}
    <div className="work-grid">
      <CargoWorkspace reading={reading} state="historical" alerts={alerts} />
      <SensorInspector reading={reading} state="historical" alerts={alerts} />
    </div>
  </section>
}

export const TelemetryPage = memo(function TelemetryPage({ history }) {
  const groups = useMemo(() => groupHistory(history.packets), [history.packets])
  const [device, setDevice] = useState('')
  const [field, setField] = useState('temperature')
  const [period, setPeriod] = useState(15)
  const [selected, inspect] = useState(null)
  const group = groups.find(({ id }) => id === device) ?? groups[0]
  const packets = useMemo(() => {
    if (!group) return EMPTY
    const end = Math.max(...group.packets.map(observedAt))
    return period ? group.packets.filter((packet) => observedAt(packet) >= end - period * 60000) : group.packets
  }, [group, period])
  const metric = metrics.find(([key]) => key === field)
  const values = packets.map((packet) => packet[field]).filter(Number.isFinite)
  const available = values.length
  const climateStats = available > 1 && (field === 'temperature' || field === 'humidity') ? [
    ['Min', Math.min(...values)], ['Max', Math.max(...values)], ['Mean', values.reduce((sum, value) => sum + value, 0) / available],
  ] : []
  return <>
    <HistoryHeading title="Telemetry" history={history} />
    {!group ? <Empty>Historical graphs appear when the collector returns timestamped packets.</Empty> : <>
      <section className="panel">
        <div className="history-toolbar">
          <GroupSelector label="Device" groups={groups} value={group.id} onChange={(value) => { setDevice(value); inspect(null) }} />
          <label className="history-field">Sensor
            <select value={field} onChange={(event) => setField(event.target.value)}>
              {metrics.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label className="history-field">Time range
            <select value={period} onChange={(event) => { setPeriod(Number(event.target.value)); inspect(null) }}>
              {windows.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
        </div>
        <div className="chart-heading" data-sensor={field}>
          <div><h2>{metric[1]} <span>({metric[2]})</span></h2><p>Packet time (IST) · Range ends at the latest recorded packet</p></div>
          {climateStats.length > 0 && <dl className="chart-stats" aria-label="Selected time range statistics">
            {climateStats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{formatReading(value, metric[2])}</dd></div>)}
          </dl>}
        </div>
        {available > 0 ? <Suspense fallback={<p className="history-empty">Loading chart…</p>}>
          <HistoryChart packets={packets} metric={metric} selectionKey={JSON.stringify([group.id, field, period])} onInspect={inspect} />
        </Suspense> : <p className="history-empty">{metric[1]} is unavailable in this window.</p>}
        <div className="panel-footer">
          <span>{available} of {packets.length} packets report {metric[1].toLowerCase()}.{available > 0 && ' Gaps indicate missing or interrupted readings.'}</span>
          <button className="button" type="button" onClick={() => inspect(packets[0])}>Inspect latest in window</button>
        </div>
      </section>
      <PacketInspection reading={selected} onClose={() => inspect(null)} />
    </>}
  </>
})

export const BlackBoxPage = memo(function BlackBoxPage({ history }) {
  const incidents = useMemo(() => historyIncidents(history.packets), [history.packets])
  const kinds = useMemo(() => [...new Map(incidents.map(({ type, title }) => [type, type === 'shock' ? 'Shock' : title]))], [incidents])
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [limit, setLimit] = useState(STEP)
  const [selected, inspect] = useState(null)
  const selectedKey = selected && packetKey(selected.packet) + selected.type
  const term = search.trim().toLowerCase()
  const activeKind = kinds.some(([type]) => type === kind) ? kind : ''
  const filtered = useMemo(() => incidents.filter((incident) => {
    const { packet, type, title, detail } = incident
    return (!activeKind || type === activeKind) &&
      (!term || [packet.device, packet.bootId, packetSource(packet), title, detail, formatTime(observedAt(packet))]
        .some((value) => value?.toLowerCase().includes(term)))
  }), [incidents, activeKind, term])
  return <>
    <HistoryHeading title="Black Box" history={history} />
    <div className="investigation" data-active={selected != null}>
      <section className="panel">
        <div className="history-toolbar">
          <label className="history-field"><span><Search size={14} aria-hidden="true" /> Search incidents</span>
            <input type="search" value={search} placeholder="Device or event" onChange={(event) => { setSearch(event.target.value); setLimit(STEP) }} />
          </label>
          <label className="history-field">Incident type
            <select value={activeKind} onChange={(event) => { setKind(event.target.value); setLimit(STEP) }}>
              <option value="">All incidents</option>
              {kinds.map(([type, title]) => <option key={type} value={type}>{title}</option>)}
            </select>
          </label>
        </div>
        <div className="history-list-heading"><h2>Incident log</h2><span>Newest first · IST</span></div>
        {filtered.length ? <ol className="history-list">
          {filtered.slice(0, limit).map((incident) => {
            const { packet, type, title, detail } = incident
            const key = packetKey(packet) + type
            return <li key={key} data-selected={selectedKey === key}>
              <button type="button" aria-pressed={selectedKey === key} className="incident-entry" onClick={() => inspect(incident)}>
                <time dateTime={new Date(observedAt(packet)).toISOString()}>{formatTime(observedAt(packet))}</time>
                <span className="incident-event"><strong>{title}</strong><span>{packet.device ?? 'Unknown device'} · {packetSource(packet)}</span></span>
                <span className="incident-detail">{detail}</span>
              </button>
            </li>
          })}
        </ol> : <p className="history-empty">{incidents.length ? 'No incidents match the filters.' : 'No incidents observed in the retained packets.'}</p>}
        <div className="panel-footer">
          <span>{Math.min(limit, filtered.length)} of {filtered.length} observed incidents</span>
          {filtered.length > limit && <button className="button" type="button" onClick={() => setLimit(limit + STEP)}>Show more</button>}
        </div>
      </section>
      <PacketInspection reading={selected?.packet} incident={selected} onClose={() => inspect(null)} />
    </div>
  </>
})

function downloadCsv(packets) {
  const url = URL.createObjectURL(new Blob([packetsCsv(packets)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'cargoguard-session-' + new Date().toISOString().slice(0, 10) + '.csv'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function SessionExport({ packets }) {
  const [csv, setCsv] = useState(null)
  const field = useRef(null)
  return <>
    <button className="button" type="button" onClick={() => import.meta.env.SIP_EMBED ? setCsv(packetsCsv(packets)) : downloadCsv(packets)}>
      <Download size={16} aria-hidden="true" /> Export session CSV
    </button>
    {csv && <div className="history-csv">
      <label htmlFor="session-csv">Session CSV · Copy to a .csv file</label>
      <textarea ref={field} id="session-csv" readOnly rows={5} value={csv} />
      <button className="button" type="button" onClick={() => { field.current.focus(); field.current.select() }}>Select CSV</button>
    </div>}
  </>
}

function formatRange(range, unit) {
  if (!range) return '—'
  return range[0] === range[1] ? formatReading(range[0], unit) : range.map((value) => formatReading(value, unit)).join(' to ')
}

const monitored = [
  ['Temperature', (packet) => Number.isFinite(packet.temperature)],
  ['Humidity', (packet) => Number.isFinite(packet.humidity)],
  ['Lid state', (packet) => typeof packet.lid === 'boolean'],
  ['Acceleration', (packet) => Number.isFinite(packet.acceleration)],
  ['Total inclination', (packet) => Number.isFinite(packet.tilt)],
  ['Pitch and roll', (packet) => Number.isFinite(packet.pitch) && Number.isFinite(packet.roll)],
  ['Shock count', (packet) => Number.isFinite(packet.shocks)],
]

function ReportCoverage({ packets }) {
  return <section className="report-section">
    <h3>Monitoring coverage</h3>
    <p>Packets containing each measurement</p>
    <dl className="report-coverage">
      {monitored.map(([label, reports]) => {
        const count = packets.filter(reports).length
        return <div key={label}><dt>{label}</dt><dd>{count ? count + ' of ' + packets.length : 'Unavailable'}</dd></div>
      })}
    </dl>
  </section>
}

const shipmentFields = [['cargo', 'Cargo name'], ['origin', 'Origin'], ['destination', 'Destination']]

function ShipmentMonitoring({ active, source, persistent, onStart, onEnd }) {
  const canStart = source === 'live'
  function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const details = Object.fromEntries(shipmentFields.map(([key]) => [key, String(form.get(key)).trim()]))
    if (Object.values(details).every(Boolean)) onStart(details)
  }
  return <section className="panel shipment-monitor" aria-labelledby="shipment-monitor-title">
    <header className="panel-header"><div className="panel-heading"><h2 id="shipment-monitor-title">Shipment monitoring</h2></div></header>
    {active ? <div className="shipment-active">
      <div><strong>{active.cargo}</strong><p>{active.origin} → {active.destination} · Started {formatTime(active.startedAt)}</p></div>
      <button className="button" type="button" onClick={onEnd}>End monitoring</button>
    </div> : <form className="history-toolbar" onSubmit={submit}>
      {shipmentFields.map(([key, label]) => <label className="history-field" key={key}>{label}
        <input name={key} type="text" required maxLength={100} pattern=".*\S.*" disabled={!canStart} />
      </label>)}
      <button className="button" type="submit" disabled={!canStart}>Start monitoring</button>
    </form>}
    {(!canStart || !persistent) && <div className="panel-footer">
      {!canStart && <span>{active ? 'Live polling is paused during Local Demo.' : 'Switch to Live API to start shipment monitoring.'}</span>}
      {!persistent && <span>Browser storage is unavailable. Shipment sessions are kept for this visit.</span>}
    </div>}
  </section>
}

function formatDuration(millis) {
  const seconds = Math.floor(millis / 1000)
  const parts = [
    [Math.floor(seconds / 86400), 'd'], [Math.floor(seconds / 3600) % 24, 'h'],
    [Math.floor(seconds / 60) % 60, 'min'], [seconds % 60, 's'],
  ].filter(([value]) => value > 0)
  return parts.length ? parts.slice(0, 2).map(([value, unit]) => value + ' ' + unit).join(' ') : '< 1 s'
}

function ShipmentInspection({ shipment, inspection }) {
  const observations = inspection.observations
  return <>
    <header className="report-header">
      <h2>Shipment inspection summary</h2>
      <p>{shipment.cargo} · {shipment.origin} → {shipment.destination}</p>
    </header>
    <section className="report-section">
      <h3>Monitoring window</h3>
      <dl className="report-facts">
        <div><dt>Started</dt><dd>{formatTime(shipment.startedAt)}</dd></div>
        <div><dt>Ended</dt><dd>{shipment.endedAt == null ? 'In progress' : formatTime(shipment.endedAt)}</dd></div>
        <div><dt>Duration</dt><dd>{formatDuration(inspection.duration)}</dd></div>
        <div><dt>Retained packets</dt><dd>{inspection.packets.length}</dd></div>
      </dl>
      <p>Duration measures the selected monitoring window. Retained collector packets exclude virtual hardware and may contain gaps. Missing data leaves cargo condition unknown.</p>
    </section>
    <section className="report-section">
      <h3>Observed incidents and excursions</h3>
      <dl className="report-facts">
        <div><dt>Shock detections</dt><dd>{inspection.shockObserved ? inspection.shockDetections : 'Unavailable'}</dd></div>
        <div><dt>Lid openings</dt><dd>{inspection.lidObserved ? inspection.lidOpenings : 'Unavailable'}</dd></div>
        <div><dt>Temperature at or above 30 °C</dt><dd>{observations?.temperature ? inspection.excursions.temperature + ' packets' : 'Unavailable'}</dd></div>
        <div><dt>Humidity at or above 75%</dt><dd>{observations?.humidity ? inspection.excursions.humidity + ' packets' : 'Unavailable'}</dd></div>
      </dl>
      <p>Shock detections count packets with a new shock or acceleration alert once. Lid openings require a recorded opening or a transition from closed to open.</p>
    </section>
    <section className="report-section">
      <h3>Environmental ranges</h3>
      <dl className="report-facts">
        <div><dt>Temperature</dt><dd>{formatRange(observations?.temperature, '°C')}</dd></div>
        <div><dt>Humidity</dt><dd>{formatRange(observations?.humidity, '%')}</dd></div>
      </dl>
    </section>
    <ReportCoverage packets={inspection.packets} />
  </>
}

export const ReportsPage = memo(function ReportsPage({ history, source, now, shipments, activeShipment, startShipment, endShipment }) {
  const collectorGroups = useMemo(() => groupHistory(history.packets, true).map((group) => ({
    ...group, label: group.label + ' · ' + (group.bootId ?? 'Legacy packets'),
  })), [history.packets])
  const [session, setSession] = useState('')
  const groups = [...shipments.rows.map((shipment) => ({
    id: shipment.id, shipment, label: shipment.cargo + ' · ' + formatTime(shipment.startedAt),
  })), ...collectorGroups]
  const group = groups.find(({ id }) => id === session) ?? groups[0]
  const shipment = group?.shipment
  const inspection = useMemo(() => shipment && summarizeShipment(shipment, history.packets, now), [shipment, history.packets, now])
  const summary = useMemo(() => group?.packets && summarizeSession(group.packets), [group])
  const packets = inspection?.packets ?? group?.packets
  return <>
    <HistoryHeading title="Reports" history={history} />
    <ShipmentMonitoring active={activeShipment} source={source} persistent={shipments.persistent}
      onStart={(details) => { const id = startShipment(details); if (id) setSession(id) }} onEnd={endShipment} />
    {!group ? <Empty>Session reports appear after shipment monitoring starts or timestamped collector packets arrive.</Empty> : <section className="panel report-sheet">
      <div className="history-toolbar">
        <GroupSelector label="Report session" groups={groups} value={group.id} onChange={setSession} />
        {packets.length > 0 && <SessionExport key={group.id} packets={packets} />}
        {!import.meta.env.SIP_EMBED && <button className="button" type="button" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Print report</button>}
      </div>
      {shipment ? <ShipmentInspection shipment={shipment} inspection={inspection} /> : <>
      <header className="report-header">
        <h2>Session condition report</h2>
        <p>{group.label}</p>
      </header>
      <section className="report-section">
        <h3>Observed recording period</h3>
        <dl className="report-facts">
          <div><dt>First packet</dt><dd>{formatTime(summary.first)}</dd></div>
          <div><dt>Last packet</dt><dd>{formatTime(summary.last)}</dd></div>
          <div><dt>Recorded packets</dt><dd>{summary.count}</dd></div>
          <div><dt>Observed incidents</dt><dd>{summary.incidents}</dd></div>
        </dl>
        <p>Recording period spans the first and last retained packets. Uptime is unverified. {group.bootId ? 'Collection gaps may exist.' : 'Legacy packets can span restarts.'}</p>
      </section>
      <section className="report-section">
        <h3>Environmental ranges</h3>
        <dl className="report-facts">
          <div><dt>Temperature</dt><dd>{formatRange(summary.temperature, '°C')}</dd></div>
          <div><dt>Humidity</dt><dd>{formatRange(summary.humidity, '%')}</dd></div>
        </dl>
      </section>
      <ReportCoverage packets={group.packets} />
      </>}
      <div className="panel-footer">Up to {HISTORY_LIMIT.toLocaleString('en-IN')} collector packets are retained locally. CSV timestamps are UTC.</div>
    </section>}
  </>
})
