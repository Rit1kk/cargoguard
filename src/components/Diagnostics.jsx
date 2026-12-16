import { memo, useState } from 'react'
import { apiLabels, formatTime } from '../telemetry/model.js'

const Payload = memo(function Payload({ value }) {
  return <pre>{value == null ? 'No accepted payload' : JSON.stringify(value, null, 2)}</pre>
})

export default function Diagnostics({ feed, deviceLabel }) {
  const [open, setOpen] = useState(false)
  const demo = feed.source === 'demo'
  const packet = feed.data?.latest
  return (
    <details className="panel diagnostics" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Telemetry diagnostics</summary>
      {open && <div className="diagnostic-content">
        <dl className="sensor-details">
          <div><dt>API connectivity</dt><dd>{demo ? 'Paused for local demo' : apiLabels[feed.phase]}</dd></div>
          <div><dt>Device connectivity</dt><dd>{deviceLabel}</dd></div>
          <div><dt>Last successful fetch</dt><dd>{formatTime(feed.lastSuccessAt)}</dd></div>
          <div><dt>{demo ? 'Demo packet time' : 'Last received packet'}</dt><dd>{formatTime(feed.data?.latest?.receivedAt)}</dd></div>
          {packet?.bootId && <div><dt>Boot session</dt><dd>{packet.bootId}</dd></div>}
          {packet?.sequence != null && <div><dt>Packet sequence</dt><dd>{packet.sequence}</dd></div>}
          {packet?.uptimeMs != null && <div><dt>Uptime at capture</dt><dd>{Math.floor(packet.uptimeMs / 1000)} s</dd></div>}
          {packet?.sampledAt != null && <div><dt>Device sample time</dt><dd>{formatTime(packet.sampledAt)}</dd></div>}
          {packet?.event && <div><dt>Packet event</dt><dd>{packet.event}</dd></div>}
          {packet?.dropped != null && <div><dt>Events dropped this boot</dt><dd>{packet.dropped}</dd></div>}
          {packet?.countSaved != null && <div><dt>Shock count storage</dt><dd>{packet.countSaved ? 'Saved' : 'Unconfirmed'}</dd></div>}
          <div><dt>Last successful response latency</dt><dd>{feed.latencyMs == null ? '—' : feed.latencyMs + ' ms'}</dd></div>
        </dl>
        <div className="diagnostic-payload">
          <h3>{demo ? 'Local demo payload' : 'Latest accepted payload'}</h3>
          <Payload value={feed.data?.latestPayload} />
        </div>
      </div>}
    </details>
  )
}
