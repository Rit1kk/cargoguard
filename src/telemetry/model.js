export const POLL_MS = 15000
export const STALE_MS = 90000

const number = (value) => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const boolean = (value) => {
  const token = String(value).trim().toLowerCase()
  if (['true', '1', 'open', 'yes'].includes(token)) return true
  if (['false', '0', 'closed', 'no'].includes(token)) return false
  return null
}

const label = (value) => (
  (typeof value === 'string' || typeof value === 'number') && String(value).trim()
    ? String(value).trim() : null
)

function normalize(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  const data = entry.data ?? entry
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const timestamp = typeof entry.receivedAt === 'string' ? Date.parse(entry.receivedAt) : NaN
  const sample = {
    device: label(data.device_id),
    temperature: number(data.temperature),
    humidity: number(data.humidity),
    acceleration: number(data.acceleration),
    tilt: number(data.tilt),
    pitch: number(data.pitch),
    roll: number(data.roll),
    lid: boolean(data.lid_open),
    shocks: number(data.shock_count),
    status: label(data.status),
    test: boolean(data.test) ?? label(data.test),
  }
  return Object.values(sample).some((value) => value !== null)
    ? { ...sample, receivedAt: Number.isFinite(timestamp) ? timestamp : null }
    : null
}

function sameSample(first, second) {
  return Object.keys(first).every((key) => key === 'receivedAt' || first[key] === second[key])
}

export function parseCollector(payload) {
  if (payload?.ok !== true || !Array.isArray(payload.items)) {
    throw new Error('The collector returned an unexpected response.')
  }
  const readings = payload.items.map(normalize).filter(Boolean)
    .sort((a, b) => (b.receivedAt ?? -Infinity) - (a.receivedAt ?? -Infinity))
  let latest = normalize(payload.latest)
  if (latest && latest.receivedAt === null) {
    latest = readings.find((reading) => sameSample(reading, latest)) ?? latest
  }
  latest ??= readings[0] ?? null
  if (latest && !readings.some((reading) => (
    reading.receivedAt === latest.receivedAt && sameSample(reading, latest)
  ))) readings.unshift(latest)
  return { latest, readings: readings.slice(0, 150) }
}

const conditions = [
  ['temperature', 'Temperature high', ({ temperature }) => temperature >= 30, (s) => formatReading(s.temperature, '°C')],
  ['humidity', 'Humidity high', ({ humidity }) => humidity >= 75, (s) => formatReading(s.humidity, '%')],
  ['acceleration', 'Acceleration high', ({ acceleration }) => acceleration >= 2, (s) => formatReading(s.acceleration, 'g', 2)],
  ['tilt', 'Total tilt high', ({ tilt }) => tilt >= 30, (s) => formatReading(s.tilt, '°')],
  ['lid', 'Lid open', ({ lid }) => lid === true, () => 'Open'],
  ['status', 'Firmware alert', ({ status }) => /^(alert|alarm|critical|error|fault|warning)$/i.test(status ?? ''), (s) => s.status],
]

export function activeConditions(sample) {
  if (!sample) return []
  return conditions.filter(([, , matches]) => matches(sample))
    .map(([type, title, , detail]) => ({ type, title, detail: detail(sample) }))
}

export function getLatestShock(readings, reading) {
  if (reading?.device == null || reading.receivedAt === null || reading.shocks === null) return null
  const previous = readings.find((sample) => sample.device === reading.device &&
    sample.receivedAt !== null && sample.receivedAt < reading.receivedAt && sample.shocks !== null)
  if (!previous || reading.shocks <= previous.shocks) return null
  return {
    type: 'shock', title: 'Shock counter increased',
    detail: '+' + (reading.shocks - previous.shocks) + ' · Total ' + reading.shocks,
  }
}

export function getIncidents(readings, latest) {
  if (!latest) return []
  const incidents = []
  let previous = new Set()
  let shockBaseline = null
  const history = readings.filter((sample) => sample.device === latest.device).slice().reverse()
  for (const sample of history) {
    const active = activeConditions(sample)
    for (const incident of active) {
      if (!previous.has(incident.type)) incidents.push({ ...incident, receivedAt: sample.receivedAt, test: sample.test })
    }
    const next = new Set(active.map(({ type }) => type))
    for (const type of previous) {
      if (sample[type] === null) next.add(type)
    }
    previous = next
    if (sample.shocks !== null) {
      if (shockBaseline !== null && sample.shocks > shockBaseline) {
        incidents.push({
          type: 'shock', title: 'Shock counter increased',
          detail: '+' + (sample.shocks - shockBaseline) + ' · Total ' + sample.shocks,
          receivedAt: sample.receivedAt, test: sample.test,
        })
      }
      shockBaseline = sample.shocks
    }
  }
  return incidents.reverse()
}

export function formatReading(value, unit, digits = 1) {
  if (value === null || value === undefined) return '—'
  return [value.toFixed(digits), unit].filter(Boolean).join(' ')
}

export function formatTime(timestamp) {
  return timestamp == null ? '—' : new Date(timestamp).toISOString().slice(11, 19) + ' UTC'
}

export function feedStatus({ phase, data, now }) {
  if (phase === 'simulation') return 'simulation'
  if (phase !== 'ready') return phase
  if (!data?.latest) return 'empty'
  if (data.latest.receivedAt === null || data.latest.receivedAt > now + STALE_MS) return 'unverified'
  return now - data.latest.receivedAt >= STALE_MS ? 'stale' : 'live'
}

export const feedLabels = {
  loading: 'Connecting', live: 'Live feed', empty: 'No readings', offline: 'Offline',
  error: 'Feed error', stale: 'Stale feed', unverified: 'Time unverified',
  setup: 'Feed not configured', simulation: 'Simulation',
}
