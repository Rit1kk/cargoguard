import { useEffect, useReducer, useState } from 'react'
import { parseCollector, POLL_MS } from './model.js'
import { getSimulation } from './simulation.js'

const endpoint = import.meta.env.VITE_SIP_COLLECTOR_URL?.trim()

export function useTelemetry(simulating) {
  const [attempt, refresh] = useReducer((value) => value + 1, 0)
  const [feed, setFeed] = useState(() => ({
    phase: endpoint ? 'loading' : 'setup', data: null, message: null, now: Date.now(),
  }))
  const [demo, setDemo] = useState(null)

  useEffect(() => {
    if (simulating || !endpoint) return
    let stopped = false
    let timer
    let controller
    let running = false

    const update = (phase, message = null, data) => {
      if (stopped) return
      setFeed((previous) => ({ phase, message, data: data ?? previous.data, now: Date.now() }))
    }

    async function poll(showLoading) {
      if (stopped || running) return
      if (timer) clearTimeout(timer)
      running = true
      try {
        if (!navigator.onLine) {
          update('offline', 'The browser is offline.')
          return
        }
        if (showLoading) update('loading')
        controller = new AbortController()
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
        const response = await fetch(endpoint, { method: 'GET', cache: 'no-store', credentials: 'omit', signal })
        if (!response.ok) throw new Error('Collector returned HTTP ' + response.status + '.')
        const data = parseCollector(await response.json())
        if (!signal.aborted) update('ready', null, data)
      } catch (error) {
        const message = error.name === 'TimeoutError' ? 'The collector request timed out.'
          : error instanceof TypeError ? 'The browser could not reach the collector. Check connectivity and CORS.'
            : error instanceof SyntaxError ? 'The collector returned invalid JSON.' : error.message
        update(navigator.onLine ? 'error' : 'offline', navigator.onLine ? message : 'The browser is offline.')
      } finally {
        running = false
        if (!stopped) timer = setTimeout(() => poll(false), POLL_MS)
      }
    }

    const online = () => poll(false)
    const offline = () => {
      controller?.abort()
      update('offline', 'The browser is offline.')
    }
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    update(navigator.onLine ? 'loading' : 'offline')
    timer = setTimeout(() => poll(false), 0)
    return () => {
      stopped = true
      clearTimeout(timer)
      controller?.abort()
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [attempt, simulating])

  function startSimulation() {
    const now = Date.now()
    setDemo({ phase: 'simulation', data: getSimulation(now), now })
  }

  return { ...(simulating && demo ? demo : feed), refresh, startSimulation }
}
