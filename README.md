# Qoder 用量 · Qoder Usage

Orca 插件：在底部状态栏显示 Qoder 用量（已用百分比、剩余额度、今日消耗），悬停看精确用量，点击刷新。
An Orca plugin that shows Qoder usage in the status bar: used percentage, remaining quota and today's credits.

[中文](#中文) · [English](#english)

---

## 中文

### 功能

状态栏文字（一行、简短）：

```
Qoder 已用 16% · 余 4,443 · 今日 173.83
```

- 悬停提示（tooltip）是一行明细——精确用量与百分比、当前周期剩余时间、今日消耗、更新时间：

  ```
  已用 817 / 5,260 Credits（16%） · 21天10小时 · 今日 173.83 Credits · 更新于 13:56
  ```

  Orca 的状态栏 tooltip 单行不换行，所以这里只放短文案。
- 点击：立即刷新。
- 命令面板 →「Qoder 用量：刷新并查看详情」：刷新并返回多行完整明细——共享资源包 / 套餐 / 加量包、剩余额度、有效期、账号（套餐 / 组织 / 登录邮箱）、今日回复数 / 会话数 / 模型分布、最近活动时间。
- 颜色：≥85% 显示 warning；用尽（100% 或 `isQuotaExceeded`）显示 danger。显示 100% 只代表真正用尽，此前最高显示 99%。
- 降级：找不到 CLI 或守护进程不可用时，显示 `Qoder 今日 7.75 Credits`（来自本地会话记录）；两者都拿不到时显示 `Qoder 用量不可用`，悬停提示给出原因。

### 安装

- Orca 界面：Settings → Plugins → Add plugin → 填入 Git 地址
  `https://github.com/zhaoth/qoder-usage#v0.2.0`（或最新 tag）。
- 命令行：`orca plugin install zhaoth/qoder-usage@v0.2.0`。
- 插件目录页：<https://orca.dev/plugins/zhaoth/qoder-usage>（收录后可直接在插件目录中搜索 "Qoder 用量"）。

本插件是 `trusted-worker`（运行自己的代码并调用本机 Qoder CLI），安装时需要批准一次。

### 权限与隐私

- `capabilities: []`：不需要任何 Orca 授权能力，只更新自己的状态栏项。
- 只在本机运行：不联网、不上传、无遥测。
- 只读访问本机 Qoder 数据：`qoderclicn --sdk` 守护进程返回的额度与账号信息，以及
  `~/.qoder-cn/projects/**/*.jsonl` 中的用量记录（只读 `message.usage.credits` 等字段，按本地日期汇总今日消耗）。

### 数据来源

1. **额度（主）**：无头调用本机 Qoder CLI 的 SDK 守护进程（`qoderclicn --sdk`，JSON 行协议）：
   `daemon.initialize` → `daemon.authenticate` → `daemon.get_usage_info`（→ `daemon.account_info`）→ `daemon.shutdown`。
   每次查询约 1 秒，默认每 60 秒轮询一次。优先展示 `orgResourcePackage`（共享资源包）；
   没有时合并 `userQuota` + `addOnQuota` + `dedicatedResourcePackages`；再退回 `totalUsagePercentage`。
2. **今日消耗（附加 / 降级）**：增量扫描 `~/.qoder-cn/projects/**/*.jsonl` 中 `type: "assistant"` 且带
   `message.usage.credits` 的记录，按本地日期汇总；按文件缓存已读偏移，只解析新增行。

### 配置（环境变量）

在启动 Orca 的环境里设置（worker 继承 Orca 进程的环境变量）：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `QODER_USAGE_CLI` | 自动查找 | Qoder CLI 可执行文件路径；`off` 或 `none` 关闭守护进程查询（只用会话记录）。自动查找顺序：`~/.local/bin/qoderclicn`、`~/.qoder-cn/bin/qoderclicn/qoderclicn`、`~/.qoder-cn/bin/qoderclicn/qoderclicn-<version.txt>`、同目录下最高版本 `qoderclicn-*`、`PATH` 中的 `qoderclicn`。 |
| `QODER_USAGE_PROJECTS` | `~/.qoder-cn/projects` | Qoder 会话记录根目录；`off` 或 `none` 关闭今日消耗统计。 |
| `QODER_USAGE_INTERVAL_MS` | `60000` | 轮询间隔（毫秒）；`0` 关闭定时刷新（激活时仍会刷新一次，点击仍可刷新）。 |

### 故障排查

- **状态栏显示 `Qoder 用量不可用`，悬停 `额度读取失败：…`**：
  - 找不到 CLI：确认已安装 Qoder CLI，或用 `QODER_USAGE_CLI` 指定绝对路径；
  - 未登录：在终端运行一次 `qoderclicn` 完成登录；
  - 只想统计今日消耗、不启动守护进程：设 `QODER_USAGE_CLI=off`。
- **今日消耗一直是 0**：确认 `~/.qoder-cn/projects` 下有当天的会话记录，或用 `QODER_USAGE_PROJECTS` 指定目录
  （设为 `off` / `none` 会关闭统计）。
- **刷新时机**：默认每 60 秒自动刷新；点击状态栏项立即刷新；`QODER_USAGE_INTERVAL_MS=0` 关闭定时刷新。
- 日志：`orca plugin logs local.qoder-usage`（已安装时用其插件 key，如 `zhaoth.qoder-usage`）。

### 文件

- `orca-plugin.json`：`trusted-worker` 插件，`capabilities: []`。贡献一个状态栏项（id `usage`）和一个命令
  （`qoder-usage.show`，标题「Qoder 用量：刷新并查看详情」）。
- `src/worker.ts`：全部逻辑——CLI 发现、SDK 守护进程客户端、额度规整（`summarizeUsage`）、文案格式化、
  会话记录增量扫描（`scanTranscripts`）、状态栏更新（`orca.host.call('statusBar.update', …)`）
  与 `qoder-usage.show` 命令（刷新并返回多行明细文本）。
- `src/node-shims.d.ts`：worker 用到的少量 Node API 的最小类型声明（`.orca/types` 不带 `@types/node`）。
- `src/worker.test.ts`：`orca plugin test` 用例（假 CLI 守护进程 + 临时会话记录目录 + 纯函数单测）。
- `CHANGELOG.md`、`LICENSE`（MIT）。

### 开发

```sh
tsc -p .                     # 类型检查（需本机已有 TypeScript；本插件无 node_modules）
orca plugin test . --json    # 跑 src/worker.test.ts（node:test）
orca plugin validate . --json
orca plugin check . --json
orca plugin dev load .       # 或 dev watch：加载到 Orca 并热重载；Ctrl-C 卸载
orca plugin shot local.qoder-usage --status-bar --out .orca/shots/status-bar.png --json
orca plugin release-entry . --json   # 发版后生成 catalog release 条目
```

发布：改 `version` → commit → `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z` → 等待目录索引器检查
`https://orca.dev/plugins/zhaoth/qoder-usage`。

### 许可证

[MIT](LICENSE) © zhaoth

---

## English

### Features

Status bar text (short, one line):

```
Qoder 已用 16% · 余 4,443 · 今日 173.83
```

- Hover tooltip is one line of detail — exact usage and percentage, time left in the current cycle, today's
  credits and the update time:

  ```
  已用 817 / 5,260 Credits（16%） · 21天10小时 · 今日 173.83 Credits · 更新于 13:56
  ```

  Orca's status bar tooltip does not wrap, so it stays short.
- Click the status bar item to refresh immediately.
- Command palette → “Qoder 用量：刷新并查看详情” refreshes and returns the full multi-line detail: shared
  package / plan / add-on quotas, remaining credits, expiry, account (plan / org / email), today's replies,
  sessions and models, last activity time.
- Colors: `warning` at 85% or more; `danger` when used up (100% or `isQuotaExceeded`). 100% is shown only
  when the quota is really used up; before that the cap is 99%.
- Fallback: when the CLI is missing or the daemon is unavailable, the item shows `Qoder 今日 7.75 Credits`
  from local transcripts; when neither works it shows `Qoder 用量不可用` with the reason in the tooltip.

### Install

- In Orca: Settings → Plugins → Add plugin → paste the Git URL
  `https://github.com/zhaoth/qoder-usage#v0.2.0` (or the latest tag).
- From a terminal: `orca plugin install zhaoth/qoder-usage@v0.2.0`.
- Directory page: <https://orca.dev/plugins/zhaoth/qoder-usage>.

This plugin is `trusted-worker` (it runs its own code and invokes the local Qoder CLI), so Orca asks for
approval once on install.

### Permissions and privacy

- `capabilities: []`: no Orca capability grants; it only updates its own status bar item.
- Local only: no network calls, no uploads, no telemetry.
- Read-only access to local Qoder data: quota and account info from the `qoderclicn --sdk` daemon, and usage
  records in `~/.qoder-cn/projects/**/*.jsonl` (only fields such as `message.usage.credits`, aggregated by
  local day for today's credits).

### Data sources

1. **Quota (primary)**: headless call to the local Qoder CLI SDK daemon (`qoderclicn --sdk`, JSON lines):
   `daemon.initialize` → `daemon.authenticate` → `daemon.get_usage_info` (→ `daemon.account_info`) →
   `daemon.shutdown`. About one second per poll, every 60 seconds by default. Prefers
   `orgResourcePackage` (shared package); otherwise merges `userQuota` + `addOnQuota` +
   `dedicatedResourcePackages`; then falls back to `totalUsagePercentage`.
2. **Today's credits (extra / fallback)**: incrementally scans `~/.qoder-cn/projects/**/*.jsonl` for
   `type: "assistant"` records with `message.usage.credits`, aggregated by local day; per-file read offsets
   mean only new lines are parsed.

### Configuration (environment variables)

Set these in the environment that launches Orca (the worker inherits Orca's environment):

| Variable | Default | Meaning |
| --- | --- | --- |
| `QODER_USAGE_CLI` | auto-detect | Path to the Qoder CLI binary; `off` or `none` disables the daemon (transcripts only). Auto-detect order: `~/.local/bin/qoderclicn`, `~/.qoder-cn/bin/qoderclicn/qoderclicn`, `~/.qoder-cn/bin/qoderclicn/qoderclicn-<version.txt>`, the highest `qoderclicn-*` in that directory, then `qoderclicn` on `PATH`. |
| `QODER_USAGE_PROJECTS` | `~/.qoder-cn/projects` | Root of Qoder transcripts; `off` or `none` disables today's credits. |
| `QODER_USAGE_INTERVAL_MS` | `60000` | Poll interval in milliseconds; `0` disables the timer (still refreshes on activate and on click). |

### Troubleshooting

- **Status bar shows `Qoder 用量不可用`, tooltip `额度读取失败：…`**:
  - CLI not found: make sure the Qoder CLI is installed, or point `QODER_USAGE_CLI` at it;
  - not signed in: run `qoderclicn` once in a terminal to log in;
  - transcripts only: set `QODER_USAGE_CLI=off`.
- **Today's credits stay at 0**: check that `~/.qoder-cn/projects` has today's transcripts, or set
  `QODER_USAGE_PROJECTS` (`off` / `none` disables the scan).
- **Refresh**: every 60 seconds by default; click the item to refresh now; `QODER_USAGE_INTERVAL_MS=0` turns
  the timer off.
- Logs: `orca plugin logs local.qoder-usage` (or the installed plugin key, e.g. `zhaoth.qoder-usage`).

### Files

- `orca-plugin.json`: `trusted-worker` plugin, `capabilities: []`. Contributes one status bar item
  (id `usage`) and one command (`qoder-usage.show`).
- `src/worker.ts`: all logic — CLI discovery, the SDK daemon client, quota normalisation
  (`summarizeUsage`), text formatting, incremental transcript scanning (`scanTranscripts`), status bar
  updates (`orca.host.call('statusBar.update', …)`) and the `qoder-usage.show` command (refresh and
  return the multi-line detail text).
- `src/node-shims.d.ts`: minimal type declarations for the few Node APIs the worker uses.
- `src/worker.test.ts`: `orca plugin test` cases (fake CLI daemon, temp transcript dirs, pure function tests).
- `CHANGELOG.md`, `LICENSE` (MIT).

### Development

```sh
tsc -p .                     # type check (needs a local TypeScript; no node_modules here)
orca plugin test . --json    # run src/worker.test.ts (node:test)
orca plugin validate . --json
orca plugin check . --json
orca plugin dev load .       # or dev watch: load into Orca with hot reload; Ctrl-C unloads
orca plugin shot local.qoder-usage --status-bar --out .orca/shots/status-bar.png --json
orca plugin release-entry . --json   # catalog release entry after a release
```

Release: bump `version` → commit → `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z` → wait for the
directory indexer at <https://orca.dev/plugins/zhaoth/qoder-usage>.

### License

[MIT](LICENSE) © zhaoth
