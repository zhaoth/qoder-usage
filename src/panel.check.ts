import { defineCheck } from 'orca/testing'
import type { UsageDetailModel } from './protocol'

const withQuota: UsageDetailModel = {
  tone: 'neutral',
  percent: 17,
  percentLabel: '已用 17%',
  usedTotal: '879 / 5,260 Credits',
  remaining: '4,381 Credits',
  remainingTime: '21天9小时',
  expiresAt: '2027-01-20 00:00',
  exceeded: false,
  blocks: [
    {
      label: '共享资源包',
      summary: '已用 879 / 5,260 Credits（17%） · 剩余 4,381 Credits',
      exhausted: false
    }
  ],
  today: {
    credits: '228.04 Credits',
    messages: 12,
    sessions: 3,
    models: [
      { model: 'auto', credits: '180 Credits' },
      { model: 'performance', credits: '48.04 Credits' }
    ],
    lastActivity: '2026-12-29 14:03'
  },
  account: 'Enterprise · Test Org · tester@example.com',
  error: null,
  updatedClock: '14:05'
}

const daemonError: UsageDetailModel = {
  ...withQuota,
  percent: null,
  percentLabel: '额度不可用',
  usedTotal: null,
  remaining: null,
  remainingTime: null,
  expiresAt: null,
  blocks: [],
  account: null,
  error: '未找到 Qoder CLI'
}

const transcriptsOnly: UsageDetailModel = {
  ...daemonError,
  percentLabel: '暂无额度',
  error: null
}

export default defineCheck({
  'with-quota': { requests: { 'usage.detail': withQuota } },
  'daemon-error': { requests: { 'usage.detail': daemonError } },
  'transcripts-only': { requests: { 'usage.detail': transcriptsOnly } }
})
