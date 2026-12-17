import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { Euler, Group, MathUtils, Quaternion } from 'three'
import { createTelemetryService } from '../src/telemetry/service.js'
import { createCaseMotion } from '../src/twin/caseMotion.js'
import { subscribeToCollector } from '../src/telemetry/collector.js'
import {
  acceptSnapshot, activeConditions, formatTime, getIncidents, packetAge,
  packetStatus, parseCollector, POLL_MS, STALE_MS,
} from '../src/telemetry/model.js'

const base = Date.parse('2026-12-31T18:29:59Z')

function entry(seconds, lid) {
  return {
    receivedAt: new Date(base + seconds * 1000).toISOString(),
    data: { device_id: 'CG-001', lid_open: lid, pitch: 12, roll: 0 },
  }
}

test('IST date rollover, receipt age and stale threshold use the collector instant', () => {
  assert.equal(formatTime(base), '31 Dec 2026, 23:59:59 IST')
  assert.equal(formatTime(base + 1000), '01 Jan 2027, 00:00:00 IST')
  assert.equal(formatTime(Date.parse('2027-01-01T00:00:00+05:30')), formatTime(base + 1000))
  assert.equal(packetAge(base, base + 1000), 'Last received 1 second ago')
  assert.equal(packetAge(base, base + 2999), 'Last received 2 seconds ago')
  assert.equal(packetAge(base, base + 999), 'Last received just now')
  assert.equal(packetAge(base, base + 180_000), 'Last received 3 minutes ago')
  assert.equal(packetStatus({ receivedAt: base }, base + STALE_MS - 1), 'live')
  assert.equal(packetStatus({ receivedAt: base }, base + STALE_MS), 'stale')
  assert.equal(packetStatus({ receivedAt: base }, base - 1), 'unverified')
  assert.equal(packetStatus(null, base), 'empty')
  const ambiguous = entry(0, false)
  ambiguous.receivedAt = '2026-12-31T18:29:59'
  assert.equal(parseCollector({ ok: true, items: [ambiguous] }).latest.receivedAt, null)
})

test('newest receipt drives consecutive lid transitions, alerts and the model together', () => {
  const lid = new Group()
  const motion = createCaseMotion(new Group(), lid)
  const history = []
  let accepted
  for (const [index, open] of [false, true, false, true].entries()) {
    const current = entry(index, open)
    history.push(current)
    const snapshot = parseCollector({ ok: true, latest: history[0].data, items: history })
    accepted = acceptSnapshot(accepted, snapshot)
    const reading = accepted.latest
    assert.equal(reading.receivedAt, Date.parse(current.receivedAt))
    assert.equal(reading.lid, open)
    assert.equal(activeConditions(reading).some(({ type }) => type === 'lid'), open)
    motion.setPacket(reading, 'collector:CG-001')
    motion.advance(1)
    assert.equal(lid.rotation.x < -1, open)
  }
  assert.equal(getIncidents(accepted.readings, accepted.latest).length, 2)
  const tied = [entry(4, false), entry(4, true)]
  assert.equal(parseCollector({ ok: true, latest: tied[1].data, items: tied }).latest.lid, true)
  const older = parseCollector({ ok: true, latest: history[0], items: [history[0]] })
  assert.equal(acceptSnapshot(accepted, older), accepted)
  const undated = parseCollector({ ok: true, latest: history[0].data, items: [] })
  assert.equal(acceptSnapshot(accepted, undated), accepted)
  const empty = acceptSnapshot(accepted, parseCollector({ ok: true, items: [] }))
  assert.equal(empty.latest, null)
  assert.equal(acceptSnapshot(empty, older), empty)
})

function setupBrowser(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: base })
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } })
  return () => {
    if (savedWindow) Object.defineProperty(globalThis, 'window', savedWindow)
    else delete globalThis.window
    if (savedNavigator) Object.defineProperty(globalThis, 'navigator', savedNavigator)
    else delete globalThis.navigator
  }
}

test('manual refresh starts immediately, coalesces in-flight work, and ignores cancelled replies', async (t) => {
  const restoreBrowser = setupBrowser(t)
  const requests = []
  t.mock.method(globalThis, 'fetch', (_url, options) =>
    new Promise((resolve) => requests.push({ resolve, signal: options.signal })))
  const readings = []
  const subscription = subscribeToCollector('https://example.test/feed', (phase, message, data) => {
    if (phase === 'ready') readings.push(data.latest)
  })
  t.after(() => {
    subscription.stop()
    restoreBrowser()
  })
  const result = (seconds, open) => Response.json({ ok: true, items: [entry(seconds, open)] })
  const first = subscription.refresh()
  assert.equal(requests.length, 1)
  await subscription.refresh()
  assert.equal(requests.length, 1)
  window.dispatchEvent(new Event('offline'))
  assert.equal(requests[0].signal.aborted, true)
  window.dispatchEvent(new Event('online'))
  requests[1].resolve(result(2, true))
  await flush()
  requests[0].resolve(result(1, false))
  await first
  assert.deepEqual(readings.map((s) => s.lid), [true])
  t.mock.timers.tick(4999)
  assert.equal(requests.length, 2)
  t.mock.timers.tick(1)
  assert.equal(requests.length, 3)
  requests[2].resolve(result(3, false))
  await flush()
  const immediate = subscription.refresh()
  assert.equal(requests.length, 4)
  requests[3].resolve(result(4, true))
  await immediate
  assert.deepEqual(readings.map((s) => s.lid), [true, false, true])
})

test('429 cooldown survives source changes and honors Retry-After and exponential backoff', async (t) => {
  const restoreBrowser = setupBrowser(t)
  const limits = { until: 0, delay: 0 }
  const phases = []
  const replies = [
    new Response(null, { status: 429, headers: { 'Retry-After': '30' } }),
    new Response(null, { status: 429 }),
    new Response(null, { status: 429, headers: { 'Retry-After': new Date(base + 110_000).toUTCString() } }),
    Response.json({ ok: true, items: [] }),
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async () => replies.shift())
  const subscribe = () => subscribeToCollector('https://example.test/feed', (phase) => phases.push(phase), limits)
  let subscription = subscribe()
  await subscription.refresh()
  assert.equal(phases.at(-1), 'limited')
  assert.equal(limits.until, base + 30_000)
  subscription.stop()
  subscription = subscribe()
  t.after(() => {
    subscription.stop()
    restoreBrowser()
  })
  await subscription.refresh()
  t.mock.timers.tick(29_999)
  assert.equal(fetch.mock.callCount(), 1)
  t.mock.timers.tick(1)
  await flush()
  assert.equal(limits.until, base + 50_000)
  t.mock.timers.tick(20_000)
  await flush()
  assert.equal(limits.until, base + 110_000)
  t.mock.timers.tick(60_000)
  await flush()
  assert.equal(phases.at(-1), 'ready')
  assert.equal(limits.until, 0)
  assert.equal(POLL_MS, 5000)
})

test('service shares a single poller, retains outage data, and reconnects across a counter reset', async (t) => {
  const restoreBrowser = setupBrowser(t)
  const packet = (at, changes) => ({
    receivedAt: new Date(base + at).toISOString(),
    data: { device_id: 'CG-001', temperature: 23, humidity: 40, lid_open: false,
      pitch: 0, roll: 0, shock_count: 8, accel_z: 1, ...changes },
  })
  const initial = packet(0, { test: true })
  const opened = packet(1000, { temperature: 36, humidity: 85, lid_open: true, pitch: -15, roll: 9, test: true })
  const restarted = packet(2000, { shock_count: 0, test: true })
  const recovered = packet(3000, { shock_count: 1, test: true })
  const physical = packet(4000, { shock_count: 4, lid_open: 1, pitch: '10', roll: '0' })
  const response = (items) => Response.json({ ok: true, latest: items[0].data, items })
  const replies = [
    response([initial]), response([opened, opened, initial]), response([opened]), response([initial]),
    Response.json({ ok: true, items: [{ data: { unrelated: true } }] }),
    new Response(null, { status: 503 }), response([restarted]), response([opened]), response([recovered]),
    new Response(null, { status: 304 }), response([physical]),
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.cache, 'no-store')
    return replies.shift()
  })
  const service = createTelemetryService('https://example.test/feed')
  const views = [[], []]
  const unsubscribers = views.map((view) => service.subscribe(() => view.push(service.getSnapshot())))
  t.after(() => { unsubscribers.forEach((stop) => stop()); restoreBrowser() })
  t.mock.timers.tick(0)
  await flush()
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(service.getSnapshot().data.latestPayload, initial.data)
  t.mock.timers.tick(1000)
  await service.refresh()
  const openState = service.getSnapshot()
  assert.equal(openState.data.readings.length, 2)
  assert.deepEqual(openState.alerts.map((a) => a.type), ['temperature', 'humidity', 'lid'])
  assert.equal(openState.data.latest.roll, 9)
  const body = new Group()
  const lid = new Group()
  const motion = createCaseMotion(body, lid)
  motion.setPacket(openState.data.latest, 'virtual:CG-001')
  motion.advance(1)
  const expected = new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(-15), 0, MathUtils.degToRad(9), 'ZXY'))
  assert.ok(body.quaternion.angleTo(expected) < 0.000001)
  assert.ok(lid.rotation.x < -1)
  assert.equal(openState.lastSuccessAt, Date.now())
  assert.ok(Number.isFinite(openState.latencyMs))
  for (let index = 0; index < 2; index++) {
    await service.refresh()
    assert.equal(service.getSnapshot().data, openState.data)
  }
  await service.refresh()
  assert.equal(service.getSnapshot().phase, 'error')
  assert.equal(service.getSnapshot().data, openState.data)
  await service.refresh()
  assert.match(service.getSnapshot().message, /503/)
  window.dispatchEvent(new Event('offline'))
  t.mock.timers.tick(STALE_MS)
  const offline = service.getSnapshot()
  assert.equal(offline.phase, 'offline')
  assert.equal(packetStatus(offline.data.latest, offline.now), 'stale')
  assert.equal(offline.lastSuccessAt, openState.lastSuccessAt)
  assert.equal(offline.data, openState.data)
  service.selectSource('demo')
  assert.equal(service.getSnapshot().data.latest.device, 'DEMO-01')
  service.updateDemo({ lid: true, pitch: -40, shock: true, temperature: 35.5, humidity: 79 })
  const simulated = service.getSnapshot()
  assert.equal(simulated.data.latest.lid, true)
  assert.equal(simulated.data.latest.pitch, -40)
  assert.equal(simulated.data.latest.shocks, 2)
  assert.equal(simulated.data.latest.temperature, 35.5)
  assert.equal(simulated.data.latest.humidity, 79)
  assert.ok(simulated.alerts.some(({ type }) => type === 'shock'))
  service.updateDemo({ lid: false })
  assert.equal(service.getSnapshot().data.latest.lid, false)
  assert.equal(service.getSnapshot().data.latest.impact, false)
  assert.equal(service.getSnapshot().history.packets.length, 2)
  assert.ok(service.getSnapshot().history.packets.every(({ device }) => device === 'CG-001'))
  assert.equal(service.getSnapshot().lastSuccessAt, null)
  service.selectSource('live')
  assert.equal(service.getSnapshot().data, openState.data)
  service.updateDemo({ lid: false })
  assert.equal(service.getSnapshot().data, openState.data)
  window.dispatchEvent(new Event('online'))
  await flush()
  assert.equal(service.getSnapshot().phase, 'ready')
  assert.equal(service.getSnapshot().data.latest.lid, false)
  assert.equal(service.getSnapshot().data.latest.shocks, 0)
  assert.equal(service.getSnapshot().alerts.length, 0)
  const reset = service.getSnapshot().data
  motion.setPacket(reset.latest, 'virtual:CG-001')
  motion.advance(1)
  assert.ok(body.quaternion.angleTo(new Quaternion()) < 0.000001)
  assert.equal(lid.rotation.x, 0)
  await service.refresh()
  assert.equal(service.getSnapshot().data, reset, 'a replay from before the restart cannot restore the old counter')
  await service.refresh()
  const shock = service.getSnapshot()
  assert.equal(shock.alerts[0].detail, '+1 · Total 1')
  await service.refresh()
  assert.equal(service.getSnapshot().data, shock.data)
  await service.refresh()
  const physicalState = service.getSnapshot()
  assert.deepEqual(physicalState.data.latestPayload, physical.data)
  assert.equal(physicalState.data.latest.test, null)
  assert.equal(physicalState.data.latest.pitch, 10)
  assert.equal(physicalState.alerts.some((a) => a.type === 'shock'), false)
  assert.equal(views[0].length, views[1].length)
  assert.ok(views[0].every((snapshot, index) => snapshot === views[1][index]))
})

test('timed-out fetch automatically retries and recovers without a manual refresh', async (t) => {
  const restoreBrowser = setupBrowser(t)
  let attempts = 0
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    if (++attempts === 1) return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    return Response.json({ ok: true, items: [entry(0, false)] })
  })
  const service = createTelemetryService('https://example.test/feed')
  const stop = service.subscribe(() => {})
  t.after(() => { stop(); restoreBrowser() })
  t.mock.timers.tick(0)
  t.mock.timers.tick(10_000)
  await flush()
  assert.match(service.getSnapshot().message, /timed out/)
  t.mock.timers.tick(9999)
  assert.equal(attempts, 1)
  t.mock.timers.tick(1)
  await flush()
  assert.equal(service.getSnapshot().data.latest.device, 'CG-001')
  assert.equal(service.getSnapshot().phase, 'ready')
})

test('receipt conflicts, future timestamps and a long history cannot displace the newest verified packet', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: base + 200_000 })
  const history = Array.from({ length: 180 }, (_, i) => entry(i, false))
  const newest = history.at(-1)
  const future = entry(86400, true)
  const data = parseCollector({ ok: true, latest: future, items: [future, ...history, newest] })
  assert.equal(data.readings.length, 150)
  assert.deepEqual(data.latestPayload, newest.data)
  assert.equal(data.latest.receivedAt, Date.parse(newest.receivedAt))
  const conflict = parseCollector({ ok: true, items: [entry(179, true)] })
  assert.equal(acceptSnapshot(data, conflict), data)
  const newer = parseCollector({ ok: true, items: [entry(180, true)] })
  const accepted = acceptSnapshot(data, newer)
  assert.equal(accepted.readings.length, 150)
  assert.equal(accepted.latest.lid, true)
  assert.equal(accepted.latest.receivedAt, Date.parse(entry(180, true).receivedAt))
})
