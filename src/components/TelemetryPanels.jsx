import { memo, useEffect, useState } from 'react'
import { Activity, Droplets, Gauge, History, Info, Radio, RotateCw, Thermometer, TriangleAlert } from 'lucide-react'
import { formatReading, formatTime, packetAge } from '../telemetry/model.js'

const sensors = [
  { key: 'temperature', name: 'Temperature', unit: '°C', Icon: Thermometer },
  { key: 'humidity', name: 'Humidity', unit: '%', Icon: Droplets },
  { key: 'acceleration', name: 'Acceleration', unit: 'g', digits: 2, Icon: Activity },
  { key: 'tilt', name: 'Inclination', unit: '°', Icon: Gauge },
]

function firmwareTest(value) {
  if (typeof value === 'boolean') return value ? 'Virtual hardware' : 'No'
  return value ?? '—'
}

export function ReceiptAge({ timestamp }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className="receipt-age" title={formatTime(timestamp)}>· {packetAge(timestamp, now).replace(/^Last received /, '')}</span>
}

export const SensorInspector = memo(function SensorInspector({ reading, state, alerts }) {
  const active = new Set(alerts.map(({ type }) => type))
  const timestamp = reading?.receivedAt
  const snapshot = reading && !['live', 'simulation'].includes(state)
  const statusColor = active.has('status') ? 'text-alert' : state === 'live' && /^secure$/i.test(reading?.status ?? '') ? 'text-secure' : undefined

  return (
    <section className="panel inspector" aria-labelledby="inspector-title">
      <header className="panel-header">
        <div className="panel-heading"><Activity size={20} /><h2 id="inspector-title">Sensor readings</h2></div>
      </header>
      <div className="device-summary">
        <div><span>Device</span><strong>{reading?.device ?? '—'}</strong></div>
        <Radio size={19} aria-hidden="true" />
      </div>
      <div className="metrics">
        {sensors.map(({ key, name, unit, digits, Icon }) => (
          <div className={'metric' + (active.has(key) ? ' metric-alert' : '')} data-sensor={key} key={key}>
            <span className="metric-icon"><Icon size={22} aria-hidden="true" /></span>
            <div className="metric-reading">
              <span className="metric-label">{name}</span>
              <strong className={reading?.[key] == null ? 'missing-value' : undefined}>{formatReading(reading?.[key], unit, digits)}</strong>
              {active.has(key) && <span className="metric-flag">Threshold reached</span>}
            </div>
          </div>
        ))}
      </div>
      <dl className="sensor-details">
        <div><dt>Lid</dt><dd className={active.has('lid') ? 'text-alert' : ''}>{reading?.lid == null ? '—' : reading.lid ? 'Open' : 'Closed'}</dd></div>
        <div><dt>Shock count</dt><dd className={active.has('shock') ? 'text-alert' : ''}>{reading?.shocks ?? '—'}</dd></div>
        <div><dt>{snapshot ? 'Last reported status' : 'Firmware status'}</dt><dd className={statusColor}>{reading?.status ?? '—'}</dd></div>
        {reading?.test != null && reading.test !== false &&
          <div><dt>Source</dt><dd>{state === 'simulation' ? 'Local demo' : firmwareTest(reading.test)}</dd></div>}
      </dl>
      {reading && [reading.acceleration, reading.tilt, reading.pitch, reading.roll].every((value) => value == null) &&
        <p className="sensor-note"><Info size={15} aria-hidden="true" />{reading.imuAvailable === false && state !== 'historical' && reading.test !== true
          ? 'ADXL345 motion readings unavailable.' : 'This packet has no motion readings.'}</p>}
      <footer className="panel-footer sensor-footer">
        <span>{state === 'historical' ? 'Historical receipt' : state === 'simulation' ? 'Simulated receipt' : snapshot ? 'Last known receipt' : 'Collector receipt'}</span>
        <time dateTime={timestamp == null ? undefined : new Date(timestamp).toISOString()} title={formatTime(timestamp)}>{formatTime(timestamp)}</time>
      </footer>
    </section>
  )
})

export const IncidentTimeline = memo(function IncidentTimeline({ incidents, reading, state }) {
  return (
    <section className="panel timeline" id="incidents" tabIndex={-1} aria-labelledby="incidents-title">
      <header className="panel-header">
        <div className="panel-heading"><History size={20} /><h2 id="incidents-title">Recent incidents</h2></div>
        {state === 'simulation' && <span className="context-label">Simulated history</span>}
      </header>
      {incidents.length ? (
        <ol className="incident-list">
          {incidents.map(({ type, title, detail, receivedAt, sampledAt, test }, index) => (
            <li key={[type, receivedAt, index].join('-')}>
              <time dateTime={(sampledAt ?? receivedAt) == null ? undefined : new Date(sampledAt ?? receivedAt).toISOString()} title={sampledAt != null ? 'Device sample time' : 'Collector receipt time'}>{formatTime(sampledAt ?? receivedAt)}</time>
              <TriangleAlert size={15} aria-hidden="true" />
              <strong>{title}</strong>
              <span>{detail}{state !== 'simulation' && test === true ? ' · Virtual hardware' : ''}</span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="timeline-empty">
          <History size={19} aria-hidden="true" />
          <div>
            <strong>{reading ? 'No incidents in the available readings' : 'No incident history available'}</strong>
            <p>{reading ? 'The timeline covers recent readings for the displayed device.' : 'Incidents appear here after the collector returns device readings.'}</p>
          </div>
        </div>
      )}
      <details className="thresholds">
        <summary>Alert rules</summary>
        <p>Temperature ≥ 30 °C, humidity ≥ 75%, acceleration ≥ 2 g, total tilt ≥ 30°, lid opening, a rising shock count, or an explicit firmware warning or fault. Thresholds are provisional and apply to the last 150 available readings for the feed. An already-active condition is recorded when first observed.</p>
      </details>
    </section>
  )
})

export function RefreshButton({ refresh, loading, disabled }) {
  return (
    <button type="button" className="button" onClick={refresh} disabled={loading || disabled}>
      <RotateCw size={15} aria-hidden="true" /> {loading ? 'Refreshing…' : 'Refresh'}
    </button>
  )
}
