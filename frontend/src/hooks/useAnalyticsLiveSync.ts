import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/services/api'

export type LiveConnectionState = 'live' | 'reconnecting' | 'polling' | 'paused'

interface UseAnalyticsLiveSyncOptions {
  onSync: () => void | Promise<void>
  enabled?: boolean
  fallbackPollMs?: number
  liveSafetyPollMs?: number
}

const SYNC_TRIGGER_EVENTS = new Set([
  'keycard_tap',
  'visit_updated',
  'churn_updated',
  'admin_notification',
  'pt_session_booked',
  'new_member_notification',
])

export function useAnalyticsLiveSync({
  onSync,
  enabled = true,
  fallbackPollMs = 15000,
  liveSafetyPollMs = 30000,
}: UseAnalyticsLiveSyncOptions) {
  const [isLiveEnabled, setIsLiveEnabled] = useState(enabled)
  const [rawConnectionState, setRawConnectionState] = useState<LiveConnectionState>('reconnecting')
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null)

  const onSyncRef = useRef(onSync)
  const lastSyncedMsRef = useRef<number>(0)
  const rawStateRef = useRef<LiveConnectionState>('reconnecting')

  useEffect(() => {
    onSyncRef.current = onSync
  }, [onSync])

  useEffect(() => {
    rawStateRef.current = rawConnectionState
  }, [rawConnectionState])

  const markSynced = useCallback(() => {
    const now = Date.now()
    lastSyncedMsRef.current = now
    setLastSyncedAt(new Date(now))
  }, [])

  useEffect(() => {
    if (!isLiveEnabled) return

    let ws: WebSocket | null = null
    let pingTimer: number | undefined
    let reconnectTimer: number | undefined
    let debounceTimer: number | undefined
    let pollTimer: number | undefined
    let hasOpenedOnce = false
    let unmounted = false

    const triggerSync = () => {
      if (unmounted) return
      void onSyncRef.current()
    }

    const scheduleDebouncedSync = () => {
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer)
      }
      debounceTimer = window.setTimeout(triggerSync, 400)
    }

    const resetPollTimer = (intervalMs: number) => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer)
      pollTimer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return
        triggerSync()
      }, intervalMs)
    }

    const connectWs = () => {
      if (unmounted) return
      try {
        ws = new WebSocket(api.getAccessLiveFeedWsUrl())

        ws.onopen = () => {
          if (unmounted) return
          hasOpenedOnce = true
          setRawConnectionState('live')
          resetPollTimer(liveSafetyPollMs)
          pingTimer = window.setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send('ping')
            }
          }, 25000)
        }

        ws.onmessage = (evt) => {
          try {
            const packet = JSON.parse(evt.data) as { event?: string }
            if (packet?.event && SYNC_TRIGGER_EVENTS.has(packet.event)) {
              scheduleDebouncedSync()
            }
          } catch {
            // ignore non-JSON frames
          }
        }

        ws.onclose = () => {
          if (pingTimer !== undefined) window.clearInterval(pingTimer)
          if (unmounted) return
          setRawConnectionState(hasOpenedOnce ? 'reconnecting' : 'polling')
          resetPollTimer(fallbackPollMs)
          reconnectTimer = window.setTimeout(connectWs, 3500)
        }

        ws.onerror = () => {
          ws?.close()
        }
      } catch {
        if (!unmounted) {
          setRawConnectionState('polling')
          resetPollTimer(fallbackPollMs)
          reconnectTimer = window.setTimeout(connectWs, 4000)
        }
      }
    }

    resetPollTimer(fallbackPollMs)
    connectWs()

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.hidden) return
      if (Date.now() - lastSyncedMsRef.current >= 5000) {
        triggerSync()
      }
    }

    const handleOnline = () => {
      triggerSync()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('online', handleOnline)

    return () => {
      unmounted = true
      if (pingTimer !== undefined) window.clearInterval(pingTimer)
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer)
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer)
      if (pollTimer !== undefined) window.clearInterval(pollTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('online', handleOnline)
      ws?.close()
    }
  }, [isLiveEnabled, fallbackPollMs, liveSafetyPollMs])

  const connectionState: LiveConnectionState = isLiveEnabled ? rawConnectionState : 'paused'

  return {
    connectionState,
    lastSyncedAt,
    isLiveEnabled,
    setIsLiveEnabled,
    markSynced,
  }
}
