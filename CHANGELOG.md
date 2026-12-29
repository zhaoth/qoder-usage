# Changelog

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
