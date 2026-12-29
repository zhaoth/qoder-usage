# Changelog

## 0.3.1 — 2026-12-29

- Plugin page assets in `assets/`, wired into `orca-plugin.json`: `icon` (512×512), `cover` (1600×1000) and two dark screenshots (detail panel, status bar) with alt text and captions. Account details in the screenshots are masked.
- Refreshed the manifest description; the README shows the cover and screenshots.

## 0.3.0 — 2026-12-29

- Status bar text is now just the percentage: `Qoder 17%`; the hover tooltip is a short hint (`点击查看用量详情`).
- Clicking the status bar item now opens a multi-line detail panel (`contributes.panels`, id `detail`) in Orca's right sidebar instead of the hover line: used percentage + progress, quota rows (remaining, used / total, time left, valid until), one row per package, today's credits / replies / sessions / last activity / models, account, and the update time. The panel has a refresh button and receives `usage.updated` posts from the worker.
- The `qoder-usage.show` command refreshes and opens the panel through the local Orca CLI (`orca plugin list --json`, then `orca plugin open <key> --panel detail --json`), cached after the first success and logged on failure.
- Worker↔panel protocol in `src/protocol.ts` (`usage.detail` request, `usage.updated` event); panel tests, check scenarios and fake-CLI worker tests.

## 0.2.0 — 2026-12-29

- Status bar text is shorter: `Qoder 已用 16% · 余 4,443 · 今日 173.83` (duration moved into the tooltip, credits unit dropped from the bar).
- Today's credits from local Qoder transcripts now appear in the status bar next to the quota.
- 100% is only shown when the quota is actually used up; 99% is the cap before that (ceil/round no longer overshoot).
- Added MIT `LICENSE`, and `license`, `repository`, `author`, `$schema` in `orca-plugin.json`.
- Bilingual README (中文 / English).

## 0.1.1 — 2026-12-29

- Hover tooltip is a single short line: used / total / percent, today's credits, update time.

## 0.1.0 — 2026-12-29

- First release: status bar item showing Qoder quota from the Qoder CLI SDK daemon, with today's credits from local transcripts as fallback.
