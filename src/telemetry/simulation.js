import { parseCollector } from './model.js'

export function getSimulation(now) {
  const items = [
    { temperature: 23.7, humidity: 56.2, acceleration: 1.02, tilt: 5.2, lid_open: false, shock_count: 0, status: 'normal' },
    { temperature: 24.0, humidity: 57.5, acceleration: 2.56, tilt: 32.6, lid_open: true, shock_count: 1, status: 'warning' },
    { temperature: 24.3, humidity: 58.4, acceleration: 1.04, tilt: 8.4, lid_open: false, shock_count: 1, status: 'normal' },
  ].map((data, index) => ({
    receivedAt: new Date(now - (2 - index) * 60000).toISOString(),
    data: { ...data, device_id: 'DEMO-01', test: true },
  }))

  return parseCollector({ ok: true, items, latest: items.at(-1) })
}
