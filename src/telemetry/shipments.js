import { historyIncidents, summarizeSession } from './history.js'
import { activeConditions, observedAt, packetKey } from './model.js'

export function loadShipments(key) {
  try {
    const rows = JSON.parse(globalThis.localStorage.getItem(key) ?? '[]')
    return { rows: Array.isArray(rows) ? rows : [], persistent: true }
  } catch {
    return { rows: [], persistent: false }
  }
}

export function saveShipments(key, rows) {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(rows))
    return { rows, persistent: true }
  } catch {
    return { rows, persistent: false }
  }
}

export function summarizeShipment(shipment, history, now) {
  const end = shipment.endedAt ?? now
  const throughPeriod = history.filter((packet) => {
    const time = observedAt(packet)
    return packet.test !== true && (shipment.endedAt == null ? time <= end : time < end)
  })
  const inWindow = (packet) => observedAt(packet) >= shipment.startedAt
  const packets = throughPeriod.filter(inWindow)
  const incidents = historyIncidents(throughPeriod).filter(({ packet }) => inWindow(packet))
  const shockPackets = new Set(incidents.filter(({ type }) => type === 'shock' || type === 'acceleration')
    .map(({ packet }) => packetKey(packet)))
  const previousLid = new Map()
  let lidOpenings = 0
  for (const packet of [...throughPeriod].reverse()) {
    if (packet.lid == null) continue
    if (inWindow(packet) && packet.lid && (packet.lidChanged || previousLid.get(packet.device) === false)) lidOpenings++
    previousLid.set(packet.device, packet.lid)
  }
  const excursions = { temperature: 0, humidity: 0 }
  for (const packet of packets) {
    for (const { type } of activeConditions(packet)) {
      if (type === 'temperature' || type === 'humidity') excursions[type]++
    }
  }
  return {
    packets, incidents, lidOpenings, excursions, shockDetections: shockPackets.size,
    duration: Math.max(0, end - shipment.startedAt),
    observations: packets.length ? summarizeSession(packets) : null,
    shockObserved: packets.some(({ impact, shocks, acceleration }) => impact != null || shocks != null || acceleration != null),
    lidObserved: packets.some(({ lid }) => lid != null),
  }
}
