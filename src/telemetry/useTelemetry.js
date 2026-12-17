import { useSyncExternalStore } from 'react'
import { createTelemetryService } from './service.js'

export const collectorEndpoint = import.meta.env.VITE_SIP_COLLECTOR_URL?.trim() || undefined
const service = createTelemetryService(collectorEndpoint)

export function useTelemetry() {
  const snapshot = useSyncExternalStore(service.subscribe, service.getSnapshot, service.getSnapshot)
  return { ...snapshot, refresh: service.refresh, selectSource: service.selectSource, updateDemo: service.updateDemo }
}
