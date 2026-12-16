import { useSyncExternalStore } from 'react'
import { createTelemetryService } from './service.js'

const service = createTelemetryService(import.meta.env.VITE_SIP_COLLECTOR_URL?.trim() || undefined)

export function useTelemetry() {
  const snapshot = useSyncExternalStore(service.subscribe, service.getSnapshot, service.getSnapshot)
  return { ...snapshot, refresh: service.refresh, selectSource: service.selectSource }
}
