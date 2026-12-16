import { memo, useEffect, useRef, useState } from 'react'
import {
  Box, ChevronLeft, ChevronRight, Focus, RotateCcw, TriangleAlert, ZoomIn, ZoomOut,
} from 'lucide-react'
import { formatReading } from '../telemetry/model.js'
import SectionLink from './SectionLink.jsx'

const cameraButtons = [
  ['left', 'Orbit left', ChevronLeft],
  ['right', 'Orbit right', ChevronRight],
  ['in', 'Zoom in', ZoomIn],
  ['out', 'Zoom out', ZoomOut],
  ['reset', 'Reset camera', RotateCcw],
]

function useCaseViewer(reading, readingSource) {
  const mount = useRef(null)
  const viewer = useRef(null)
  const input = useRef(null)
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    const next = { reading, readingSource }
    input.current = next
    viewer.current?.setTelemetry(next)
  }, [reading, readingSource])

  useEffect(() => {
    let cancelled = false
    const stage = mount.current
    import('../twin/caseViewer.js').then(({ createCaseViewer }) => {
      if (cancelled) return
      const instance = createCaseViewer(stage, setStatus)
      viewer.current = instance
      if (input.current) instance?.setTelemetry(input.current)
    }).catch(() => {
      if (!cancelled) setStatus('fallback')
    })
    return () => {
      cancelled = true
      viewer.current?.dispose()
      viewer.current = null
    }
  }, [])

  return { mount, status, command: (action) => viewer.current?.cameraCommand(action) }
}

function CaseFallback({ lidOpen }) {
  return (
    <div className="case-fallback" data-open={lidOpen === true} aria-hidden="true">
      <div className="fallback-lid"><span /></div>
      <div className="fallback-body">
        <span className="fallback-latch" />
        <span className="fallback-grip" />
        <span className="fallback-latch" />
      </div>
    </div>
  )
}

export default memo(function CargoWorkspace({ reading, state, alerts }) {
  const lidOpen = reading?.lid ?? null
  const pitch = reading?.pitch ?? null
  const roll = reading?.roll ?? null
  const origin = state === 'simulation' ? 'demo' : reading?.test === true ? 'virtual' : 'device'
  const readingSource = JSON.stringify([origin, reading?.device, reading?.bootId])
  const { mount, status, command } = useCaseViewer(reading, readingSource)
  const modeText = status === 'loading' ? 'Loading 3D view' : status === 'fallback' ? '2D fallback · WebGL unavailable' : '3D digital twin'
  const readingLabel = state === 'historical' ? 'Historical packet' : state === 'simulation' ? 'Local demo' : state === 'live' ? 'Current reading' : state === 'stale' ? 'Stale reading' : reading ? 'Last known reading' : 'Reference view'

  return (
    <section className="panel workspace" aria-labelledby="workspace-title">
      <header className="panel-header">
        <div className="panel-heading"><Box size={17} aria-hidden="true" /><h2 id="workspace-title">Transport case</h2></div>
        <span className="technical">{readingLabel}</span>
      </header>
      <div className="viewport" data-renderer={status}>
        <div className="twin-surface" ref={mount} />
        {status !== 'ready' && <CaseFallback lidOpen={lidOpen} />}
        <div className="view-tools">
          <span className="view-mode" role="status"><Focus size={13} aria-hidden="true" />{modeText}</span>
          {status === 'ready' && (
            <div className="camera-buttons" role="group" aria-label="Camera controls">
              {cameraButtons.map(([action, label, Icon]) => (
                <button className="icon-button" key={action} type="button" onClick={() => command(action)}
                  aria-label={label} title={label}><Icon size={16} aria-hidden="true" /></button>
              ))}
            </div>
          )}
        </div>
      </div>
      <footer className="panel-footer twin-readout">
        <span>Lid <strong className={lidOpen ? 'text-alert' : ''}>{lidOpen === null ? 'Unavailable' : lidOpen ? 'Open' : 'Closed'}</strong></span>
        <span>Total inclination <strong>{formatReading(reading?.tilt, '°')}</strong></span>
        <span>{pitch !== null && roll !== null
          ? <><span>Pitch <strong>{formatReading(pitch, '°')}</strong></span><span>Roll <strong>{formatReading(roll, '°')}</strong></span></>
          : 'Pitch and roll unavailable'}</span>
      </footer>
      {alerts.length > 0 && (
        <div className="twin-warnings">
          <div className="twin-warning-header">
            <TriangleAlert size={16} aria-hidden="true" />
            <h3>{state === 'live' ? 'Active conditions' : state === 'stale' ? 'Conditions at last receipt' : 'Conditions in displayed reading'}</h3>
            {state !== 'historical' && <SectionLink to="incidents">Incident timeline</SectionLink>}
          </div>
          <ul aria-label="Case warnings">
            {alerts.map(({ type, title, detail }) => (
              <li key={type} data-condition={type}>{title}<strong>{detail}</strong></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
})
