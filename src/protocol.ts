// Types shared by the worker (src/worker.ts) and the detail panel (src/panel.tsx).

export type UsageDetailTone = 'neutral' | 'warning' | 'danger'

export type UsageDetailBlock = {
  label: string
  summary: string
  exhausted: boolean
}

export type UsageDetailModel = {
  tone: UsageDetailTone
  percent: number | null
  percentLabel: string
  usedTotal: string | null
  remaining: string | null
  remainingTime: string | null
  expiresAt: string | null
  exceeded: boolean
  blocks: UsageDetailBlock[]
  today: {
    credits: string | null
    messages: number
    sessions: number
    models: { model: string; credits: string }[]
    lastActivity: string | null
  } | null
  account: string | null
  error: string | null
  updatedClock: string
}

declare module 'orca' {
  interface PluginRequests {
    'usage.detail': { input: { refresh?: boolean }; output: UsageDetailModel }
  }
  interface PluginPanelEvents {
    'usage.updated': UsageDetailModel
  }
}
