# 更新日志 · Changelog

## 0.3.2 — 2026-12-29

**中文**
- 文档补齐中英双语：README 的「中文」和「English」两节都有截图；CHANGELOG 每条同时提供中文与 English；manifest 的 `description` 同时包含中英文说明。

**English**
- Documentation is now bilingual throughout: both the Chinese and English README sections show the screenshots; every CHANGELOG entry is given in Chinese and English; the manifest `description` carries both Chinese and English text.

## 0.3.1 — 2026-12-29

**中文**
- 插件页素材放入 `assets/` 并接入 `orca-plugin.json`：`icon`（512×512）、`cover`（1600×1000）和两张深色截图（详情面板、状态栏），带 alt 与说明文字；截图中的账号信息已脱敏。
- 更新 manifest 描述；README 展示封面与截图。

**English**
- Plugin page assets in `assets/`, wired into `orca-plugin.json`: `icon` (512×512), `cover` (1600×1000) and two dark screenshots (detail panel, status bar) with alt text and captions. Account details in the screenshots are masked.
- Refreshed the manifest description; the README shows the cover and screenshots.

## 0.3.0 — 2026-12-29

**中文**
- 状态栏文字只保留百分比：`Qoder 17%`；悬停提示改为一句短提示（`点击查看用量详情`）。
- 点击状态栏项不再显示悬停行，而是在 Orca 右侧边栏打开多行详情面板（`contributes.panels`，id `detail`）：已用百分比 + 进度条、额度行（剩余额度、已用 / 总量、周期剩余、有效期至）、每个资源包一行、今日 Credits / 回复 / 会话 / 最近活动 / 模型、账号，以及更新时间。面板右上角有刷新按钮，并接收 worker 推送的 `usage.updated`。
- `qoder-usage.show` 命令通过本机 Orca CLI 刷新并打开面板（`orca plugin list --json`，再 `orca plugin open <key> --panel detail --json`），首次成功后缓存 key，失败写日志。
- `src/protocol.ts` 定义 worker ↔ 面板协议（`usage.detail` 请求、`usage.updated` 事件）；补面板测试、check 场景和假 CLI 的 worker 测试。

**English**
- Status bar text is now just the percentage: `Qoder 17%`; the hover tooltip is a short hint (`点击查看用量详情`).
- Clicking the status bar item now opens a multi-line detail panel (`contributes.panels`, id `detail`) in Orca's right sidebar instead of the hover line: used percentage + progress, quota rows (remaining, used / total, time left, valid until), one row per package, today's credits / replies / sessions / last activity / models, account, and the update time. The panel has a refresh button and receives `usage.updated` posts from the worker.
- The `qoder-usage.show` command refreshes and opens the panel through the local Orca CLI (`orca plugin list --json`, then `orca plugin open <key> --panel detail --json`), cached after the first success and logged on failure.
- Worker↔panel protocol in `src/protocol.ts` (`usage.detail` request, `usage.updated` event); panel tests, check scenarios and fake-CLI worker tests.

## 0.2.0 — 2026-12-29

**中文**
- 状态栏文字变短：`Qoder 已用 16% · 余 4,443 · 今日 173.83`（周期倒计时移入 tooltip，状态栏去掉 credits 单位）。
- 本地 Qoder 会话记录统计的今日 Credits 现在显示在状态栏额度旁边。
- 只有额度真正用尽时才显示 100%；此前最高 99%（ceil/round 不再超出）。
- 新增 MIT `LICENSE`，并在 `orca-plugin.json` 补 `license`、`repository`、`author`、`$schema`。
- README 改为中英双语（中文 / English）。

**English**
- Status bar text is shorter: `Qoder 已用 16% · 余 4,443 · 今日 173.83` (duration moved into the tooltip, credits unit dropped from the bar).
- Today's credits from local Qoder transcripts now appear in the status bar next to the quota.
- 100% is only shown when the quota is actually used up; 99% is the cap before that (ceil/round no longer overshoot).
- Added MIT `LICENSE`, and `license`, `repository`, `author`, `$schema` in `orca-plugin.json`.
- Bilingual README (中文 / English).

## 0.1.1 — 2026-12-29

**中文**
- 悬停提示改为单行短文案：已用 / 总量 / 百分比、今日 Credits、更新时间。

**English**
- Hover tooltip is a single short line: used / total / percent, today's credits, update time.

## 0.1.0 — 2026-12-29

**中文**
- 首个版本：状态栏项显示来自 Qoder CLI SDK 守护进程的 Qoder 额度，并可用本地会话记录统计的今日 Credits 作为降级。

**English**
- First release: status bar item showing Qoder quota from the Qoder CLI SDK daemon, with today's credits from local transcripts as fallback.
