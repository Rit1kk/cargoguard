import assert from 'node:assert/strict'
import test from 'node:test'
import { acceptSnapshot, getIncidents, getLatestShock, packetStatus, parseCollector } from '../src/telemetry/model.js'

const start = Date.parse('2026-01-01T00:00:00Z')
const iso = (seconds) => new Date(start + seconds * 1000).toISOString()
const feed = (...items) => parseCollector({ ok: true, items, latest: items[0]?.data })

function packet(boot, seq, capture, receipt, fields = {}) {
  return {
    receivedAt: iso(receipt),
    data: {
      device_id: 'CG-001', test: false, boot_id: boot, packet_seq: seq,
      uptime_ms: seq * 1000, sampled_at: iso(capture), event: 'periodic',
      lid_open: false, shock_count: 4, ...fields,
    },
  }
}

test('replayed events enter history once without reversing the latest lid or twin angles', () => {
  const closed = packet('boot-A', 4, 20, 21, { pitch: 0, roll: -12, event: 'lid', lid_changed: true })
  const opened = packet('boot-A', 3, 10, 200, {
    pitch: 12, roll: 0, lid_open: true, lid_changed: true, shock_event: true, event: 'lid_shock',
  })
  const retry = { ...opened, receivedAt: iso(205) }
  const current = feed(closed)
  const accepted = acceptSnapshot(current, feed(opened, retry))
  assert.equal(accepted.latest, current.latest)
  assert.deepEqual(accepted.latestPayload, closed.data)
  assert.deepEqual(accepted.readings.map((p) => p.sequence), [4, 3])
  assert.deepEqual(getIncidents(accepted.readings, accepted.latest).map((e) => e.type), ['lid-closed', 'shock', 'lid'])
  assert.equal(acceptSnapshot(accepted, feed(retry)), accepted)
  const initial = feed(retry, opened, closed)
  assert.deepEqual(initial.latestPayload, closed.data)
  assert.deepEqual(initial.readings.map((p) => p.sequence), [4, 3])
})

test('reboots restart sequence numbering and delayed prior sessions stay historical', () => {
  const old = packet('A', 90, 2, 3)
  const boot = packet('B', 1, 10, 11, { event: 'boot' })
  let state = acceptSnapshot(feed(old), feed(boot))
  const backlog = packet('A', 93, 6, 110, { lid_open: true })
  state = acceptSnapshot(state, feed(backlog))
  assert.deepEqual(state.latestPayload, boot.data)
  assert.deepEqual(state.readings.map((r) => [r.bootId, r.sequence]), [['B', 1], ['A', 93], ['A', 90]])
  const virtual = packet('B', 1, 20, 21, { test: true })
  state = acceptSnapshot(state, feed(virtual))
  assert.equal(state.latest.test, true)
  assert.equal(state.readings.length, 4)
})

test('buffer age and explicit shock events work without a previous count', () => {
  const delayed = packet('A', 1, 0, 120, { shock_count: null, shock_event: true, events_dropped: 2 })
  const { latest } = feed(delayed)
  assert.equal(packetStatus(latest, start + 121000), 'stale')
  assert.equal(latest.dropped, 2)
  assert.equal(getLatestShock([latest], latest).type, 'shock')
  const legacy = feed({ receivedAt: iso(120), data: { device_id: 'CG-001', lid_open: 0 } }).latest
  assert.equal(legacy.bootId, null)
  assert.equal(legacy.sequence, null)
  assert.equal(legacy.lid, false)
  assert.equal(packetStatus(legacy, start + 121000), 'live')
})

test('a future device clock cannot mask a verified reading with an older sequence', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: start + 15000 })
  const verified = packet('A', 1, 10, 12)
  const skewed = packet('A', 2, 330, 13)
  assert.deepEqual(feed(skewed, verified).latestPayload, verified.data)
  assert.equal(packetStatus(feed(skewed).latest, Date.now()), 'unverified')
})

test('a reported lid opening survives a gap in history and storage failure stays visible', () => {
  const opened = { lid_open: true, lid_changed: true }
  const first = packet('A', 2, 10, 11, opened)
  const again = packet('A', 5, 20, 21, { ...opened, shock_count_saved: false })
  const data = feed(again, first)
  assert.equal(data.latest.countSaved, false)
  assert.deepEqual(getIncidents(data.readings, data.latest).map((e) => e.type), ['lid', 'lid'])
})
