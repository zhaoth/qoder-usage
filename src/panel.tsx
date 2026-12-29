// Detail panel shown in Orca's right sidebar when the status bar item is clicked.
// Talks to src/worker.ts through `plugin.request('usage.detail')` and `plugin.on('usage.updated')`.
import {
  atom,
  Badge,
  Button,
  Callout,
  Card,
  Heading,
  IconButton,
  KeyValue,
  plugin,
  Progress,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  type KeyValueItem,
  type PanelContext
} from 'orca'
import type { UsageDetailModel } from './protocol'

const detail = atom<UsageDetailModel | null>(null)
const failed = atom<string | null>(null)
const busy = atom(false)

function errorText(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

async function load(refresh: boolean): Promise<void> {
  if (read(busy)) return
  set(busy, true)
  try {
    const next = await plugin.request('usage.detail', { refresh })
    set(detail, next)
    set(failed, null)
  } catch (caught) {
    set(failed, errorText(caught))
  } finally {
    set(busy, false)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('usage.updated', (next) => {
      set(detail, next)
      set(failed, null)
    })
  )
  void load(false)
}

function quotaItems(data: UsageDetailModel): KeyValueItem[] {
  const items: KeyValueItem[] = []
  if (data.remaining !== null) {
    items.push({
      label: '剩余额度',
      value: data.remaining,
      ...(data.exceeded ? { tone: 'danger' as const } : {})
    })
  }
  if (data.usedTotal !== null) items.push({ label: '已用 / 总量', value: data.usedTotal })
  if (data.remainingTime !== null) items.push({ label: '周期剩余', value: data.remainingTime })
  if (data.expiresAt !== null) items.push({ label: '有效期至', value: data.expiresAt })
  return items
}

function todayItems(today: NonNullable<UsageDetailModel['today']>): KeyValueItem[] {
  const items: KeyValueItem[] = [{ label: '今日消耗', value: today.credits ?? '暂无使用' }]
  if (today.messages > 0) {
    items.push({ label: '回复 / 会话', value: `${today.messages} 条回复 · ${today.sessions} 个会话` })
  }
  if (today.lastActivity !== null) items.push({ label: '最近活动', value: today.lastActivity })
  return items
}

export default function Panel() {
  const data = read(detail)
  const error = read(failed)
  const loading = read(busy)
  if (!data) {
    return (
      <Stack gap="md">
        <Heading level={2}>Qoder 用量</Heading>
        {error ? (
          <Stack gap="sm">
            <Callout tone="danger" title="读取失败">
              {error}
            </Callout>
            <Row>
              <Button
                variant="outline"
                icon="refresh"
                size="sm"
                disabled={loading}
                onPress={() => void load(true)}
              >
                重试
              </Button>
            </Row>
          </Stack>
        ) : (
          <Row gap="xs" align="center">
            <Spinner label="正在读取用量" labelHidden />
            <Text muted>正在读取用量…</Text>
          </Row>
        )}
      </Stack>
    )
  }
  const quota = quotaItems(data)
  const today = data.today
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={2}>Qoder 用量</Heading>
        <Row gap="xs" align="center">
          <Badge tone={data.tone}>{data.percentLabel}</Badge>
          <IconButton
            icon="refresh"
            label="刷新"
            tooltip="刷新"
            variant="ghost"
            size="xs"
            disabled={loading}
            onPress={() => void load(true)}
          />
        </Row>
      </Row>
      {data.error ? (
        <Callout tone="danger" title="额度读取失败">
          {data.error}
        </Callout>
      ) : null}
      {data.percent !== null ? <Progress label="已用额度" value={data.percent} /> : null}
      {quota.length > 0 ? (
        <Card title="额度">
          <KeyValue items={quota} />
        </Card>
      ) : null}
      {data.blocks.length > 1 ? (
        <Card title="资源包">
          <KeyValue
            items={data.blocks.map((block) => ({
              label: block.label,
              value: block.summary,
              tone: block.exhausted ? ('danger' as const) : ('neutral' as const)
            }))}
          />
        </Card>
      ) : null}
      {today ? (
        <Card title="今日">
          <Stack gap="sm">
            <KeyValue items={todayItems(today)} />
            {today.models.length > 0 ? (
              <Stack gap="xs">
                <Text muted size="xs">
                  今日模型
                </Text>
                <KeyValue
                  items={today.models.map((entry) => ({
                    label: entry.model,
                    value: entry.credits
                  }))}
                />
              </Stack>
            ) : null}
          </Stack>
        </Card>
      ) : null}
      {data.account ? (
        <Card title="账号">
          <Text>{data.account}</Text>
        </Card>
      ) : null}
      <Text muted size="xs">
        更新于 {data.updatedClock}
      </Text>
    </Stack>
  )
}
