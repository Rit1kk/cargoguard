import { getIncidents, observedAt, orderReadings, packetKey } from './model.js'

export const HISTORY_LIMIT = 1200

function isDated(packet, now) {
  return Number.isFinite(packet?.receivedAt) && packet.receivedAt <= now && observedAt(packet) <= now
}

export function createHistory(endpoint, storageProvider = () => globalThis.localStorage) {
  const key = 'cargoguard:collector-history:v1:' + endpoint
  let storage
  let state = { packets: [], persistent: false }
  try {
    storage = storageProvider()
    if (storage) {
      const saved = JSON.parse(storage.getItem(key) ?? '[]')
      state = {
        packets: Array.isArray(saved) ? orderReadings(saved.filter((packet) => isDated(packet, Date.now()))).slice(0, HISTORY_LIMIT) : [],
        persistent: true,
      }
    }
  } catch {
    storage = undefined
  }

  return {
    get current() { return state },
    record(readings, now) {
      const known = new Map(state.packets.map((packet) => [packetKey(packet), packet]))
      for (const packet of readings) {
        if (isDated(packet, now) && !known.has(packetKey(packet))) known.set(packetKey(packet), packet)
      }
      if (known.size === state.packets.length) return state
      const packets = orderReadings([...known.values()]).slice(0, HISTORY_LIMIT)
      if (packets.length === state.packets.length && packets.every((packet, index) => packet === state.packets[index])) return state
      let persistent = false
      try {
        if (storage) {
          storage.setItem(key, JSON.stringify(packets))
          persistent = true
        }
      } catch {
        // Sandboxed or quota-limited browsers still retain this page's history in memory.
      }
      state = { packets, persistent }
      return state
    },
  }
}

export function packetSource(packet) {
  return packet.test === true ? 'Virtual hardware' : packet.test === false ? 'Physical hardware' : 'Source unmarked'
}

export function groupHistory(packets, byBoot = false) {
  const groups = new Map()
  for (const packet of packets) {
    const id = JSON.stringify([packet.device, packet.test === true, byBoot ? packet.bootId : null])
    if (!groups.has(id)) groups.set(id, { id, packets: [] })
    groups.get(id).packets.push(packet)
  }
  return [...groups.values()].map((group) => {
    const first = group.packets[0]
    const source = first.test === true ? 'Virtual hardware'
      : group.packets.every((packet) => packet.test === false) ? 'Physical hardware' : 'Collector device'
    return { ...group, bootId: byBoot ? first.bootId : null, label: (first.device ?? 'Unknown device') + ' · ' + source }
  })
}

export function historyIncidents(packets) {
  return groupHistory(packets).flatMap(({ packets: rows }) => getIncidents(rows, rows[0]))
    .sort((a, b) => observedAt(b.packet) - observedAt(a.packet))
}

export function summarizeSession(packets) {
  const series = (name) => packets.map((packet) => packet[name]).filter(Number.isFinite)
  const range = (name) => {
    const values = series(name)
    return values.length ? [Math.min(...values), Math.max(...values)] : null
  }
  const times = packets.map(observedAt)
  return {
    first: Math.min(...times), last: Math.max(...times), count: packets.length,
    temperature: range('temperature'), humidity: range('humidity'),
    motionCount: packets.filter((packet) => ['acceleration', 'tilt', 'pitch', 'roll'].some((key) => Number.isFinite(packet[key]))).length,
    incidents: historyIncidents(packets).length,
  }
}

export function packetsCsv(packets) {
  const cell = (value) => {
    if (value == null) return ''
    if (typeof value !== 'string') return String(value)
    const needsEscape = /^[=+@-]/.test(value.trimStart()) || ['\t', '\r', '\n'].includes(value[0])
    const literal = needsEscape ? "'" + value : value
    return '"' + literal.replaceAll('"', '""') + '"'
  }
  const time = (value) => value == null ? null : new Date(value).toISOString()
  const header = 'device_id,source,boot_id,packet_seq,sampled_at_utc,received_at_utc,temperature_c,humidity_pct,acceleration_g,tilt_deg,pitch_deg,roll_deg,lid_open,shock_count,status,event'
  const rows = [...packets].reverse().map((packet) => [
    packet.device, packetSource(packet), packet.bootId, packet.sequence,
    time(packet.sampledAt), time(packet.receivedAt), packet.temperature, packet.humidity,
    packet.acceleration, packet.tilt, packet.pitch, packet.roll, packet.lid, packet.shocks, packet.status, packet.event,
  ].map(cell).join(','))
  return [header, ...rows].join('\r\n') + '\r\n'
}
