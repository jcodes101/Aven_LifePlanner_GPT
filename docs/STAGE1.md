# Stage 1 portable chat

Use Windows PowerShell in the release checkout with the verified December portable installation. Stop the previous portable launcher with Ctrl+C first. Keep the research runner idle during app checks.

## Start

```powershell
Remove-Item Env:AVEN_STAGE1 -ErrorAction SilentlyContinue
npm.cmd run build:server
if ($LASTEXITCODE -ne 0) { throw "Server build failed. Do not launch stale code." }
node local.mjs --portable
```

Open http://127.0.0.1:5174/ and use a fictional profile. The API on 8788 and the authenticated worker on 18796 stay on loopback. Use Shared plan → Model information to check the last adapter. The Stage 1 default and explicit value `1` apply only to local portable chat. Successful responses carry `X-Aven-Stage1` equal to `1` for that path and `0` for the original portable path. What If remains on the original path. Goal extraction and hosted providers are unchanged.

## Roll back

Stop the portable launcher with Ctrl+C, then use the existing compiled server.

```powershell
$env:AVEN_STAGE1 = '0'
node local.mjs --portable
```

Stop again before using the normal startup block. The switch is session-local. It cannot repair a broken build. If rebuilding fails, keep the last working compiled directory and restore it before relaunching.

## Verify

For local QA only, set `$env:AVEN_STAGE1_DEBUG = '1'` before launch. This adds sanitized timing, outcome, attempt count, rejection code and adapter identity to the local server console. The test client can read the attempts and outcome headers. Remove the variable before normal use. No chat content is logged by those diagnostics.

In another terminal, run `node tests/stage1-live.mjs` against the enabled server. Use `node tests/stage1-live.mjs --off` against a separately restarted disabled server. The test prints fictional answers for inspection and fails on identity, version, response or required-content errors. Without diagnostics, a successful reply can be uninstrumented. Review usefulness manually, including the substance of the follow-ups. The launcher smoke and frontend checks require all three ports free.

App calculations and time allocations use user turns in the current context. The model supplies explanations, drafts and activities. A single optional repair shares the original deadline and adapter. An app-only result means both a reviewer and the live gate should reject that conversation as a model demonstration. The parsers cover common English phrasing, USD, whole minutes and 24-hour ranges. Confirm complex schedules, indirect references and unstated assumptions with the user.

These checks evaluate the combined application. They provide no evidence of a fine-tuning effect. The separate Python comparison does not call this server.
