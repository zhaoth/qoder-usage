import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker'
import {
  findQoderCli,
  formatAmount,
  formatDuration,
  formatNumber,
  localDayKey,
  scanTranscripts,
  statusText,
  statusTone,
  statusTooltip,
  summarizeUsage,
  type StatusModel,
  type TranscriptCache
} from './worker'

const ENV_KEYS = [
  'QODER_USAGE_CLI',
  'QODER_USAGE_PROJECTS',
  'QODER_USAGE_INTERVAL_MS',
  'FAKE_NODE',
  'FAKE_SCRIPT'
]
const savedEnv = new Map<string, string | undefined>()
const tempDirs: string[] = []
let worker: TestWorker | undefined

function setEnv(key: string, value: string): void {
  if (!savedEnv.has(key)) savedEnv.set(key, process.env[key])
  process.env[key] = value
}

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'qoder-usage-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  if (worker) {
    await worker.deactivate()
    worker = undefined
  }
  for (const key of ENV_KEYS) {
    if (!savedEnv.has(key)) continue
    const value = savedEnv.get(key)
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
    savedEnv.delete(key)
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

const FAKE_DAEMON_SOURCE = (usageResponse: unknown): string => `
const usageResponse = ${JSON.stringify(usageResponse)};
let pending = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  pending += chunk;
  let index;
  while ((index = pending.indexOf('\\n')) >= 0) {
    const line = pending.slice(0, index);
    pending = pending.slice(index + 1);
    let message;
    try { message = JSON.parse(line); } catch { continue; }
    if (!message || message.type !== 'control_request') continue;
    const id = message.request_id;
    const type = message.request && message.request.type;
    const reply = (body) => process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response: body } }) + '\\n');
    if (type === 'daemon.initialize') reply({ daemon_protocol_version: 2, daemon_version: 'fake', capabilities: [] });
    else if (type === 'daemon.authenticate') reply({ authenticated: true });
    else if (type === 'daemon.get_usage_info') reply(usageResponse);
    else if (type === 'daemon.account_info') reply({ account: { name: 'tester@example.com', subscriptionType: 'Enterprise', organizationName: 'Test Org' } });
    else if (type === 'daemon.shutdown') { reply({}); process.exit(0); }
    else reply({});
  }
});
`

function makeFakeCli(usageResponse: unknown): string {
  const dir = makeTempDir()
  const script = join(dir, 'fake-daemon.cjs')
  writeFileSync(script, FAKE_DAEMON_SOURCE(usageResponse))
  const wrapper = join(dir, 'qoderclicn')
  writeFileSync(wrapper, '#!/bin/sh\nexec "$FAKE_NODE" "$FAKE_SCRIPT"\n')
  chmodSync(wrapper, 0o755)
  setEnv('FAKE_NODE', process.execPath)
  setEnv('FAKE_SCRIPT', script)
  return wrapper
}

async function startWorker(env: {
  cli: string
  projects?: string
  intervalMs?: number
}): Promise<TestWorker> {
  setEnv('QODER_USAGE_CLI', env.cli)
  setEnv('QODER_USAGE_PROJECTS', env.projects ?? 'none')
  setEnv('QODER_USAGE_INTERVAL_MS', String(env.intervalMs ?? 0))
  worker = await mountWorker(main, { host: mockHost() })
  return worker
}

async function waitFor(condition: () => boolean, timeoutMs = 6000): Promise<void> {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for condition')
    await new Promise<void>((resolve) => setTimeout(resolve, 15))
  }
}

type StatusCall = { id: string; text: string; tone: string; tooltip: string }

function lastStatusCall(w: TestWorker): StatusCall {
  const calls = w.host.callsOf('statusBar.update') as StatusCall[]
  assert.ok(calls.length >= 1, 'no statusBar.update call')
  return calls[calls.length - 1]
}

test('shows used percent and remaining credits from the Qoder CLI daemon', async () => {
  const expiresAt = Date.now() + ((21 * 24 + 10) * 60 + 1) * 60_000
  const cli = makeFakeCli({
    usage: {
      userId: 'u1',
      userType: 'enterprise',
      totalUsagePercentage: 0,
      isHighestTier: false,
      expiresAt,
      usageType: 'credits',
      isQuotaExceeded: false,
      orgResourcePackage: {
        used: 751,
        cap: 5260,
        remaining: 4509,
        percentage: 14,
        available: true,
        unit: 'credits'
      }
    },
    session: { total_credits: 0, model_usage: {} }
  })
  const w = await startWorker({ cli })
  const detail = await w.command('qoder-usage.show')
  const last = lastStatusCall(w)
  assert.equal(last.id, 'usage')
  assert.equal(last.text, 'Qoder 已用 15% · 余 4,509')
  assert.equal(last.tone, 'neutral')
  assert.match(last.tooltip, /^已用 751 \/ 5,260 Credits（15%） · 21天10小时 · 更新于 \d{2}:\d{2}$/)
  assert.ok(typeof detail === 'string')
  assert.match(detail, /^Qoder 用量（更新于 \d{2}:\d{2}）/)
  assert.match(detail, /共享资源包：已用 751 \/ 5,260 Credits（15%），剩余 4,509 Credits/)
  assert.match(detail, /账号：Enterprise · Test Org · tester@example\.com/)
  assert.deepEqual(w.refusals, [])
  assert.deepEqual(w.host.refusals, [])
})

test("adds today's credits to the status bar next to the quota", async () => {
  const now = Date.now()
  const projects = makeTempDir()
  mkdirSync(join(projects, 'proj-a'), { recursive: true })
  writeFileSync(
    join(projects, 'proj-a', 'session.jsonl'),
    `${JSON.stringify({
      type: 'assistant',
      timestamp: new Date(now - 60_000).toISOString(),
      sessionId: 's1',
      message: { id: 'm1', model: 'auto', role: 'assistant', usage: { credits: 12.5 } }
    })}\n`
  )
  const expiresAt = now + ((21 * 24 + 10) * 60 + 1) * 60_000
  const cli = makeFakeCli({
    usage: {
      expiresAt,
      isQuotaExceeded: false,
      orgResourcePackage: { used: 751, cap: 5260, remaining: 4509, available: true, unit: 'credits' }
    }
  })
  const w = await startWorker({ cli, projects })
  const detail = await w.command('qoder-usage.show')
  const last = lastStatusCall(w)
  assert.equal(last.text, 'Qoder 已用 15% · 余 4,509 · 今日 12.5')
  assert.equal(last.tone, 'neutral')
  assert.match(
    last.tooltip,
    /^已用 751 \/ 5,260 Credits（15%） · 21天10小时 · 今日 12\.5 Credits · 更新于 \d{2}:\d{2}$/
  )
  assert.ok(typeof detail === 'string' && detail.includes('今日：12.5 Credits · 1 条回复 · 1 个会话'))
  assert.deepEqual(w.refusals, [])
  assert.deepEqual(w.host.refusals, [])
})

test('falls back to today credits from Qoder transcripts when the daemon is off', async () => {
  const now = Date.now()
  const projects = makeTempDir()
  mkdirSync(join(projects, 'proj-a'), { recursive: true })
  const lines = [
    {
      type: 'assistant',
      timestamp: new Date(now - 60_000).toISOString(),
      sessionId: 's1',
      message: { id: 'm1', model: 'auto', role: 'assistant', usage: { credits: 3.5 } }
    },
    {
      type: 'user',
      timestamp: new Date(now - 30_000).toISOString(),
      sessionId: 's1',
      message: { role: 'user', content: 'hi' }
    },
    {
      type: 'assistant',
      timestamp: new Date(now - 10_000).toISOString(),
      sessionId: 's2',
      message: { id: 'm2', model: 'auto', role: 'assistant', usage: { credits: 4.25 } }
    },
    {
      type: 'assistant',
      timestamp: new Date(now - 26 * 3_600_000).toISOString(),
      sessionId: 's1',
      message: { id: 'm3', model: 'auto', role: 'assistant', usage: { credits: 99 } }
    }
  ]
  writeFileSync(
    join(projects, 'proj-a', 'session.jsonl'),
    `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`
  )
  const w = await startWorker({ cli: 'off', projects })
  const detail = await w.command('qoder-usage.show')
  const last = lastStatusCall(w)
  assert.equal(last.text, 'Qoder 今日 7.75 Credits')
  assert.equal(last.tone, 'neutral')
  assert.match(last.tooltip, /^今日 7\.75 Credits · 更新于 \d{2}:\d{2}$/)
  assert.ok(!last.tooltip.includes('读取失败'))
  assert.ok(typeof detail === 'string' && detail.includes('今日：7.75 Credits · 2 条回复 · 2 个会话'))
  assert.deepEqual(w.refusals, [])
  assert.deepEqual(w.host.refusals, [])
})

test('reports a missing Qoder CLI through the tooltip and logs, without refusals', async () => {
  const w = await startWorker({ cli: join(makeTempDir(), 'no-such-cli') })
  const detail = await w.command('qoder-usage.show')
  const last = lastStatusCall(w)
  assert.equal(last.text, 'Qoder 用量不可用')
  assert.equal(last.tone, 'neutral')
  assert.match(last.tooltip, /^额度读取失败：/)
  assert.ok(typeof detail === 'string' && detail.includes('额度读取失败：'))
  assert.ok(w.logs.some((line) => line.includes('无法启动 Qoder CLI')))
  assert.deepEqual(w.refusals, [])
  assert.deepEqual(w.host.refusals, [])
})

test('turns danger when the quota is used up and warning near the limit', async () => {
  const usedUp = makeFakeCli({
    usage: {
      expiresAt: Date.now() + 86_400_000,
      isQuotaExceeded: false,
      orgResourcePackage: { used: 5260, cap: 5260, remaining: 0, available: true, unit: 'credits' }
    }
  })
  const w = await startWorker({ cli: usedUp })
  await w.command('qoder-usage.show')
  const full = lastStatusCall(w)
  assert.match(full.text, /^Qoder 已用 100% · /)
  assert.match(full.text, /余 0$/)
  assert.equal(full.tone, 'danger')
  assert.match(full.tooltip, /额度已用尽/)
  await w.deactivate()
  worker = undefined

  const nearLimit = makeFakeCli({
    usage: {
      expiresAt: Date.now() + 86_400_000,
      orgResourcePackage: { used: 90, cap: 100, remaining: 10, available: true, unit: 'credits' }
    }
  })
  const w2 = await startWorker({ cli: nearLimit })
  await w2.command('qoder-usage.show')
  const near = lastStatusCall(w2)
  assert.equal(near.tone, 'warning')
  assert.match(near.text, /^Qoder 已用 90% · /)
  assert.deepEqual(w2.refusals, [])
})

test('sums personal plan quotas when there is no shared package', async () => {
  const expiresAt = Date.now() + ((2 * 24 + 5) * 60 + 1) * 60_000
  const cli = makeFakeCli({
    usage: {
      expiresAt,
      totalUsagePercentage: 0,
      userQuota: { total: 1000, used: 250, remaining: 750, unit: 'credits' },
      addOnQuota: { total: 500, used: 0, remaining: 500, unit: 'credits' }
    }
  })
  const w = await startWorker({ cli })
  const detail = await w.command('qoder-usage.show')
  const last = lastStatusCall(w)
  assert.equal(last.text, 'Qoder 已用 17% · 余 1,250')
  assert.equal(last.tone, 'neutral')
  assert.ok(typeof detail === 'string')
  assert.match(detail, /套餐：已用 250 \/ 1,000 Credits（25%），剩余 750 Credits/)
  assert.match(detail, /加量包：已用 0 \/ 500 Credits（0%），剩余 500 Credits/)
  assert.deepEqual(w.host.refusals, [])
})

test('refreshes on the configured interval and stops on deactivate', async () => {
  const cli = makeFakeCli({
    usage: { totalUsagePercentage: 42, expiresAt: Date.now() + 3_600_000 }
  })
  const w = await startWorker({ cli, intervalMs: 100 })
  await waitFor(() => w.host.callsOf('statusBar.update').length >= 2)
  const calls = w.host.callsOf('statusBar.update') as StatusCall[]
  assert.match(calls[calls.length - 1].text, /^Qoder 已用 42%/)
  await w.deactivate()
  worker = undefined
  await new Promise<void>((resolve) => setTimeout(resolve, 120))
  const settled = w.host.callsOf('statusBar.update').length
  await new Promise<void>((resolve) => setTimeout(resolve, 300))
  assert.equal(w.host.callsOf('statusBar.update').length, settled)
  assert.deepEqual(w.refusals, [])
})

test('summarizeUsage prefers the shared package over the stale total percentage', () => {
  const now = 1_800_000_000_000
  const summary = summarizeUsage(
    {
      totalUsagePercentage: 0,
      expiresAt: now + 1000,
      orgResourcePackage: {
        used: 751,
        cap: 5260,
        remaining: 4509,
        available: true,
        unit: 'credits'
      }
    },
    now
  )
  assert.ok(summary)
  assert.equal(summary.source, 'shared')
  assert.equal(summary.percent, 15)
  assert.equal(summary.remaining, 4509)
  assert.equal(summary.expiresAt, now + 1000)

  assert.equal(summarizeUsage({ totalUsagePercentage: 37 }, now)?.percent, 37)
  assert.equal(summarizeUsage({ userQuota: { total: 100, used: 100, available: true } }, now)?.exceeded, true)
  const almost = summarizeUsage(
    {
      orgResourcePackage: { used: 5259, cap: 5260, remaining: 1, available: true, unit: 'credits' }
    },
    now
  )
  assert.ok(almost)
  assert.equal(almost.percent, 99)
  assert.equal(almost.exceeded, false)
  assert.equal(statusTone(almost), 'warning')
  const usedUp = summarizeUsage(
    {
      orgResourcePackage: { used: 5260, cap: 5260, remaining: 0, available: true, unit: 'credits' }
    },
    now
  )
  assert.ok(usedUp)
  assert.equal(usedUp.percent, 100)
  assert.equal(usedUp.exceeded, true)
  assert.equal(statusTone(usedUp), 'danger')
  const almostPercent = summarizeUsage({ totalUsagePercentage: 99.6 }, now)
  assert.ok(almostPercent)
  assert.equal(almostPercent.percent, 99)
  assert.equal(almostPercent.exceeded, false)
  assert.equal(summarizeUsage({ totalUsagePercentage: 100 }, now)?.exceeded, true)
  assert.equal(
    summarizeUsage(
      {
        orgResourcePackage: { used: 1, cap: 10, available: false },
        userQuota: { total: 10, used: 2 }
      },
      now
    )?.source,
    'plan'
  )
  assert.equal(summarizeUsage(null, now), null)
  assert.equal(summarizeUsage({}, now), null)
})

test('formats durations, amounts and day keys', () => {
  assert.equal(formatDuration(0), '已到期')
  assert.equal(formatDuration(-5), '已到期')
  assert.equal(formatDuration(30_000), '1分')
  assert.equal(formatDuration(45 * 60_000), '45分')
  assert.equal(formatDuration((2 * 60 + 5) * 60_000), '2小时5分')
  assert.equal(formatDuration((3 * 24 + 4) * 60 * 60_000), '3天4小时')
  assert.equal(formatAmount(4509, 'credits'), '4,509 Credits')
  assert.equal(formatAmount(47.481, 'credits'), '47.48 Credits')
  assert.equal(formatAmount(1234.5, 'CNY'), '¥1,234.50')
  assert.equal(formatAmount(3, 'requests'), '3 requests')
  assert.equal(formatNumber(0.04), '0.04')
  assert.equal(localDayKey(new Date(2026, 11, 29, 23, 59).getTime()), '2026-12-29')
  const model: StatusModel = { quota: null, today: null, error: 'boom', updatedAt: 0 }
  assert.equal(statusText(model), 'Qoder 用量不可用')
  const tooltipModel: StatusModel = {
    quota: {
      source: 'shared',
      label: '共享资源包',
      used: 751,
      total: 5260,
      remaining: 4509,
      percent: 15,
      unit: 'credits',
      expiresAt: null,
      exceeded: false
    },
    today: {
      day: '2026-12-29',
      credits: 152.29,
      messages: 12,
      sessions: 7,
      models: [],
      lastAt: null
    },
    error: null,
    updatedAt: new Date(2026, 11, 29, 13, 47).getTime()
  }
  assert.equal(statusText(tooltipModel), 'Qoder 已用 15% · 余 4,509 · 今日 152.29')
  assert.equal(statusText({ ...tooltipModel, today: null }), 'Qoder 已用 15% · 余 4,509')
  assert.equal(
    statusText({ ...tooltipModel, quota: null, today: { ...tooltipModel.today!, credits: 7.75 } }),
    'Qoder 今日 7.75 Credits'
  )
  assert.equal(
    statusTooltip(tooltipModel, tooltipModel.updatedAt),
    '已用 751 / 5,260 Credits（15%） · 今日 152.29 Credits · 更新于 13:47'
  )
  const withExpiry: StatusModel = {
    ...tooltipModel,
    quota: {
      ...tooltipModel.quota!,
      expiresAt: tooltipModel.updatedAt + ((21 * 24 + 10) * 60_000) * 60
    }
  }
  assert.equal(
    statusTooltip(withExpiry, withExpiry.updatedAt),
    '已用 751 / 5,260 Credits（15%） · 21天10小时 · 今日 152.29 Credits · 更新于 13:47'
  )
  assert.equal(
    statusTooltip({ ...tooltipModel, quota: null, today: null, error: 'boom' }, tooltipModel.updatedAt),
    '额度读取失败：boom · 更新于 13:47'
  )
})

test('scanTranscripts reads only new lines and ignores unfinished ones', async () => {
  const dir = makeTempDir()
  const file = join(dir, 'session.jsonl')
  const now = Date.now()
  const today = (credits: number, session: string, model = 'auto'): string =>
    JSON.stringify({
      type: 'assistant',
      timestamp: new Date(now).toISOString(),
      sessionId: session,
      message: { id: `m-${credits}-${session}`, model, role: 'assistant', usage: { credits } }
    })
  const yesterday = JSON.stringify({
    type: 'assistant',
    timestamp: new Date(now - 26 * 3_600_000).toISOString(),
    sessionId: 'old',
    message: { model: 'auto', usage: { credits: 50 } }
  })
  writeFileSync(
    file,
    `${[yesterday, today(1.25, 's1'), 'not json', today(2.75, 's2', 'performance')].join('\n')}\n`
  )
  const cache: TranscriptCache = new Map()
  const first = await scanTranscripts(dir, cache, now)
  assert.ok(first)
  assert.equal(first.credits, 4)
  assert.equal(first.messages, 2)
  assert.equal(first.sessions, 2)
  assert.deepEqual(
    first.models.map((entry) => entry.model).sort(),
    ['auto', 'performance']
  )
  assert.equal(localDayKey(first.lastAt ?? 0), localDayKey(now))

  const next = today(5, 's3')
  appendFileSync(file, next.slice(0, 20))
  const partial = await scanTranscripts(dir, cache, now)
  assert.equal(partial?.credits, 4)
  appendFileSync(file, `${next.slice(20)}\n`)
  const complete = await scanTranscripts(dir, cache, now)
  assert.equal(complete?.credits, 9)
  assert.equal(complete?.sessions, 3)
  assert.equal(complete?.messages, 3)
})

test('findQoderCli follows the override and the install layout', () => {
  const home = makeTempDir()
  const env: Record<string, string | undefined> = { HOME: home, PATH: '' }
  assert.equal(findQoderCli(env), null)
  assert.equal(findQoderCli({ ...env, QODER_USAGE_CLI: '/opt/qoderclicn' }), '/opt/qoderclicn')
  assert.equal(findQoderCli({ ...env, QODER_USAGE_CLI: 'off' }), null)

  const binDir = join(home, '.qoder-cn', 'bin', 'qoderclicn')
  mkdirSync(binDir, { recursive: true })
  writeFileSync(join(binDir, 'qoderclicn-1.1.108'), '')
  writeFileSync(join(binDir, 'qoderclicn-1.10.0'), '')
  assert.equal(findQoderCli(env), join(binDir, 'qoderclicn-1.10.0'))

  writeFileSync(join(binDir, 'version.txt'), '1.1.108\n')
  assert.equal(findQoderCli(env), join(binDir, 'qoderclicn-1.1.108'))

  writeFileSync(join(binDir, 'qoderclicn'), '')
  assert.equal(findQoderCli(env), join(binDir, 'qoderclicn'))

  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  writeFileSync(join(home, '.local', 'bin', 'qoderclicn'), '')
  assert.equal(findQoderCli(env), join(home, '.local', 'bin', 'qoderclicn'))

  const pathDir = makeTempDir()
  writeFileSync(join(pathDir, 'qoderclicn'), '')
  const bareHome = makeTempDir()
  assert.equal(
    findQoderCli({ HOME: bareHome, PATH: `/nonexistent:${pathDir}` }),
    join(pathDir, 'qoderclicn')
  )
})
