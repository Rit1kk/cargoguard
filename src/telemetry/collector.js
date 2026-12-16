import { formatTime, parseCollector, POLL_MS } from './model.js'

// The built-in endpoint is the public GET feed. Vite overrides are public too.
export const DEFAULT_COLLECTOR_URL = 'https://sip-portal-mits.cv/sip/api/hook/H3RyUPakn7XoJrTZ'

function retryDelay(header, now) {
  if (!header) return 0
  if (/^\d+$/.test(header)) {
    const delay = Number(header) * 1000
    return Number.isFinite(new Date(now + delay).getTime()) ? delay : 0
  }
  const date = Date.parse(header)
  return Number.isFinite(date) ? Math.max(0, date - now) : 0
}

export function subscribeToCollector(endpoint, update, rateLimit = { until: 0, delay: 0 }) {
  let url
  try {
    url = new URL(endpoint)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error()
  } catch {
    const timer = setTimeout(() => update('error', 'The collector URL must be a public HTTP or HTTPS URL.'), 0)
    return { refresh() {}, stop: () => clearTimeout(timer) }
  }

  let timer
  let current
  let stopped = false
  let failureDelay = POLL_MS

  function cancelRequest() {
    if (!current) return
    clearTimeout(current.timeout)
    current.controller.abort()
    current = null
  }

  function offline() {
    clearTimeout(timer)
    cancelRequest()
    update('offline', 'The browser is offline.')
  }

  function schedule(delay) {
    clearTimeout(timer)
    timer = setTimeout(poll, Math.min(delay, 2_147_000_000))
  }

  function reportLimit() {
    update('limited', 'Next API request at ' + formatTime(rateLimit.until) + '.')
  }

  async function poll(showLoading = false) {
    if (stopped) return
    if (!navigator.onLine) {
      offline()
      return
    }
    const remaining = rateLimit.until - Date.now()
    if (remaining > 0) {
      reportLimit()
      schedule(remaining)
      return
    }
    if (showLoading) update('loading')
    if (current) return
    clearTimeout(timer)

    const started = performance.now()
    const request = { controller: new AbortController(), timedOut: false }
    current = request
    request.timeout = setTimeout(() => {
      request.timedOut = true
      request.controller.abort()
    }, 10_000)

    try {
      const response = await fetch(url, {
        method: 'GET', cache: 'no-store', credentials: 'omit', signal: request.controller.signal,
      })
      if (current !== request) return
      if (response.status === 429) {
        const now = Date.now()
        rateLimit.delay = Math.min(300_000, Math.max(2 * POLL_MS, rateLimit.delay * 2))
        const advised = retryDelay(response.headers.get('Retry-After'), now)
        rateLimit.until = now + Math.max(rateLimit.delay, advised)
        reportLimit()
        return
      }
      const unchanged = response.status === 304
      if (!response.ok && !unchanged) throw new Error('Collector returned HTTP ' + response.status + '.')
      const data = unchanged ? undefined : parseCollector(await response.json())
      if (current === request) {
        rateLimit.until = 0
        rateLimit.delay = 0
        failureDelay = POLL_MS
        update(unchanged ? 'unchanged' : 'ready', null, data, Math.round(performance.now() - started))
      }
    } catch (error) {
      if (current !== request) return
      if (!navigator.onLine) {
        offline()
        return
      }
      const message = request.timedOut ? 'The collector request timed out.'
        : error instanceof TypeError ? 'The browser could not reach the collector. Check connectivity and CORS.'
          : error instanceof SyntaxError ? 'The collector returned invalid JSON.' : error.message
      failureDelay = Math.min(60_000, failureDelay * 2)
      update('error', message)
    } finally {
      clearTimeout(request.timeout)
      if (current === request) {
        current = null
        schedule(Math.max(failureDelay, rateLimit.until - Date.now()))
      }
    }
  }

  const refresh = () => poll(true)
  window.addEventListener('online', refresh)
  window.addEventListener('offline', offline)
  timer = setTimeout(refresh, 0)

  return {
    refresh,
    stop() {
      stopped = true
      clearTimeout(timer)
      cancelRequest()
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', offline)
    },
  }
}
