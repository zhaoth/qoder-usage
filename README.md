# Qoder 用量

在 Orca 底部状态栏显示 Qoder 的用量：已用百分比、当前周期剩余时间和剩余额度，悬停查看明细，点击立即刷新。

状态栏文字形如：

```
Qoder 已用 15% · 21天10小时 · 余 4,509 Credits
```

- 悬停提示（tooltip）：一行简短信息——已用 / 总量 / 百分比、今日消耗（来自本地会话记录）、最近更新时间。
  Orca 的状态栏 tooltip 是单行不换行的，所以不放长文本；完整明细（剩余额度、有效期、账号、模型分布）在命令
  「Qoder 用量：刷新并查看详情」的返回文本里（从命令面板运行可看到多行明细）。
- 点击：立即刷新并重新计算（顺便更新 tooltip）。
- 颜色：≥85% 显示为 warning，用尽（100% 或 `isQuotaExceeded`）显示为 danger。

## 数据来源

1. **额度（主）**：无头调用本机 Qoder CLI 的 SDK 守护进程（`qoderclicn --sdk`，JSON 行协议）：
   `daemon.initialize` → `daemon.authenticate` → `daemon.get_usage_info`（→ `daemon.account_info`）→ `daemon.shutdown`。
   每次查询约 1 秒，每 60 秒轮询一次。优先展示 `orgResourcePackage`（共享资源包），
   没有时合并 `userQuota` + `addOnQuota` + `dedicatedResourcePackages`，再退回 `totalUsagePercentage`。
2. **今日消耗（附加 / 降级）**：增量扫描 `~/.qoder-cn/projects/**/*.jsonl` 里 `type: "assistant"` 且带
   `message.usage.credits` 的记录，按本地日期汇总。守护进程不可用时（或未找到 CLI），状态栏改为显示
   `Qoder 今日 X Credits`。

## 配置（环境变量）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `QODER_USAGE_CLI` | 自动查找 | Qoder CLI 可执行文件路径；`off` 或 `none` 关闭守护进程查询（只用会话记录）。自动查找顺序：`~/.local/bin/qoderclicn`、`~/.qoder-cn/bin/qoderclicn/qoderclicn`、`~/.qoder-cn/bin/qoderclicn/qoderclicn-<version.txt>`、同目录下最高版本 `qoderclicn-*`、`PATH` 中的 `qoderclicn`。 |
| `QODER_USAGE_PROJECTS` | `~/.qoder-cn/projects` | Qoder 会话记录（transcripts）根目录；`off` 或 `none` 关闭今日消耗统计。 |
| `QODER_USAGE_INTERVAL_MS` | `60000` | 轮询间隔（毫秒）；`0` 关闭定时刷新（激活时仍会刷新一次，点击仍可刷新）。 |

## 文件

- `orca-plugin.json`：`trusted-worker` 插件，`capabilities: []`（只更新自己的状态栏项，无需授权能力）。
  贡献一个状态栏项（id `usage`）和一个命令（`qoder-usage.show`，标题「Qoder 用量：刷新并查看详情」）。
- `src/worker.ts`：全部逻辑——CLI 发现、SDK 守护进程客户端、额度规整（`summarizeUsage`）、
  文案格式化、会话记录增量扫描（`scanTranscripts`）、状态栏更新（`orca.host.call('statusBar.update', …)`）
  与 `qoder-usage.show` 命令（刷新并返回多行明细文本）。
- `src/node-shims.d.ts`：worker 用到的少量 Node API 的最小类型声明（`.orca/types` 不带 `@types/node`）。
- `src/worker.test.ts`：`orca plugin test` 用例（假 CLI 守护进程 + 临时会话记录目录 + 纯函数单测）。

## 开发

```sh
tsc -p .                     # 类型检查（需本机已有 TypeScript；本插件无 node_modules）
orca plugin test . --json    # 跑 src/worker.test.ts（node:test）
orca plugin validate . --json
orca plugin check . --json
orca plugin dev watch .      # 加载到 Orca，看日志与重载；Ctrl-C 卸载
orca plugin shot local.qoder-usage --status-bar --out .orca/shots/status-bar.png --json
```

Orca names the publisher after where the plugin is installed from: the GitHub or GitLab owner of
its repository, or `local` for a folder. See
https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md.
