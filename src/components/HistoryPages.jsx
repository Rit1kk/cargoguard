import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Search } from 'lucide-react'
import { groupHistory, historyIncidents, HISTORY_LIMIT, packetsCsv, packetSource, summarizeSession } from '../telemetry/history.js'
import { activeConditions, formatReading, formatTime, observedAt, packetKey } from '../telemetry/model.js'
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
      <span className="technical page-kicker">SIP COLLECTOR HISTORY</span>
      <h1>{title}</h1>
      <p className="history-note">{history.packets.length} / {HISTORY_LIMIT} packets · {history.persistent ? 'Saved in this browser' : 'Kept for this visit'} · IST</p>
    </div>
  </div>
}

function GroupSelector({ label, groups, value, onChange }) {
  return <label className="history-field">{label}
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
  return <section className="history-inspection" aria-label="Historical packet">
    <div className="page-heading">
      <div>
        <h2 ref={heading} tabIndex={-1}>Historical packet</h2>
        <p className="history-note">{formatTime(observedAt(reading))} · {packetSource(reading)}
          {reading.sequence != null && ' · Packet ' + reading.sequence}</p>
      </div>
      <button className="button" type="button" onClick={onClose}>Close inspection</button>
    </div>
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
  const [period, setPeriod] = useState(0)
  const [selected, inspect] = useState(null)
  const group = groups.find(({ id }) => id === device) ?? groups[0]
  const packets = useMemo(() => {
    if (!group) return EMPTY
    const end = Math.max(...group.packets.map(observedAt))
    return period ? group.packets.filter((packet) => observedAt(packet) >= end - period * 60000) : group.packets
  }, [group, period])
  const metric = metrics.find(([key]) => key === field)
  const available = packets.filter((packet) => Number.isFinite(packet[field])).length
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
          <label className="history-field">Window from last packet
            <select value={period} onChange={(event) => { setPeriod(Number(event.target.value)); inspect(null) }}>
              {windows.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
        </div>
        {available > 0 ? <Suspense fallback={<p className="history-empty">Loading chart…</p>}>
          <HistoryChart packets={packets} metric={metric} selectionKey={JSON.stringify([group.id, field, period])} onInspect={inspect} />
        </Suspense> : <p className="history-empty">{metric[1]} is unavailable in this window.</p>}
        <div className="panel-footer">
          <span>{available} of {packets.length} packets report {metric[1].toLowerCase()}.</span>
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
    <section className="panel">
      <div className="history-toolbar">
        <label className="history-field"><span><Search size={14} aria-hidden="true" /> Search incidents</span>
          <input type="search" value={search} placeholder="Device, incident, or date" onChange={(event) => { setSearch(event.target.value); setLimit(STEP) }} />
        </label>
        <label className="history-field">Incident type
          <select value={activeKind} onChange={(event) => { setKind(event.target.value); setLimit(STEP) }}>
            <option value="">All incidents</option>
            {kinds.map(([type, title]) => <option key={type} value={type}>{title}</option>)}
          </select>
        </label>
      </div>
      {filtered.length ? <ol className="history-list">
        {filtered.slice(0, limit).map((incident) => {
          const { packet, type, title, detail } = incident
          return <li key={packetKey(packet) + type}>
            <time dateTime={new Date(observedAt(packet)).toISOString()}>{formatTime(observedAt(packet))}</time>
            <div><strong>{title}</strong><span>{packet.device ?? 'Unknown device'} · {packetSource(packet)} · {detail}</span></div>
            <button type="button" className="button" onClick={() => inspect(incident)}>Inspect packet</button>
          </li>
        })}
      </ol> : <p className="history-empty">{incidents.length ? 'No incidents match the filters.' : 'No incidents observed in the retained packets.'}</p>}
      <div className="panel-footer">
        <span>{Math.min(limit, filtered.length)} of {filtered.length} observed incidents</span>
        {filtered.length > limit && <button className="button" type="button" onClick={() => setLimit(limit + STEP)}>Show more</button>}
      </div>
    </section>
    <PacketInspection reading={selected?.packet} incident={selected} onClose={() => inspect(null)} />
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
  return range ? range.map((value) => formatReading(value, unit)).join(' to ') : 'Unavailable'
}

export const ReportsPage = memo(function ReportsPage({ history }) {
  const groups = useMemo(() => groupHistory(history.packets, true).map((group) => ({
    ...group, label: group.label + ' · ' + (group.bootId ?? 'Legacy packets'),
  })), [history.packets])
  const [session, setSession] = useState('')
  const group = groups.find(({ id }) => id === session) ?? groups[0]
  const summary = useMemo(() => group && summarizeSession(group.packets), [group])
  return <>
    <HistoryHeading title="Reports" history={history} />
    {!summary ? <Empty>Session reports appear when timestamped collector packets are available.</Empty> : <section className="panel">
      <div className="history-toolbar">
        <GroupSelector label="Observed session" groups={groups} value={group.id} onChange={setSession} />
        <SessionExport key={group.id} packets={group.packets} />
      </div>
      <dl className="report-summary">
        <div><dt>First observed packet</dt><dd>{formatTime(summary.first)}</dd></div>
        <div><dt>Last observed packet</dt><dd>{formatTime(summary.last)}</dd></div>
        <div><dt>Recorded packets</dt><dd>{summary.count}</dd></div>
        <div><dt>Observed incidents</dt><dd>{summary.incidents}</dd></div>
        <div><dt>Temperature range</dt><dd>{formatRange(summary.temperature, '°C')}</dd></div>
        <div><dt>Humidity range</dt><dd>{formatRange(summary.humidity, '%')}</dd></div>
        <div><dt>Packets with motion readings</dt><dd>{summary.motionCount || 'Motion unavailable'}</dd></div>
      </dl>
      <div className="panel-footer">Summary covers retained packets. {group.bootId ? 'Collection gaps may exist.' : 'Legacy packets have no boot ID and may span restarts.'} CSV timestamps are UTC.</div>
    </section>}
  </>
})
