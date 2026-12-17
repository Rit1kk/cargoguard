import { parseCollector } from './model.js'

export function getSimulation(now) {
  const items = [
    { temperature: 23.7, humidity: 56.2, acceleration: 1.02, tilt: 5.2, lid_open: false, shock_count: 0, status: 'normal' },
    { temperature: 24.0, humidity: 57.5, acceleration: 2.56, tilt: 32.6, lid_open: true, shock_count: 1, status: 'warning' },
    { temperature: 24.3, humidity: 58.4, acceleration: 1.04, tilt: 8.4, lid_open: false, shock_count: 1, status: 'normal' },
  ].map((data, index) => ({
    receivedAt: new Date(now - (2 - index) * 60000).toISOString(),
    data: { ...data, pitch: data.tilt, roll: 0, device_id: 'DEMO-01', test: true,
      boot_id: 'local-demo', packet_seq: index + 1 },
  }))

  return parseCollector({ ok: true, items, latest: items.at(-1) })
}

export function changeSimulation(previous, now, change) {
  const current = previous.latestPayload
  const lidOpen = change.lid ?? current.lid_open
  const pitch = change.pitch ?? current.pitch
  const shock = change.shock === true
  const data = {
    ...current, packet_seq: current.packet_seq + 1,
    lid_open: lidOpen, lid_changed: lidOpen !== current.lid_open,
    pitch, roll: 0, tilt: Math.abs(pitch),
    temperature: change.temperature ?? current.temperature,
    humidity: change.humidity ?? current.humidity,
    acceleration: shock ? 3.4 : 1, shock_event: shock,
    shock_count: current.shock_count + Number(shock),
  }
  const fresh = parseCollector({ ok: true, items: [{ receivedAt: new Date(now).toISOString(), data }] })
  return { ...fresh, readings: [fresh.latest, ...previous.readings].slice(0, 150) }
}
