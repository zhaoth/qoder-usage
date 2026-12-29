import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { UsageDetailModel } from './protocol'

const base: UsageDetailModel = {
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
    models: [{ model: 'auto', credits: '180 Credits' }],
    lastActivity: '2026-12-29 14:03'
  },
  account: 'Enterprise · Test Org · tester@example.com',
  error: null,
  updatedClock: '14:05'
}

test('detail panel shows the quota, today and account rows', async () => {
  const view = await mount(panel, { host: mockHost({ requests: { 'usage.detail': base } }) })
  await view.settled()
  assert.deepEqual(view.errors, [])
  assert.ok(view.find({ text: 'Qoder 用量' }))
  assert.ok(view.find({ text: '已用 17%' }))
  assert.ok(view.find({ text: /4,381 Credits/ }))
  assert.ok(view.find({ text: /879 \/ 5,260 Credits/ }))
  assert.ok(view.find({ text: /21天9小时/ }))
  assert.ok(view.find({ text: /228\.04 Credits/ }))
  assert.ok(view.find({ text: /12 条回复 · 3 个会话/ }))
  assert.ok(view.find({ text: /Enterprise · Test Org · tester@example\.com/ }))
  await view.unmount()
})

test('refresh asks the worker for fresh data and posted updates redraw the panel', async () => {
  const inputs: unknown[] = []
  const view = await mount(panel, {
    host: mockHost({
      requests: {
        'usage.detail': async (input) => {
          inputs.push(input)
          return input.refresh
            ? { ...base, percentLabel: '已用 18%', percent: 18, remaining: '4,300 Credits' }
            : base
        }
      }
    })
  })
  await view.settled()
  assert.deepEqual(inputs, [{ refresh: false }])
  await view.press({ role: 'button', label: '刷新' })
  await view.settled()
  assert.deepEqual(inputs, [{ refresh: false }, { refresh: true }])
  assert.ok(view.find({ text: '已用 18%' }))
  assert.ok(view.find({ text: /4,300 Credits/ }))
  await view.post('usage.updated', {
    ...base,
    percentLabel: '已用 19%',
    percent: 19,
    remaining: '4,200 Credits'
  })
  assert.ok(view.find({ text: '已用 19%' }))
  assert.ok(view.find({ text: /4,200 Credits/ }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('a failed first request shows the error with a retry button', async () => {
  const view = await mount(panel, { host: mockHost({ requests: {} }) })
  await view.settled()
  assert.deepEqual(view.errors, [])
  assert.ok(view.find({ role: 'button', text: '重试' }))
  assert.ok(view.find({ text: /读取失败/ }))
  await view.unmount()
})

test('the daemon error is shown inside the panel on top of the today card', async () => {
  const view = await mount(panel, {
    host: mockHost({
      requests: {
        'usage.detail': {
          ...base,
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
      }
    })
  })
  await view.settled()
  assert.ok(view.find({ text: /未找到 Qoder CLI/ }))
  assert.ok(view.find({ text: '额度不可用' }))
  assert.ok(view.find({ text: /228\.04 Credits/ }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
