import assert from 'node:assert/strict'
import test from 'node:test'
import { createHistory, groupHistory, HISTORY_LIMIT, historyIncidents, packetsCsv, summarizeSession } from '../src/telemetry/history.js'
import { activeConditions, parseCollector } from '../src/telemetry/model.js'
import { summarizeShipment } from '../src/telemetry/shipments.js'

const now = Date.parse('2026-06-01T00:00:00Z')
function row(seq, fields = {}, received = now - seq * 1000) {
  return { receivedAt: new Date(received).toISOString(), data: {
    device_id: 'CG-001', boot_id: 'A', packet_seq: seq, lid_open: false, temperature: 25, ...fields,
  } }
}
const parse = (...items) => parseCollector({ ok: true, items }).readings

test('shipment inspection uses the saved monitoring window and excludes virtual readings', () => {
  const packets = parse(
    row(1, { shock_count: 3 }, now - 6000),
    row(2, { lid_open: true, shock_count: 4, acceleration: 3, temperature: 32, humidity: 80 }, now - 4000),
    row(3, { lid_open: true, shock_count: 4, temperature: 31 }, now - 3000),
    row(4, { test: true, lid_open: true, temperature: 50 }, now - 2000),
    row(5, { lid_open: true, shock_count: 7 }, now - 1000),
  )
  const session = { startedAt: now - 5000, endedAt: now - 1000 }
  const report = summarizeShipment(session, packets, now)
  assert.equal(report.duration, 4000)
  assert.equal(report.packets.length, 2)
  assert.equal(report.lidOpenings, 1)
  assert.equal(report.shockDetections, 1)
  assert.deepEqual(report.excursions, { temperature: 2, humidity: 1 })
  assert.ok(report.incidents.every(({ packet }) => report.packets.includes(packet)))
  const empty = summarizeShipment({ startedAt: now, endedAt: null }, packets, now)
  assert.equal(empty.shockObserved, false)
  assert.equal(empty.lidObserved, false)
})

test('timestamped collector history survives reload and deduplicates by boot and sequence', () => {
  const values = new Map()
  const backing = () => ({ getItem: (key) => values.get(key), setItem: (key, val) => values.set(key, val) })
  const store = createHistory('feed-a', backing)
  const initial = store.record(parse(row(1)), now)
  assert.equal(store.record(parse(row(1, { lid_open: true })), now), initial)
  store.record(parse(row(1, { boot_id: 'B' }), row(1, { test: true })), now)
  assert.equal(store.record(parse(row(99, {}, now + 100)), now).packets.length, 3)
  const reloaded = createHistory('feed-a', backing).current
  assert.equal(reloaded.packets.length, 3)
  assert.equal(groupHistory(reloaded.packets, true).length, 3)
  assert.deepEqual(createHistory('feed-b', backing).current.packets, [])
})

test('blocked storage falls back to bounded history for the visit', () => {
  const store = createHistory('feed-a', () => { throw new Error('sandbox') })
  const state = store.record(Array.from({ length: HISTORY_LIMIT + 1 }, (_, i) => ({
    receivedAt: now - i, device: 'CG-001', test: false, bootId: 'A', sequence: HISTORY_LIMIT - i,
  })), now)
  assert.equal(state.persistent, false)
  assert.equal(state.packets.length, HISTORY_LIMIT)
  assert.equal(state.packets.at(-1).sequence, 1)
})

test('missing IMU keeps the climate and lid data and exports motion cells empty', () => {
  const [packet] = parse(row(2, {
    imu_available: false, acceleration: 4, tilt: 45, pitch: 0, roll: 0, shock_count: 9, shock_event: true,
    device_id: '=unsafe,device', lid_open: true,
  }))
  assert.deepEqual(activeConditions(packet).map(({ type }) => type), ['lid'])
  assert.equal(packet.pitch, null)
  assert.equal(packet.shocks, null)
  assert.equal(summarizeSession([packet]).motionCount, 0)
  assert.equal(historyIncidents([packet])[0].packet, packet)
  assert.match(packetsCsv([packet]), /"\x27=unsafe,device".*,25,,,,,,true,/)
  const [legacy] = parse(row(3, { pitch: 0, roll: 0, shock_count: 0 }))
  assert.equal(legacy.pitch, 0)
  assert.equal(legacy.shocks, 0)
  assert.equal(summarizeSession([legacy]).motionCount, 1)
})
