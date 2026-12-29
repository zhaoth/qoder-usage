# Qoder 用量 · Qoder Usage

Orca 插件：底部状态栏只显示 Qoder 已用百分比；点击后在右侧边栏打开多行详情面板（额度、资源包、今日消耗与模型、账号）。
An Orca plugin whose status bar item shows just the Qoder used percentage; click it to open a multi-line detail panel (quota, packages, today's usage and models, account).

[中文](#中文) · [English](#english)

---

## 中文

### 截图

![封面：Orca 状态栏显示 Qoder 23%，点击打开右侧边栏详情（账号信息已脱敏）](assets/cover.png)

| 详情面板（点击状态栏后打开） | 状态栏（正常 / 偏高 / 用尽 / 降级 / 不可用） |
| --- | --- |
| ![详情面板（账号信息已脱敏）](assets/screenshot-detail.png) | ![状态栏](assets/screenshot-statusbar.png) |

### 功能

状态栏文字（只留百分比，一行）：

```
Qoder 17%
```

- 悬停提示只给一句提示：`点击查看用量详情`（额度读取失败时为 `额度读取失败，点击查看详情`）。
- 点击状态栏项：立即刷新，并在右侧边栏打开「Qoder 用量」详情面板，内容分行、分区展示：
  - 已用百分比徽标 + 进度条；
  - **额度**：剩余额度、已用 / 总量、周期剩余、有效期至；
  - **资源包**（有套餐 / 加量包 / 专属资源包时逐个列出）：`已用 X / Y（N%） · 剩余 Z`，用尽标红；
  - **今日**：今日消耗、回复 / 会话、最近活动、今日模型分布；
  - **账号**：套餐 · 组织 · 登录邮箱；
  - 底部「更新于 HH:MM」。

  面板右上角可点刷新；状态栏每次自动刷新后，已打开的面板会同步更新。
- 命令面板 →「Qoder 用量：刷新并查看详情」：同样刷新并打开详情面板。
- 颜色：≥85% 显示 warning；用尽（100% 或 `isQuotaExceeded`）显示 danger。显示 100% 只代表真正用尽，此前最高显示 99%。
- 降级：找不到 CLI 或守护进程不可用时，状态栏显示 `Qoder 今日 7.75`（来自本地会话记录）；两者都拿不到时显示 `Qoder 用量不可用`，点击后在详情面板里给出原因。

### 安装

- Orca 界面：Settings → Plugins → Add plugin → 填入 Git 地址
  `https://github.com/zhaoth/qoder-usage#v0.3.2`（或最新 tag）。
- 命令行：`orca plugin install zhaoth/qoder-usage@v0.3.2`。
- 插件目录页：<https://orca.dev/plugins/zhaoth/qoder-usage>（收录后可直接在插件目录中搜索 "Qoder 用量"）。

本插件是 `trusted-worker`（运行自己的代码、调用本机 Qoder CLI 与 Orca CLI），安装时需要批准一次。

### 权限与隐私

- `capabilities: []`：不需要任何 Orca 授权能力；只更新自己的状态栏项，并在点击时打开自己的详情面板
  （通过本机 Orca CLI：`orca plugin list --json` 找到自己的插件 key，再 `orca plugin open <key> --panel detail --json`）。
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
| `ORCA_CLI_COMMAND` | Orca 注入 | Orca CLI 可执行文件；设置后优先使用，否则 macOS 用 `/Applications/Orca.app/Contents/Resources/bin/orca`，再退回 `PATH` 中的 `orca`。 |

### 故障排查

- **状态栏显示 `Qoder 用量不可用`，悬停 `额度读取失败，点击查看详情`**：
  - 找不到 CLI：确认已安装 Qoder CLI，或用 `QODER_USAGE_CLI` 指定绝对路径；
  - 未登录：在终端运行一次 `qoderclicn` 完成登录；
  - 只想统计今日消耗、不启动守护进程：设 `QODER_USAGE_CLI=off`。
- **点击状态栏没有打开面板**：打开面板通过 Orca CLI 完成，需要 Orca 桌面端并处于有工作区的普通视图
  （设置 / 全页视图里 CLI 会返回 `no_workspace` 或 `no_workspace_window`）；失败原因写入日志
  （`打开详情面板失败：…`），也可以用命令面板里的「Qoder 用量：刷新并查看详情」再试。
- **今日消耗一直是 0**：确认 `~/.qoder-cn/projects` 下有当天的会话记录，或用 `QODER_USAGE_PROJECTS` 指定目录
  （设为 `off` / `none` 会关闭统计）。
- **刷新时机**：默认每 60 秒自动刷新；点击状态栏项立即刷新并打开面板；面板里的刷新按钮立即刷新；`QODER_USAGE_INTERVAL_MS=0` 关闭定时刷新。
- 日志：`orca plugin logs local.qoder-usage`（已安装时用其插件 key，如 `zhaoth.qoder-usage`）。

### 文件

- `orca-plugin.json`：`trusted-worker` 插件，`capabilities: []`。贡献一个状态栏项（id `usage`）、一个命令
  （`qoder-usage.show`，标题「Qoder 用量：刷新并查看详情」）和一个面板（id `detail`，`ui: "components"`，入口 `src/panel.tsx`）。
- `src/worker.ts`：CLI 发现、SDK 守护进程客户端、额度规整（`summarizeUsage`）、文案格式化、
  会话记录增量扫描（`scanTranscripts`）、状态栏更新（`orca.host.call('statusBar.update', …)`）、
  详情模型（`buildUsageDetail`）、面板请求 `usage.detail` 与推送 `usage.updated`、
  以及 `qoder-usage.show` 命令（刷新 → 打开详情面板）。
- `src/protocol.ts`：worker 与面板共享的类型，以及 `usage.detail` 请求 / `usage.updated` 事件的声明合并。
- `src/panel.tsx`：右侧边栏详情面板（components）。
- `src/panel.check.ts`、`src/panel.test.tsx`：面板的 check 场景与 `orca plugin test` 用例。
- `src/worker.test.ts`：worker 用例（假 CLI 守护进程 + 临时会话记录目录 + 假 Orca CLI + 纯函数单测）。
- `src/node-shims.d.ts`：worker 用到的少量 Node API 的最小类型声明（`.orca/types` 不带 `@types/node`）。
- `assets/`：插件页用的图标（`icon.png`）、封面（`cover.png`）与截图（`screenshot-detail.png`、`screenshot-statusbar.png`，账号信息已脱敏）。
- `CHANGELOG.md`、`LICENSE`（MIT）。

### 开发

```sh
tsc -p .                     # 类型检查（需本机已有 TypeScript；本插件无 node_modules）
orca plugin test . --json    # 跑 src/worker.test.ts 与 src/panel.test.tsx（node:test）
orca plugin validate . --json
orca plugin check . --json
orca plugin dev load .       # 或 dev watch：加载到 Orca 并热重载；Ctrl-C 卸载
orca plugin shot local.qoder-usage --status-bar --out .orca/shots/status-bar.png --json
orca plugin shot local.qoder-usage --panel detail --out .orca/shots/panel.png --json
orca plugin open local.qoder-usage --panel detail --json
orca plugin dev request . usage.detail --data '{"refresh":true}' --panel detail --json
orca plugin release-entry . --json   # 发版后生成 catalog release 条目
```

发布：改 `version` → commit → `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z` → 等待目录索引器检查
`https://orca.dev/plugins/zhaoth/qoder-usage`。

### 许可证

[MIT](LICENSE) © zhaoth

---

## English

### Screenshots

![Cover: Qoder 23% in Orca's status bar; clicking opens the detail panel in the right sidebar (account info masked)](assets/cover.png)

| Detail panel (opens on click) | Status bar (normal / warning / danger / fallback / unavailable) |
| --- | --- |
| ![Detail panel (account info masked)](assets/screenshot-detail.png) | ![Status bar](assets/screenshot-statusbar.png) |

### Features

Status bar text (just the percentage, one line):

```
Qoder 17%
```

- Hover tooltip is a single short hint: `点击查看用量详情` (or `额度读取失败，点击查看详情` when the quota failed to load).
- Click the status bar item: refreshes and opens the “Qoder 用量” detail panel in the right sidebar, laid out in
  separate rows and sections:
  - used-percentage badge and progress bar;
  - **Quota**: remaining credits, used / total, time left in the cycle, valid until;
  - **Packages** (one row per plan / add-on / dedicated package): `已用 X / Y（N%） · 剩余 Z`, exhausted ones in danger tone;
  - **Today**: today's credits, replies / sessions, last activity, today's models;
  - **Account**: plan · org · sign-in email;
  - footer `更新于 HH:MM`.

  The panel has a refresh button in its header, and open panels update whenever the status bar refreshes.
- Command palette → “Qoder 用量：刷新并查看详情” refreshes and opens the same panel.
- Colors: `warning` at 85% or more; `danger` when used up (100% or `isQuotaExceeded`). 100% is shown only
  when the quota is really used up; before that the cap is 99%.
- Fallback: when the CLI is missing or the daemon is unavailable, the item shows `Qoder 今日 7.75` from local
  transcripts; when neither works it shows `Qoder 用量不可用`, and the panel explains why after a click.

### Install

- In Orca: Settings → Plugins → Add plugin → paste the Git URL
  `https://github.com/zhaoth/qoder-usage#v0.3.2` (or the latest tag).
- From a terminal: `orca plugin install zhaoth/qoder-usage@v0.3.2`.
- Directory page: <https://orca.dev/plugins/zhaoth/qoder-usage>.

This plugin is `trusted-worker` (it runs its own code and invokes the local Qoder CLI and Orca CLI), so Orca asks
for approval once on install.

### Permissions and privacy

- `capabilities: []`: no Orca capability grants; it only updates its own status bar item and opens its own
  detail panel on click (through the local Orca CLI: `orca plugin list --json` to find its plugin key, then
  `orca plugin open <key> --panel detail --json`).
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
| `ORCA_CLI_COMMAND` | injected by Orca | Orca CLI binary; used first when set, otherwise `/Applications/Orca.app/Contents/Resources/bin/orca` on macOS, then `orca` on `PATH`. |

### Troubleshooting

- **Status bar shows `Qoder 用量不可用`, tooltip `额度读取失败，点击查看详情`**:
  - CLI not found: make sure the Qoder CLI is installed, or point `QODER_USAGE_CLI` at it;
  - not signed in: run `qoderclicn` once in a terminal to log in;
  - transcripts only: set `QODER_USAGE_CLI=off`.
- **Clicking does not open the panel**: the panel is opened through the Orca CLI, which needs the Orca desktop
  app in a regular workspace view (in Settings / full-page views it answers `no_workspace` or
  `no_workspace_window`); the failure is logged (`打开详情面板失败：…`). You can also retry from the command
  palette (“Qoder 用量：刷新并查看详情”).
- **Today's credits stay at 0**: check that `~/.qoder-cn/projects` has today's transcripts, or set
  `QODER_USAGE_PROJECTS` (`off` / `none` disables the scan).
- **Refresh**: every 60 seconds by default; click the item to refresh and open the panel; the panel's refresh
  button refreshes immediately; `QODER_USAGE_INTERVAL_MS=0` turns the timer off.
- Logs: `orca plugin logs local.qoder-usage` (or the installed plugin key, e.g. `zhaoth.qoder-usage`).

### Files

- `orca-plugin.json`: `trusted-worker` plugin, `capabilities: []`. Contributes one status bar item
  (id `usage`), one command (`qoder-usage.show`) and one panel (id `detail`, `ui: "components"`,
  entry `src/panel.tsx`).
- `src/worker.ts`: CLI discovery, the SDK daemon client, quota normalisation (`summarizeUsage`), text
  formatting, incremental transcript scanning (`scanTranscripts`), status bar updates
  (`orca.host.call('statusBar.update', …)`), the detail model (`buildUsageDetail`), the `usage.detail` panel
  request and `usage.updated` posts, and the `qoder-usage.show` command (refresh → open the panel).
- `src/protocol.ts`: types shared by the worker and the panel, plus the `usage.detail` request /
  `usage.updated` event declaration merging.
- `src/panel.tsx`: the right-sidebar detail panel (components).
- `src/panel.check.ts`, `src/panel.test.tsx`: panel check scenarios and `orca plugin test` cases.
- `src/worker.test.ts`: worker cases (fake CLI daemon, temp transcript dirs, fake Orca CLI, pure function tests).
- `src/node-shims.d.ts`: minimal type declarations for the few Node APIs the worker uses.
- `assets/`: plugin page icon (`icon.png`), cover (`cover.png`) and screenshots
  (`screenshot-detail.png`, `screenshot-statusbar.png`, with account info masked).
- `CHANGELOG.md`, `LICENSE` (MIT).

### Development

```sh
tsc -p .                     # type check (needs a local TypeScript; no node_modules here)
orca plugin test . --json    # run src/worker.test.ts and src/panel.test.tsx (node:test)
orca plugin validate . --json
orca plugin check . --json
orca plugin dev load .       # or dev watch: load into Orca with hot reload; Ctrl-C unloads
orca plugin shot local.qoder-usage --status-bar --out .orca/shots/status-bar.png --json
orca plugin shot local.qoder-usage --panel detail --out .orca/shots/panel.png --json
orca plugin open local.qoder-usage --panel detail --json
orca plugin dev request . usage.detail --data '{"refresh":true}' --panel detail --json
orca plugin release-entry . --json   # catalog release entry after a release
```

Release: bump `version` → commit → `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z` → wait for the
directory indexer at <https://orca.dev/plugins/zhaoth/qoder-usage>.

### License

[MIT](LICENSE) © zhaoth
