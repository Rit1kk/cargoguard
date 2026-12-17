import { DEFAULT_COLLECTOR_URL, subscribeToCollector } from './collector.js'
import { acceptSnapshot, activeConditions, getIncidents, getLatestShock, STALE_MS } from './model.js'
import { changeSimulation, getSimulation } from './simulation.js'
import { createHistory } from './history.js'

function conditions(data) {
  const reading = data?.latest
  const readings = data?.readings ?? []
  const alerts = activeConditions(reading)
  const shock = getLatestShock(readings, reading)
  if (shock) alerts.push(shock)
  return { alerts, incidents: getIncidents(readings, reading) }
}

export function createTelemetryService(endpoint = DEFAULT_COLLECTOR_URL, history = createHistory(endpoint)) {
  const listeners = new Set()
  const rateLimit = { until: 0, delay: 0 }
  let live = {
    source: 'live', phase: 'loading', message: null, data: null, now: Date.now(),
    lastSuccessAt: null, latencyMs: null, history: history.current, ...conditions(null),
  }
  let snapshot = live
  let connection
  let freshnessTimer

  function publish(next) {
    clearTimeout(freshnessTimer)
    snapshot = next
    if (next.source === 'live') {
      live = next
      const receipt = next.data?.latest?.receivedAt
      const sampled = next.data?.latest?.sampledAt ?? receipt
      const latestTime = Math.max(receipt, sampled)
      const deadline = latestTime > next.now ? latestTime : Math.min(receipt, sampled) + STALE_MS
      if (listeners.size && receipt != null && deadline > next.now) {
        freshnessTimer = setTimeout(() => publish({ ...live, now: Date.now() }),
          Math.min(2_147_000_000, Math.max(0, deadline - Date.now())))
      }
    }
    for (const notify of listeners) notify()
  }

  function receive(phase, message = null, incoming, latencyMs) {
    if (phase === 'unchanged') {
      if (live.lastSuccessAt == null) {
        publish({ ...live, now: Date.now(), phase: 'error', message: 'Collector returned HTTP 304 without a cached response.' })
        return
      }
      phase = 'ready'
    }
    const now = Date.now()
    const data = acceptSnapshot(live.data, incoming, now)
    publish({
      ...live, phase, message, data, now,
      history: phase === 'ready' && incoming ? history.record(incoming.readings, now) : live.history,
      ...(data !== live.data ? conditions(data) : {}),
      ...(phase === 'ready' ? { lastSuccessAt: now, latencyMs } : {}),
    })
  }

  function start() {
    if (snapshot.source === 'live' && listeners.size && !connection) {
      connection = subscribeToCollector(endpoint, receive, rateLimit)
    }
  }

  function stop() {
    connection?.stop()
    connection = null
    clearTimeout(freshnessTimer)
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(notify) {
      listeners.add(notify)
      start()
      return () => {
        listeners.delete(notify)
        if (!listeners.size) stop()
      }
    },
    refresh: () => connection?.refresh(),
    updateDemo(change) {
      if (snapshot.source !== 'demo') return
      const now = Date.now()
      const data = changeSimulation(snapshot.data, now, change)
      publish({ ...snapshot, data, now, ...conditions(data) })
    },
    selectSource(source) {
      if (snapshot.source === source) return
      if (source === 'demo') {
        stop()
        const now = Date.now()
        const data = getSimulation(now)
        publish({ source, phase: 'simulation', message: null, now, data,
          lastSuccessAt: null, latencyMs: null, history: live.history, ...conditions(data) })
      } else if (source === 'live') {
        publish({ ...live, phase: 'loading', message: null, now: Date.now() })
        start()
      }
    },
  }
}
