---
name: run-gequhai-skill
description: Build, install, run, smoke test, and verify the gequhai-skill opencli CLI against live Gequhai.com upstream, including search/detail/quark/rank/download flows.
---

# run-gequhai-skill

从仓库根目录运行。主路径是 `.claude/skills/run-gequhai-skill/driver.mjs`：它会安装兼容的 `opencli@1.6.1`、同步 `opencli/clis/gequhai` 到 `~/.opencli/clis/gequhai`，然后真实调用歌曲海上游完成搜索、详情、夸克、榜单和 MP3 下载 smoke。

## Prerequisites

已验证环境：Node.js 24、Python 3.11、PowerShell 7（Windows）。先确认运行时存在：

```powershell
node --version; python --version
```

## Run / agent path

运行完整驱动；它会联网访问 `www.gequhai.com`、等待 22 秒避开 `/api/music` 频控，并把下载产物放到 `.tmp/run-gequhai-skill/downloads/`：

```powershell
node .claude/skills/run-gequhai-skill/driver.mjs
```

成功标志：最后输出 `OK: gequhai CLI launch + upstream smoke passed.`，且 `.tmp/run-gequhai-skill/downloads/` 下有 `晴天 - 周杰伦 [128kbps].mp3`。

## Human path

如果只想人工同步 CLI，不跑完整上游 smoke：

```powershell
pwsh -File ./scripts/sync-opencli.ps1 -Clean
```

随后可手动调用 `opencli gequhai ...`，但完整验收仍以 driver 为准。

## Gotchas

- 当前仓库的 opencli adapter 是 `.ts` 文件；`opencli@1.8.5` 会忽略 TypeScript adapter 并报 `unknown command 'gequhai'`。driver 会主动安装并校验 `@jackwener/opencli@1.6.1`。
- `/api/music` 有频控。driver 在详情/夸克/榜单后等待 22 秒再跑下载，不要删掉这段等待。
- Windows 下 Node `spawn` 通过 shell 运行 `.cmd`/PowerShell 时需要保留带空格参数的引号；driver 内部做了 shell quoting。
- 本 smoke 会下载真实 MP3 到 `.tmp/run-gequhai-skill/downloads/`，该目录是临时产物，不要提交。

## Troubleshooting

- `unknown command 'gequhai'` 且日志有 `Ignoring TypeScript adapter ... .ts adapters are no longer loaded`：opencli 版本太新；重新运行 driver，让它降到 `@jackwener/opencli@1.6.1`。
- `请求过于频繁，请 N 秒后再试`：上游 `/api/music` 频控；至少等提示秒数，完整 smoke 用 driver 的 22 秒等待。
- `会话已过期，请刷新页面重试`：通常是 `/api/music` 请求头或已同步 CLI 版本过旧；先跑 `pwsh -File ./scripts/sync-opencli.ps1 -Clean`，再跑 driver。
