export const POLL_MS = 5000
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

function unsigned(value) {
  const parsed = number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

function timestamp(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function normalize(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
  const data = entry.data ?? entry
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const imuAvailable = boolean(data.imu_available)
  const sample = {
    device: label(data.device_id),
    bootId: label(data.boot_id),
    sequence: unsigned(data.packet_seq),
    uptimeMs: unsigned(data.uptime_ms),
    sampledAt: timestamp(data.sampled_at),
    event: label(data.event),
    dropped: unsigned(data.events_dropped),
    countSaved: boolean(data.shock_count_saved),
    impact: imuAvailable === false ? null : boolean(data.shock_event),
    lidChanged: boolean(data.lid_changed),
    temperature: number(data.temperature),
    humidity: number(data.humidity),
    imuAvailable,
    acceleration: imuAvailable === false ? null : number(data.acceleration),
    tilt: imuAvailable === false ? null : number(data.tilt),
    pitch: imuAvailable === false ? null : number(data.pitch),
    roll: imuAvailable === false ? null : number(data.roll),
    lid: boolean(data.lid_open),
    shocks: imuAvailable === false ? null : number(data.shock_count),
    status: label(data.status),
    test: boolean(data.test) ?? label(data.test),
  }
  return ['temperature', 'humidity', 'acceleration', 'tilt', 'pitch', 'roll', 'lid', 'shocks', 'status']
    .some((key) => sample[key] !== null)
    ? { ...sample, rawPayload: data, receivedAt: timestamp(entry.receivedAt) }
    : null
}

function sameSample(first, second) {
  return Object.keys(first).every((key) => key === 'receivedAt' || key === 'rawPayload' || first[key] === second[key])
}

function sessionKey(reading) {
  return reading?.device && reading.bootId && reading.sequence != null
    ? JSON.stringify([reading.device, reading.test === true, reading.bootId]) : null
}

export function observedAt(reading) {
  return reading?.sampledAt ?? reading?.receivedAt ?? -Infinity
}

// Interleave sessions by capture time, then order each session's slots by sequence.
// Comparing sequence numbers across reboots would roll the twin back.
export function orderReadings(rows, preferred) {
  rows.sort((a, b) => {
    const difference = observedAt(b) - observedAt(a)
    if (difference) return difference
    return preferred ? Number(sameSample(b, preferred)) - Number(sameSample(a, preferred)) : 0
  })
  const sessions = new Map()
  for (const row of rows) {
    const key = sessionKey(row)
    if (key) {
      if (!sessions.has(key)) sessions.set(key, [])
      sessions.get(key).push(row)
    }
  }
  for (const group of sessions.values()) group.sort((a, b) => a.sequence - b.sequence)
  return rows.map((row) => sessions.get(sessionKey(row))?.pop() ?? row)
}

export function parseCollector(payload) {
  if (payload?.ok !== true || !Array.isArray(payload.items)) {
    throw new Error('The collector returned an unexpected response.')
  }
  const readings = payload.items.map(normalize).filter(Boolean)
  const latest = normalize(payload.latest)
  if (latest) {
    const duplicate = readings.some((reading) =>
      sameSample(reading, latest) && (latest.receivedAt === null || reading.receivedAt === latest.receivedAt))
    if (!duplicate) readings.unshift(latest)
  }
  if (!readings.length && (payload.items.length || payload.latest != null)) {
    throw new Error('The collector response contains no usable sensor packets.')
  }
  const unique = []
  const seen = new Set()
  let latestPayload = null
  const now = Date.now()
  const future = (row) => row.receivedAt > now || row.sampledAt > now
  const hasVerifiedTime = readings.some((row) => row.receivedAt != null && !future(row))
  for (const { rawPayload, ...reading } of orderReadings(readings, latest)) {
    if (hasVerifiedTime && future(reading)) continue
    const key = packetKey(reading)
    if (seen.has(key)) continue
    if (!unique.length) latestPayload = rawPayload
    seen.add(key)
    unique.push(reading)
    if (unique.length === 150) break
  }
  return { latest: unique[0] ?? null, latestPayload, readings: unique }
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

function sameDevice(first, second) {
  return first.device === second.device && (first.test === true) === (second.test === true)
}

export function getLatestShock(readings, reading) {
  const impact = reading?.impact ? {
    type: 'shock', title: 'Impact detected', detail: formatReading(reading.acceleration, 'g', 2),
  } : null
  if (reading?.device == null || reading.receivedAt === null || reading.shocks === null) return impact
  const previous = readings.find((sample) => sameDevice(sample, reading) &&
    sample !== reading && sample.shocks !== null && (sessionKey(reading) && sessionKey(reading) === sessionKey(sample)
      ? sample.sequence < reading.sequence : observedAt(sample) < observedAt(reading)))
  if (!previous || reading.shocks <= previous.shocks) return impact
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
  const history = readings.filter((sample) => sameDevice(sample, latest)).slice().reverse()
  for (const sample of history) {
    const packet = { packet: sample, receivedAt: sample.receivedAt, sampledAt: sample.sampledAt, test: sample.test }
    const active = activeConditions(sample)
    for (const incident of active) {
      if (!previous.has(incident.type) || (incident.type === 'lid' && sample.lidChanged)) {
        incidents.push({ ...incident, ...packet })
      }
    }
    if (sample.lidChanged && sample.lid === false) {
      incidents.push({ type: 'lid-closed', title: 'Lid closed', detail: 'Closed', ...packet })
    }
    if (sample.impact && !(shockBaseline != null && sample.shocks > shockBaseline)) {
      incidents.push({ type: 'shock', title: 'Impact detected', detail: formatReading(sample.acceleration, 'g', 2), ...packet })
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
          ...packet,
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

const istFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: 'short', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function formatTime(timestamp) {
  return timestamp == null ? '—' : istFormatter.format(timestamp) + ' IST'
}

const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'always' })
const ageUnits = [[86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']]

export function packetAge(timestamp, now) {
  if (timestamp == null) return 'Receipt time unavailable'
  if (timestamp > now) return 'Receipt time ahead of local clock'
  const seconds = Math.floor((now - timestamp) / 1000)
  if (!seconds) return 'Last received just now'
  const [size, unit] = ageUnits.find(([size]) => seconds >= size)
  return 'Last received ' + relativeTime.format(-Math.floor(seconds / size), unit)
}

export function packetStatus(reading, now) {
  if (!reading) return 'empty'
  if (reading.receivedAt === null || Math.max(reading.receivedAt, observedAt(reading)) > now) return 'unverified'
  return now - Math.min(reading.receivedAt, observedAt(reading)) >= STALE_MS ? 'stale' : 'live'
}

export function packetKey(reading) {
  const session = sessionKey(reading)
  if (session) return JSON.stringify([session, reading.sequence])
  return reading.receivedAt == null ? JSON.stringify(reading) : JSON.stringify([reading.device, reading.test === true, reading.receivedAt])
}

export function acceptSnapshot(previous, incoming, now = Date.now()) {
  if (!incoming) return previous
  const prior = previous?.latest ?? previous?.lastPacket
  if (!incoming.latest) return prior ? { ...incoming, lastPacket: prior } : incoming
  if (!prior) return incoming
  const candidate = incoming.latest
  const sameSession = sessionKey(candidate) != null && sessionKey(candidate) === sessionKey(prior)
  const priorTime = observedAt(prior)
  const candidateTime = observedAt(candidate)
  const correctedClock = priorTime > now && candidateTime <= now && Number.isFinite(candidateTime)
  if (correctedClock) return incoming
  const newer = sameSession ? candidate.sequence > prior.sequence : candidateTime > priorTime
  const undated = candidateTime === -Infinity && priorTime === -Infinity && !sameSession
  if (candidateTime > now && priorTime <= now) return previous
  if (!previous.latest) return newer ? incoming : previous
  if (!newer && !undated && candidateTime < priorTime && !sessionKey(candidate)) return previous

  const byKey = new Map(previous.readings.map((reading) => [packetKey(reading), reading]))
  for (const reading of incoming.readings) {
    const key = packetKey(reading)
    if (!byKey.has(key)) byKey.set(key, reading)
  }
  const latest = newer || undated ? byKey.get(packetKey(candidate)) : prior
  const rest = [...byKey.values()].filter((row) => row !== latest)
  const rows = [latest, ...orderReadings(rest)].slice(0, 150)
  if (latest === previous.latest && rows.length === previous.readings.length &&
      rows.every((row, index) => row === previous.readings[index])) return previous
  return {
    latest, readings: rows,
    latestPayload: latest === previous.latest ? previous.latestPayload : incoming.latestPayload,
  }
}

export const apiLabels = {
  loading: 'API connecting', ready: 'API reachable', offline: 'Browser offline',
  error: 'API error', limited: 'API rate limited', simulation: 'Local Demo',
}
