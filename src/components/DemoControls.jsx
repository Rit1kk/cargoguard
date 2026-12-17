const sliders = [
  { field: 'pitch', label: 'Case tilt', min: -90, max: 90, step: 1, unit: '°' },
  { field: 'temperature', label: 'Temperature', min: -20, max: 65, step: 0.1, unit: '°C' },
  { field: 'humidity', label: 'Humidity', min: 0, max: 100, step: 0.1, unit: '%' },
]

export default function DemoControls({ reading, update }) {
  return <section className="panel demo-controls" aria-labelledby="demo-controls-title">
    <header className="panel-header">
      <div className="panel-heading"><h2 id="demo-controls-title">Local Demo controls</h2></div>
      <span className="context-label">Simulated readings</span>
    </header>
    <div className="demo-inputs">
      <div className="actions">
        <button className="button" type="button" onClick={() => update({ lid: !reading.lid })}>{reading.lid ? 'Close lid' : 'Open lid'}</button>
        <button className="button" type="button" onClick={() => update({ shock: true })}>Simulate shock</button>
      </div>
      {sliders.map(({ field, label, min, max, step, unit }) => <label className="demo-slider" key={field}>
        <span>{label} <output>{reading[field]} {unit}</output></span>
        <input type="range" aria-label={label} value={reading[field]} min={min} max={max} step={step}
          onChange={(event) => update({ [field]: Number(event.target.value) })} />
      </label>)}
    </div>
  </section>
}
