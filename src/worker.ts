// Shows Qoder quota in Orca's status bar: used percentage, remaining amount and today's
// credits. Quota comes headlessly from the Qoder CLI SDK daemon (`qoderclicn --sdk`);
// when the daemon is unavailable the item falls back to today's credits scanned from Qoder's
// local transcripts (`~/.qoder-cn/projects/**/*.jsonl`).
import type { OrcaWorkerApi } from 'orca/worker'
import type { UsageDetailModel, UsageDetailTone } from './protocol'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import type { Dirent } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const ITEM_ID = 'usage'
const COMMAND_ID = 'qoder-usage.show'
const PANEL_ID = 'detail'
const DEFAULT_INTERVAL_MS = 60_000
const DAEMON_TIMEOUT_MS = 12_000
const PANEL_OPEN_TIMEOUT_MS = 10_000
const DETAIL_STALE_MS = 10_000
const TEXT_MAX = 64
const TOOLTIP_MAX = 256

type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value))
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

function unrefTimer(handle: unknown): void {
  const timer = handle as { unref?: () => void } | null
  if (timer && typeof timer.unref === 'function') timer.unref()
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

// ---------------------------------------------------------------------------
// Finding the Qoder CLI

function compareVersions(a: string, b: string): number {
  const left = a.split(/[^0-9]+/).filter((part) => part.length > 0)
  const right = b.split(/[^0-9]+/).filter((part) => part.length > 0)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const x = Number.parseInt(left[index] ?? '0', 10)
    const y = Number.parseInt(right[index] ?? '0', 10)
    if (x !== y) return x - y
  }
  return 0
}

export function findQoderCli(env: Record<string, string | undefined> = process.env): string | null {
  const override = env.QODER_USAGE_CLI?.trim()
  if (override === 'off' || override === 'none') return null
  if (override) return override

  const home = env.HOME || homedir()
  const binDir = join(home, '.qoder-cn', 'bin', 'qoderclicn')
  const direct = [join(home, '.local', 'bin', 'qoderclicn'), join(binDir, 'qoderclicn')]
  for (const candidate of direct) {
    if (existsSync(candidate)) return candidate
  }

  let entries: string[] = []
  try {
    entries = readdirSync(binDir)
  } catch {
    entries = []
  }
  if (entries.includes('version.txt')) {
    try {
      const pinnedVersion = readFileSync(join(binDir, 'version.txt'), 'utf8').trim()
      if (pinnedVersion) {
        const pinned = join(binDir, `qoderclicn-${pinnedVersion}`)
        if (existsSync(pinned)) return pinned
      }
    } catch {
      // fall through to the versioned listing
    }
  }
  const versioned = entries
    .filter((name) => name.startsWith('qoderclicn-'))
    .sort((a, b) => compareVersions(b.slice('qoderclicn-'.length), a.slice('qoderclicn-'.length)))
  if (versioned.length > 0) return join(binDir, versioned[0])

  const pathEnv = env.PATH ?? ''
  const separator = process.platform === 'win32' ? ';' : ':'
  for (const dir of pathEnv.split(separator)) {
    if (!dir) continue
    const candidate = join(dir, 'qoderclicn')
    if (existsSync(candidate)) return candidate
  }
  return null
}

// ---------------------------------------------------------------------------
// Asking the Qoder CLI SDK daemon for quota

export type DaemonResult = {
  usage: JsonObject | null
  usageError: string | null
  account: JsonObject | null
}

let activeChild: { kill(signal?: string): boolean } | null = null

export function fetchQoderUsage(
  bin: string,
  timeoutMs: number = DAEMON_TIMEOUT_MS
): Promise<DaemonResult> {
  return new Promise<DaemonResult>((resolve, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, ['--sdk'], { env: process.env })
    } catch (caught) {
      reject(toError(caught))
      return
    }
    activeChild = child
    let done = false
    let buffer = ''
    let stderrText = ''
    const stdoutDecoder = new TextDecoder()
    const stderrDecoder = new TextDecoder()
    const pending = new Map<
      string,
      { resolve: (value: JsonObject) => void; reject: (error: Error) => void }
    >()

    const settle = (finish: () => void): void => {
      if (done) return
      done = true
      clearTimeout(deadline)
      if (activeChild === child) activeChild = null
      for (const entry of pending.values()) entry.reject(new Error('Qoder CLI 已关闭'))
      pending.clear()
      // Ask the daemon to stop, then make sure it is gone shortly after.
      try {
        child.stdin?.write(
          `${JSON.stringify({ type: 'control_request', request_id: 'shutdown', request: { type: 'daemon.shutdown' } })}\n`
        )
      } catch {
        // already closed
      }
      try {
        child.stdin?.end()
      } catch {
        // already closed
      }
      setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // already gone
        }
      }, 400)
      try {
        child.unref()
      } catch {
        // ignore
      }
      finish()
    }
    const fail = (error: Error): void => settle(() => reject(error))
    const succeed = (value: DaemonResult): void => settle(() => resolve(value))

    const deadline = setTimeout(
      () => fail(new Error(`Qoder CLI 在 ${timeoutMs} 毫秒内没有响应`)),
      timeoutMs
    )

    const request = (id: string, body: JsonObject): Promise<JsonObject> =>
      new Promise<JsonObject>((resolveRequest, rejectRequest) => {
        pending.set(id, { resolve: resolveRequest, reject: rejectRequest })
        try {
          const stdin = child.stdin
          if (!stdin) throw new Error('Qoder CLI 没有标准输入')
          stdin.write(`${JSON.stringify({ type: 'control_request', request_id: id, request: body })}\n`)
        } catch (caught) {
          pending.delete(id)
          rejectRequest(toError(caught))
        }
      })

    const handleLine = (line: string): void => {
      let frame: JsonObject | null = null
      try {
        frame = asObject(JSON.parse(line))
      } catch {
        return
      }
      if (!frame || frame.type !== 'control_response') return
      const response = asObject(frame.response)
      if (!response) return
      const id = asString(response.request_id)
      if (id === null) return
      const entry = pending.get(id)
      if (!entry) return
      pending.delete(id)
      if (response.subtype === 'success') {
        entry.resolve(asObject(response.response) ?? {})
      } else {
        const code = asString(response.code)
        const message = asString(response.error) ?? 'Qoder CLI 请求失败'
        entry.reject(new Error(code ? `${code}: ${message}` : message))
      }
    }

    child.stdout?.on('data', (chunk: Uint8Array) => {
      buffer += stdoutDecoder.decode(chunk, { stream: true })
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (line) handleLine(line)
        index = buffer.indexOf('\n')
      }
    })
    child.stdout?.on('error', () => {})
    child.stderr?.on('data', (chunk: Uint8Array) => {
      if (stderrText.length < 500) stderrText += stderrDecoder.decode(chunk, { stream: true })
    })
    child.stderr?.on('error', () => {})
    child.stdin?.on?.('error', () => {})
    child.on('error', (error: Error) => fail(new Error(`无法启动 Qoder CLI：${error.message}`)))
    child.on('exit', (code: number | null) => {
      if (done) return
      const detail = stderrText.trim()
      fail(
        new Error(
          `Qoder CLI 提前退出（code ${code ?? '?'}）${detail ? `：${truncate(detail, 200)}` : ''}`
        )
      )
    })

    void (async () => {
      try {
        await request('init', {
          type: 'daemon.initialize',
          daemon_protocol_version: 2,
          sdk_version: '0.1.0',
          sdk_language: 'node',
          capabilities: ['multi_session_v2']
        })
        const auth = await request('auth', {
          type: 'daemon.authenticate',
          auth: { type: 'qodercli' }
        })
        if (auth.authenticated !== true) throw new Error('Qoder CLI 未登录')
        const info = await request('usage', { type: 'daemon.get_usage_info' })
        let account: JsonObject | null = null
        try {
          const acc = await request('account', { type: 'daemon.account_info' })
          account = asObject(acc.account)
        } catch {
          account = null
        }
        succeed({
          usage: asObject(info.usage),
          usageError: asString(info.usage_error),
          account
        })
      } catch (caught) {
        fail(toError(caught))
      }
    })()
  })
}

// ---------------------------------------------------------------------------
// Turning the raw quota payload into what the status bar shows

export type QuotaSummary = {
  source: 'shared' | 'plan' | 'percent'
  label: string
  used: number | null
  total: number | null
  remaining: number | null
  percent: number
  unit: string
  expiresAt: number | null
  exceeded: boolean
}

function percentOf(used: number, total: number): number {
  if (total <= 0) return 0
  // 100% and danger are reserved for a quota that is actually used up.
  if (used >= total) return 100
  return clamp(Math.ceil((used * 100) / total), 0, 99)
}

function pickUnit(u: JsonObject): string {
  return (
    asString(u.unit) ??
    asString(asObject(u.userQuota)?.unit) ??
    asString(asObject(u.user_quota)?.unit) ??
    asString(asObject(u.orgResourcePackage)?.unit) ??
    asString(asObject(u.org_resource_package)?.unit) ??
    asString(asObject(u.addOnQuota)?.unit) ??
    asString(asObject(u.add_on_quota)?.unit) ??
    'credits'
  )
}

function usableBlock(block: JsonObject | null, nowMs: number): JsonObject | null {
  if (!block || block.available === false) return null
  const ownExpiry = asNumber(block.expiresAt) ?? asNumber(block.expires_at)
  if (ownExpiry !== null && ownExpiry <= nowMs) return null
  return block
}

function planBlocks(u: JsonObject, nowMs: number): JsonObject[] {
  const blocks: JsonObject[] = []
  const keys = ['userQuota', 'user_quota', 'addOnQuota', 'add_on_quota']
  for (const key of keys) {
    const block = usableBlock(asObject(u[key]), nowMs)
    if (block) blocks.push(block)
  }
  const dedicated = u.dedicatedResourcePackages ?? u.dedicated_resource_packages
  if (Array.isArray(dedicated)) {
    for (const item of dedicated) {
      const block = usableBlock(asObject(item), nowMs)
      if (block) blocks.push(block)
    }
  }
  return blocks
}

export function summarizeUsage(usage: unknown, nowMs: number): QuotaSummary | null {
  const u = asObject(usage)
  if (!u) return null
  const expiresAt = asNumber(u.expiresAt) ?? asNumber(u.expires_at)
  const exceededFlag = u.isQuotaExceeded === true || u.is_quota_exceeded === true
  const topUnit = pickUnit(u)

  const shared = usableBlock(
    asObject(u.orgResourcePackage) ?? asObject(u.org_resource_package),
    nowMs
  )
  if (shared) {
    const total = asNumber(shared.cap) ?? asNumber(shared.total)
    const used = asNumber(shared.used)
    if (total !== null && total > 0 && used !== null) {
      const remaining = Math.max(0, asNumber(shared.remaining) ?? total - used)
      return {
        source: 'shared',
        label: '共享资源包',
        used,
        total,
        remaining,
        percent: percentOf(used, total),
        unit: asString(shared.unit) ?? topUnit,
        expiresAt,
        exceeded: exceededFlag || remaining <= 0
      }
    }
  }

  const blocks = planBlocks(u, nowMs)
  let used = 0
  let total = 0
  let unit: string | null = null
  for (const block of blocks) {
    const blockTotal = asNumber(block.total) ?? asNumber(block.cap)
    const blockUsed = asNumber(block.used)
    if (blockTotal === null || blockTotal <= 0 || blockUsed === null) continue
    used += blockUsed
    total += blockTotal
    unit = unit ?? asString(block.unit)
  }
  if (total > 0) {
    const remaining = Math.max(0, total - used)
    return {
      source: 'plan',
      label: '套餐',
      used,
      total,
      remaining,
      percent: percentOf(used, total),
      unit: unit ?? topUnit,
      expiresAt,
      exceeded: exceededFlag || remaining <= 0
    }
  }

  const percentage = asNumber(u.totalUsagePercentage) ?? asNumber(u.total_usage_percentage)
  if (percentage !== null) {
    const percent = percentage >= 100 ? 100 : clamp(Math.round(percentage), 0, 99)
    return {
      source: 'percent',
      label: '用量',
      used: null,
      total: null,
      remaining: null,
      percent,
      unit: topUnit,
      expiresAt,
      exceeded: exceededFlag || percent >= 100
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Formatting

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function money(value: number): string {
  return `¥${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

type UnitKind = 'credits' | 'money' | 'other'

function unitKind(unit: string): UnitKind {
  const normalized = unit.trim().toLowerCase()
  if (
    normalized === 'cny' ||
    normalized === 'rmb' ||
    normalized === 'yuan' ||
    normalized === '¥' ||
    normalized === '元'
  ) {
    return 'money'
  }
  if (normalized === '' || normalized === 'credit' || normalized === 'credits') return 'credits'
  return 'other'
}

export function formatAmount(value: number, unit: string): string {
  const kind = unitKind(unit)
  if (kind === 'money') return money(value)
  if (kind === 'other') return `${formatNumber(value)} ${unit.trim()}`
  return `${formatNumber(value)} Credits`
}

function formatRange(used: number, total: number, unit: string): string {
  const kind = unitKind(unit)
  if (kind === 'money') return `${money(used)} / ${money(total)}`
  if (kind === 'other') return `${formatNumber(used)} / ${formatNumber(total)} ${unit.trim()}`
  return `${formatNumber(used)} / ${formatNumber(total)} Credits`
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return '已到期'
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return `${Math.max(1, minutes)}分`
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return `${days}天${hours}小时`
  return `${hours}小时${mins}分`
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

export function localDayKey(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function formatClock(ms: number): string {
  const date = new Date(ms)
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function formatDateTime(ms: number): string {
  const date = new Date(ms)
  return `${localDayKey(ms)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

// ---------------------------------------------------------------------------
// Today's usage from Qoder's local transcripts

export type TodayModel = { model: string; credits: number; messages: number }

export type TodayUsage = {
  day: string
  credits: number
  messages: number
  sessions: number
  models: TodayModel[]
  lastAt: number | null
}

type ModelAgg = { credits: number; messages: number }

type DayAgg = {
  credits: number
  messages: number
  sessions: Set<string>
  models: Record<string, ModelAgg>
  lastAt: number | null
}

export type TranscriptEntry = {
  mtimeMs: number
  size: number
  offset: number
  days: Map<string, DayAgg>
}

export type TranscriptCache = Map<string, TranscriptEntry>

const textEncoder = new TextEncoder()

function startOfLocalDay(ms: number): number {
  const date = new Date(ms)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function applyRecord(record: JsonObject, entry: TranscriptEntry, fallbackSession: string): void {
  if (record.type !== 'assistant') return
  const message = asObject(record.message)
  const usage = asObject(message?.usage)
  if (!message || !usage) return
  const credits = asNumber(usage.credits)
  if (credits === null) return
  const timestamp = typeof record.timestamp === 'string' ? Date.parse(record.timestamp) : Number.NaN
  if (!Number.isFinite(timestamp)) return
  const day = localDayKey(timestamp)
  let aggregate = entry.days.get(day)
  if (!aggregate) {
    aggregate = { credits: 0, messages: 0, sessions: new Set(), models: {}, lastAt: null }
    entry.days.set(day, aggregate)
  }
  aggregate.credits += credits
  aggregate.messages += 1
  aggregate.sessions.add(asString(record.sessionId) ?? fallbackSession)
  const model = asString(message.model) ?? 'unknown'
  const modelAggregate = aggregate.models[model] ?? { credits: 0, messages: 0 }
  modelAggregate.credits += credits
  modelAggregate.messages += 1
  aggregate.models[model] = modelAggregate
  aggregate.lastAt =
    aggregate.lastAt === null ? timestamp : Math.max(aggregate.lastAt, timestamp)
}

async function listJsonlFiles(root: string): Promise<string[]> {
  const files: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    let entries: Dirent[]
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (depth < 4 && !entry.name.startsWith('.')) await walk(join(dir, entry.name), depth + 1)
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(join(dir, entry.name))
      }
    }
  }
  await walk(root, 0)
  return files
}

async function readAppended(
  file: string,
  info: { size: number; mtimeMs: number },
  entry: TranscriptEntry,
  fallbackSession: string
): Promise<void> {
  entry.mtimeMs = info.mtimeMs
  entry.size = info.size
  if (info.size <= entry.offset) return
  const length = info.size - entry.offset
  const buffer = new Uint8Array(length)
  const handle = await open(file, 'r')
  let bytesRead = 0
  try {
    const result = await handle.read(buffer, 0, length, entry.offset)
    bytesRead = result.bytesRead
  } finally {
    await handle.close()
  }
  if (bytesRead <= 0) return
  const text = new TextDecoder().decode(buffer.subarray(0, bytesRead))
  let consumedChars = 0
  const lastNewline = text.lastIndexOf('\n')
  if (lastNewline >= 0) {
    const complete = text.slice(0, lastNewline)
    for (const line of complete.split('\n')) {
      if (!line.includes('"credits"')) continue
      let record: JsonObject | null = null
      try {
        record = asObject(JSON.parse(line))
      } catch {
        record = null
      }
      if (record) applyRecord(record, entry, fallbackSession)
    }
    consumedChars = lastNewline + 1
  }
  const tail = text.slice(consumedChars)
  if (tail.trim().length > 0) {
    // A final line without its newline is complete when it parses; otherwise wait for more.
    try {
      const record = asObject(JSON.parse(tail))
      if (record) {
        applyRecord(record, entry, fallbackSession)
        consumedChars = text.length
      }
    } catch {
      // still growing
    }
  }
  if (consumedChars > 0) {
    entry.offset += textEncoder.encode(text.slice(0, consumedChars)).length
  }
}

export async function scanTranscripts(
  root: string,
  cache: TranscriptCache,
  nowMs: number
): Promise<TodayUsage | null> {
  if (!existsSync(root)) return null
  const files = await listJsonlFiles(root)
  const listed = new Set(files)
  for (const file of [...cache.keys()]) {
    if (!listed.has(file)) cache.delete(file)
  }
  const dayStart = startOfLocalDay(nowMs)
  for (const file of files) {
    let info: { size: number; mtimeMs: number }
    try {
      info = await stat(file)
    } catch {
      continue
    }
    if (info.mtimeMs < dayStart) {
      cache.delete(file)
      continue
    }
    const fallbackSession = basename(file, '.jsonl')
    let entry = cache.get(file)
    if (entry && entry.size === info.size && entry.mtimeMs === info.mtimeMs) continue
    if (!entry || info.size < entry.offset) {
      entry = { mtimeMs: info.mtimeMs, size: 0, offset: 0, days: new Map() }
      cache.set(file, entry)
    }
    try {
      await readAppended(file, info, entry, fallbackSession)
    } catch {
      // Unreadable or vanished between listing and reading: skip this round.
    }
  }

  const today = localDayKey(nowMs)
  let credits = 0
  let messages = 0
  let lastAt: number | null = null
  const sessions = new Set<string>()
  const models: Record<string, ModelAgg> = {}
  for (const entry of cache.values()) {
    for (const key of [...entry.days.keys()]) {
      if (key !== today) entry.days.delete(key)
    }
    const aggregate = entry.days.get(today)
    if (!aggregate) continue
    credits += aggregate.credits
    messages += aggregate.messages
    for (const session of aggregate.sessions) sessions.add(session)
    for (const [model, value] of Object.entries(aggregate.models)) {
      const target = models[model] ?? { credits: 0, messages: 0 }
      target.credits += value.credits
      target.messages += value.messages
      models[model] = target
    }
    if (aggregate.lastAt !== null) {
      lastAt = lastAt === null ? aggregate.lastAt : Math.max(lastAt, aggregate.lastAt)
    }
  }
  const modelList = Object.entries(models)
    .map(([model, value]) => ({ model, credits: value.credits, messages: value.messages }))
    .sort((a, b) => b.credits - a.credits || a.model.localeCompare(b.model))
  return { day: today, credits, messages, sessions: sessions.size, models: modelList, lastAt }
}

// ---------------------------------------------------------------------------
// What the status bar item and the command say

export type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export type StatusModel = {
  quota: QuotaSummary | null
  today: TodayUsage | null
  error: string | null
  updatedAt: number
}

export function statusTone(quota: QuotaSummary | null): StatusTone {
  if (!quota) return 'neutral'
  if (quota.exceeded || quota.percent >= 100) return 'danger'
  if (quota.percent >= 85) return 'warning'
  return 'neutral'
}

export function statusText(model: StatusModel): string {
  const { quota, today } = model
  if (quota) return truncate(`Qoder ${quota.percent}%`, TEXT_MAX)
  if (today && today.credits > 0) return truncate(`Qoder 今日 ${formatNumber(today.credits)}`, TEXT_MAX)
  return 'Qoder 用量不可用'
}

// The status bar stays short and the hover tooltip is only a hint: everything else lives in the
// detail panel, which opens in the right sidebar when the item is clicked.
export function statusTooltip(model: StatusModel): string {
  const tooltip = !model.quota && model.error ? '额度读取失败，点击查看详情' : '点击查看用量详情'
  return truncate(tooltip, TOOLTIP_MAX)
}

export type UsageBlock = {
  label: string
  used: number
  total: number
  unit: string
  remaining: number
  percent: number
  exhausted: boolean
}

export function usageBlocks(usage: JsonObject | null, nowMs: number): UsageBlock[] {
  const u = asObject(usage)
  if (!u) return []
  const blocks: UsageBlock[] = []
  const add = (label: string, raw: JsonObject | null): void => {
    const block = usableBlock(raw, nowMs)
    if (!block) return
    const total = asNumber(block.total) ?? asNumber(block.cap)
    const used = asNumber(block.used)
    if (total === null || total <= 0 || used === null) return
    const unit = asString(block.unit) ?? pickUnit(u)
    const remaining = Math.max(0, asNumber(block.remaining) ?? total - used)
    blocks.push({
      label,
      used,
      total,
      unit,
      remaining,
      percent: percentOf(used, total),
      exhausted: remaining <= 0
    })
  }
  add('共享资源包', asObject(u.orgResourcePackage) ?? asObject(u.org_resource_package))
  add('套餐', asObject(u.userQuota) ?? asObject(u.user_quota))
  add('加量包', asObject(u.addOnQuota) ?? asObject(u.add_on_quota))
  const dedicated = u.dedicatedResourcePackages ?? u.dedicated_resource_packages
  if (Array.isArray(dedicated)) {
    dedicated.forEach((item, index) => {
      const label = dedicated.length > 1 ? `专属资源包 ${index + 1}` : '专属资源包'
      add(label, asObject(item))
    })
  }
  return blocks
}

export function describeBlocks(usage: JsonObject | null, nowMs: number): string[] {
  return usageBlocks(usage, nowMs).map((block) => {
    let line = `${block.label}：已用 ${formatRange(block.used, block.total, block.unit)}（${block.percent}%），剩余 ${formatAmount(block.remaining, block.unit)}`
    if (block.exhausted) line += '（已用尽）'
    return line
  })
}

function describeAccount(account: JsonObject | null): string | null {
  if (!account) return null
  const parts: string[] = []
  const kind = asString(account.subscriptionType) ?? asString(account.userType)
  const organization = asString(account.organizationName)
  const name = asString(account.name)
  if (kind) parts.push(kind)
  if (organization) parts.push(organization)
  if (name) parts.push(name)
  return parts.length > 0 ? `账号：${parts.join(' · ')}` : null
}

export function buildDetail(
  model: StatusModel,
  usageRaw: JsonObject | null,
  account: JsonObject | null,
  nowMs: number
): string {
  const { quota, today, error, updatedAt } = model
  const lines: string[] = [`Qoder 用量（更新于 ${formatClock(updatedAt)}）`]
  const blocks = describeBlocks(usageRaw, nowMs)
  if (blocks.length > 0) lines.push(...blocks)
  else if (quota) lines.push(`已用 ${quota.percent}%`)
  if (quota && quota.expiresAt !== null) {
    lines.push(
      `有效期至 ${formatDateTime(quota.expiresAt)}（${formatDuration(quota.expiresAt - nowMs)}）`
    )
  }
  if (quota && quota.exceeded) lines.push('额度已用尽')
  const accountLine = describeAccount(account)
  if (accountLine) lines.push(accountLine)
  if (today) {
    if (today.credits > 0) {
      lines.push(
        `今日：${formatAmount(today.credits, 'credits')} · ${today.messages} 条回复 · ${today.sessions} 个会话`
      )
      if (today.models.length > 0) {
        const top = today.models
          .slice(0, 4)
          .map((entry) => `${entry.model} ${formatAmount(entry.credits, 'credits')}`)
        lines.push(`今日模型：${top.join(' · ')}`)
      }
    } else {
      lines.push('今日：暂无使用')
    }
    if (today.lastAt !== null) lines.push(`最近活动：${formatDateTime(today.lastAt)}`)
  }
  if (error) lines.push(`额度读取失败：${error}`)
  if (!quota && !error) lines.push('额度：暂无数据')
  return lines.join('\n')
}

function detailTone(quota: QuotaSummary | null): UsageDetailTone {
  const tone = statusTone(quota)
  return tone === 'warning' || tone === 'danger' ? tone : 'neutral'
}

export function buildUsageDetail(
  model: StatusModel,
  usageRaw: JsonObject | null,
  account: JsonObject | null,
  nowMs: number
): UsageDetailModel {
  const { quota, today, error, updatedAt } = model
  const blocks = usageBlocks(usageRaw, nowMs).map((block) => {
    let summary = `已用 ${formatRange(block.used, block.total, block.unit)}（${block.percent}%） · 剩余 ${formatAmount(block.remaining, block.unit)}`
    if (block.exhausted) summary += '（已用尽）'
    return { label: block.label, summary, exhausted: block.exhausted }
  })
  const used = quota ? quota.used : null
  const total = quota ? quota.total : null
  const usedTotal =
    quota && quota.source !== 'percent' && used !== null && total !== null
      ? formatRange(used, total, quota.unit)
      : null
  let percentLabel = '暂无额度'
  if (quota) percentLabel = `已用 ${quota.percent}%`
  else if (error) percentLabel = '额度不可用'
  const accountLine = describeAccount(account)
  return {
    tone: detailTone(quota),
    percent: quota ? quota.percent : null,
    percentLabel,
    usedTotal,
    remaining: quota && quota.remaining !== null ? formatAmount(quota.remaining, quota.unit) : null,
    remainingTime: quota && quota.expiresAt !== null ? formatDuration(quota.expiresAt - nowMs) : null,
    expiresAt: quota && quota.expiresAt !== null ? formatDateTime(quota.expiresAt) : null,
    exceeded: quota ? quota.exceeded : false,
    blocks,
    today: today
      ? {
          credits: today.credits > 0 ? formatAmount(today.credits, 'credits') : null,
          messages: today.messages,
          sessions: today.sessions,
          models: today.models.slice(0, 4).map((entry) => ({
            model: entry.model,
            credits: formatAmount(entry.credits, 'credits')
          })),
          lastActivity: today.lastAt !== null ? formatDateTime(today.lastAt) : null
        }
      : null,
    account: accountLine ? accountLine.replace(/^账号：/, '') : null,
    error,
    updatedClock: formatClock(updatedAt)
  }
}

// ---------------------------------------------------------------------------
// Opening the detail panel from the status bar click

type ProcessResult = { code: number | null; stdout: string; stderr: string }

function runProcess(
  command: string,
  args: readonly string[],
  timeoutMs: number
): Promise<ProcessResult> {
  return new Promise<ProcessResult>((resolve, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(command, args, { env: process.env })
    } catch (caught) {
      reject(toError(caught))
      return
    }
    let done = false
    let stdout = ''
    let stderr = ''
    const outDecoder = new TextDecoder()
    const errDecoder = new TextDecoder()
    const finish = (action: () => void): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      action()
    }
    const timer = setTimeout(() => {
      finish(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // already gone
        }
        reject(new Error(`${basename(command)} 在 ${timeoutMs} 毫秒内没有响应`))
      })
    }, timeoutMs)
    unrefTimer(timer)
    child.stdout?.on('data', (chunk: Uint8Array) => {
      if (stdout.length < 200_000) stdout += outDecoder.decode(chunk, { stream: true })
    })
    child.stdout?.on('error', () => {})
    child.stderr?.on('data', (chunk: Uint8Array) => {
      if (stderr.length < 20_000) stderr += errDecoder.decode(chunk, { stream: true })
    })
    child.stderr?.on('error', () => {})
    child.on('error', (error: Error) => finish(() => reject(error)))
    child.on('exit', (code: number | null) => finish(() => resolve({ code, stdout, stderr })))
  })
}

export function orcaCliCommand(env: Record<string, string | undefined> = process.env): string {
  const configured = env.ORCA_CLI_COMMAND?.trim()
  if (configured) return configured
  const bundled = '/Applications/Orca.app/Contents/Resources/bin/orca'
  if (process.platform === 'darwin' && existsSync(bundled)) return bundled
  return 'orca'
}

export function pickQoderUsagePluginKey(plugins: unknown): string | null {
  if (!Array.isArray(plugins)) return null
  const candidates: { key: string; status: string | null; isDev: boolean }[] = []
  for (const raw of plugins) {
    const entry = asObject(raw)
    if (!entry) continue
    const key = asString(entry.pluginKey)
    if (!key || !(key === 'qoder-usage' || key.endsWith('.qoder-usage'))) continue
    candidates.push({ key, status: asString(entry.status), isDev: entry.isDev === true })
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => {
    const running = Number(b.status === 'running') - Number(a.status === 'running')
    if (running !== 0) return running
    const dev = Number(b.isDev) - Number(a.isDev)
    if (dev !== 0) return dev
    return a.key.localeCompare(b.key)
  })
  return candidates[0].key
}

export async function openDetailPanel(
  log: (message: string) => void,
  cache: { key: string | null },
  env: Record<string, string | undefined> = process.env
): Promise<boolean> {
  const cli = orcaCliCommand(env)
  const run = (args: readonly string[]): Promise<ProcessResult> =>
    runProcess(cli, args, PANEL_OPEN_TIMEOUT_MS)
  const describeFailure = (result: ProcessResult): string => {
    const detail = (result.stderr || result.stdout).trim()
    return detail ? truncate(detail, 200) : `退出码 ${result.code ?? '?'}`
  }
  try {
    if (!cache.key) {
      const listed = await run(['plugin', 'list', '--json'])
      if (listed.code !== 0) throw new Error(`plugin list 失败：${describeFailure(listed)}`)
      let parsed: unknown = null
      try {
        parsed = JSON.parse(listed.stdout) as unknown
      } catch {
        parsed = null
      }
      const plugins = asObject(asObject(parsed)?.result)?.plugins
      const key = pickQoderUsagePluginKey(plugins)
      if (!key) throw new Error('Orca 中没有找到 Qoder 用量插件')
      cache.key = key
    }
    const opened = await run(['plugin', 'open', cache.key, '--panel', PANEL_ID, '--json'])
    if (opened.code !== 0) {
      cache.key = null
      throw new Error(`plugin open 失败：${describeFailure(opened)}`)
    }
    return true
  } catch (caught) {
    log(`qoder-usage: 打开详情面板失败：${toError(caught).message}`)
    return false
  }
}

// ---------------------------------------------------------------------------
// Worker lifecycle

function resolveInterval(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_INTERVAL_MS
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_INTERVAL_MS
  if (parsed === 0) return 0
  return Math.max(parsed, 50)
}

function resolveProjectsRoot(env: Record<string, string | undefined>): string | null {
  const override = env.QODER_USAGE_PROJECTS?.trim()
  if (override === 'off' || override === 'none') return null
  if (override) return override
  return join(env.HOME || homedir(), '.qoder-cn', 'projects')
}

let stopActive: (() => void) | null = null

export function deactivate(): void {
  const stop = stopActive
  stopActive = null
  if (stop) stop()
  const child = activeChild
  activeChild = null
  if (child) {
    try {
      child.kill('SIGKILL')
    } catch {
      // already gone
    }
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  const env = process.env
  const intervalMs = resolveInterval(env.QODER_USAGE_INTERVAL_MS)
  const projectsRoot = resolveProjectsRoot(env)
  const cache: TranscriptCache = new Map()
  let snapshot: StatusModel = { quota: null, today: null, error: null, updatedAt: Date.now() }
  let usageRaw: JsonObject | null = null
  let account: JsonObject | null = null
  let disposed = false
  let running: Promise<void> | null = null
  let pendingAgain = false
  let timer: number | null = null
  let loggedError: string | null = null
  let warnedNoSurface = false
  const openPanels = new Set<string>()
  const panelKeyCache: { key: string | null } = { key: null }

  const detailModel = (): UsageDetailModel => buildUsageDetail(snapshot, usageRaw, account, Date.now())

  const postDetail = (): void => {
    if (disposed || openPanels.size === 0) return
    const model = detailModel()
    for (const panel of openPanels) {
      try {
        orca.panels.post('usage.updated', model, { panel })
      } catch (caught) {
        orca.log(`qoder-usage: panels.post 失败：${toError(caught).message}`)
      }
    }
  }

  const publish = async (): Promise<void> => {
    if (disposed) return
    if (!orca.host.has('statusBar.update')) {
      if (!warnedNoSurface) {
        warnedNoSurface = true
        orca.log('qoder-usage: 此 Orca 版本不支持 statusBar.update，状态栏不会更新')
      }
      return
    }
    try {
      await orca.host.call('statusBar.update', {
        id: ITEM_ID,
        text: statusText(snapshot),
        tone: statusTone(snapshot.quota),
        tooltip: statusTooltip(snapshot)
      })
    } catch (caught) {
      orca.log(`qoder-usage: statusBar.update 失败：${toError(caught).message}`)
    }
  }

  const refreshOnce = async (): Promise<void> => {
    const override = (env.QODER_USAGE_CLI ?? '').trim()
    let quota: QuotaSummary | null = null
    let error: string | null = null
    let raw: JsonObject | null = null
    let acc: JsonObject | null = null
    const bin = findQoderCli(env)
    if (bin) {
      try {
        const result = await fetchQoderUsage(bin, DAEMON_TIMEOUT_MS)
        raw = result.usage
        acc = result.account
        quota = summarizeUsage(raw, Date.now())
        if (result.usageError) error = result.usageError
        else if (!raw) error = 'Qoder CLI 没有返回额度信息'
      } catch (caught) {
        error = toError(caught).message
      }
    } else if (override !== 'off' && override !== 'none') {
      error = '未找到 Qoder CLI'
    }
    if (disposed) return
    let today: TodayUsage | null = null
    if (projectsRoot) {
      try {
        today = await scanTranscripts(projectsRoot, cache, Date.now())
      } catch {
        today = null
      }
    }
    if (disposed) return
    usageRaw = raw
    account = acc
    snapshot = { quota, today, error, updatedAt: Date.now() }
    if (error && error !== loggedError) {
      loggedError = error
      orca.log(`qoder-usage: ${error}`)
    }
    if (!error) loggedError = null
    await publish()
    postDetail()
  }

  const refresh = (): Promise<void> => {
    if (disposed) return Promise.resolve()
    if (running) {
      pendingAgain = true
      return running
    }
    const run = (async () => {
      try {
        let again = true
        while (again && !disposed) {
          pendingAgain = false
          await refreshOnce()
          again = pendingAgain
        }
      } finally {
        running = null
      }
    })()
    running = run
    return run
  }

  orca.panels.handle('usage.detail', async (input, context) => {
    const panelId = context.panel?.id
    if (panelId) {
      openPanels.delete(panelId)
      openPanels.add(panelId)
      while (openPanels.size > 20) {
        const oldest = openPanels.values().next().value
        if (oldest === undefined) break
        openPanels.delete(oldest)
      }
    }
    const force = input?.refresh === true
    try {
      if (running) await running
      if (force || Date.now() - snapshot.updatedAt > DETAIL_STALE_MS) await refresh()
    } catch {
      // refreshOnce handles its own failures; answer with the last snapshot
    }
    return detailModel()
  })

  orca.commands.register(COMMAND_ID, async () => {
    await refresh()
    await openDetailPanel((message) => orca.log(message), panelKeyCache, env)
    return buildDetail(snapshot, usageRaw, account, Date.now())
  })

  if (intervalMs > 0) {
    timer = setInterval(() => {
      void refresh()
    }, intervalMs)
    unrefTimer(timer)
  }
  stopActive = () => {
    disposed = true
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
    cache.clear()
    openPanels.clear()
    panelKeyCache.key = null
    const child = activeChild
    activeChild = null
    if (child) {
      try {
        child.kill('SIGKILL')
      } catch {
        // already gone
      }
    }
  }
  void refresh()
}
