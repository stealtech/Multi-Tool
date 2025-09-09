# Copilot Instructions for Multi-Service Orchestrator

Concise project knowledge so AI agents can be productive immediately. Focus on actual patterns present in this repo.

## 1. High-Level Architecture
- Root `start-all.js` is a custom process orchestrator. It auto-discovers subdirectories containing `index.js` (e.g. `CryptoTracker`, `Dashboard`, future services) and runs them as child Node processes.
- Optional service metadata / overrides live in `services.yml` (restart policy, dependency graph, delays, env, alternate script path).
- Each service is completely decoupled; communication is indirect via side-effects (Discord webhooks, HTTP) and orchestrator HTTP API for lifecycle & config editing.
- Orchestrator exposes an HTTP API (default port 9090) consumed by the Next.js `Dashboard` via internal API route proxies.
- `CommandUtils/` supplies dynamic interactive console commands (e.g. `ipinfo`) injected into orchestrator command mode (`:` key while orchestrator TTY focused).

## 2. Orchestrator Runtime & Conventions (`start-all.js`)
- CLI flags: `--include`, `--exclude`, `--watch`, `--interval=SEC`, `--dry-run`, `--(no-)restart`, `--node-args=...`, `--api-port=...`, `--no-api`, `--quiet`.
- Environment mirrors flags: `ORCH_INCLUDE`, `ORCH_EXCLUDE`, `ORCH_RESTART=0|1`, `ORCH_WATCH=1`, `ORCH_SCAN_INTERVAL`, `ORCH_NODE_ARGS`, `ORCH_API_PORT`.
- Auto-restart is ON by default; per-service override in `services.yml` with `restart: true|false`.
- Dependency ordering supported via `dependsOn` + internal topological sort; services with `delayMs` get deferred start.
- Interactive controls (when stdin TTY):
  - `h` health summary; `q` quit; `:` enter command palette (`help`, `list`, `start <svc>`, `stop <svc>`, `restart <svc>`, `info <svc>`, plus extension commands from `CommandUtils`).
- Logs: prefixed with `[service] <iso-time>`; orchestrator lifecycle logs use tag labels (START, EXIT, RESTART, etc.). Repeated dashboard `/api/services` poll lines are compacted.

## 3. HTTP API Contract (Orchestrator)
- `GET /services` -> JSON array: `{ name, pid, restarts, uptime, lastAction, lastActionTime, dependsOn, restart, hasConfig, (virtual) }` (adds virtual `CommandUtils` entry if commands loaded).
- `POST /restart/:name` -> 202 on accepted restart or 404 if not running.
- `GET /config/:service` -> raw YAML text if `config.yml` exists in service root.
- `PUT /config/:service` -> validate YAML (if `js-yaml` present), write, SIGHUP matching child process to trigger reload pattern.

## 4. Dashboard (Next.js 14 App Router)
- Lives in `Dashboard/`; orchestrated like other services via `Dashboard/index.js` (starts dev or prod server depending on `NODE_ENV`).
- Uses SWR polling every 2.5s to `/api/services` (internal proxy) which forwards to orchestrator `ORCH/services`.
- Restart and config editing actions call orchestrator through Next API routes (`app/api/**`).
- Set `NEXT_PUBLIC_ORCH_URL` to point UI at remote orchestrator; defaults `http://localhost:9090`.
- Config editor supports direct YAML text editing; save triggers orchestrator reload (SIGHUP) of that single service.

## 5. Service Patterns
- Service entry file must be `index.js` (or override via `services.yml.services.<name>.script`). Provide graceful shutdown handlers for SIGINT/SIGTERM; support SIGHUP for config reload if config editing needed.
- Emit child status events back to orchestrator using `process.send({ type:'event', payload:{ type:'listening', ... } })` pattern as in `Dashboard/index.js` to improve observability.
- Optional `config.yml` per service: orchestrator only treats presence as a boolean for UI; service owns its parsing & reload semantics.

## 6. CryptoTracker Specifics
- Poll loop interval controlled by env `CT_POLL_MS` (default 60000ms). Addresses + Discord webhooks defined in `CryptoTracker/config.yml` under grouped keys: `tracked-bitcoin-addresses`, `tracked-ethereum-addresses`, `tracked-solana-addresses`, `tracked-litecoin-addresses`.
- Balance calculation currently deterministic pseudo-value (hash-based) except BTC & LTC recent transaction fetches using public APIs (`mempool.space`, `sochain.com`). Empty util stubs for ETH / Solana present (`ethereumutils.js`, `solanautils.js`).
- On change: prints delta with color and sends Discord embed (if webhook defined). Reload config on SIGHUP.

## 7. Command Extensions (`CommandUtils/`)
- Drop a CommonJS module exporting functions `(args, ctx)` to add commands. `helpExtra()` string appended to built-in help.
- Example: `ipinfo <ip>` fetches geo/org data using `ipapi.co`.

## 8. Adding a New Service (Example)
1. Create directory `MyService/` with `index.js` exporting long-running process.
2. Implement signal handlers: `process.on('SIGTERM', ...)` to exit cleanly.
3. (Optional) Add `config.yml` and SIGHUP reload logic.
4. (Optional) Add to `services.yml` for dependencies:
```yaml
services:
  MyService:
    dependsOn: [Dashboard]
    restart: true
    env:
      MY_VAR: "value"
```
5. Run `npm start` (root) or `node start-all.js --include=MyService,Dashboard` to test.

## 9. Typical Dev Workflows
- Start everything (orchestrator + services): `npm start` (Node >=18). Default API port 9090; dashboard on 3000.
- Dry run discovery: `node start-all.js --dry-run`.
- Focus on one service: `node start-all.js --include=CryptoTracker --no-restart`.
- Add watch for new folders: `node start-all.js --watch --interval=10`.
- Point dashboard to remote orchestrator: export `NEXT_PUBLIC_ORCH_URL` before starting dashboard.

## 10. Safety & Gotchas
- Auto-restart default may mask crash loops; disable with `--no-restart` when debugging.
- YAML validation on config save only occurs if `js-yaml` is installed (present in root). Invalid YAML rejects with 400.
- Service dependency cycles throw an error (caught early via topological sort).
- Orchestrator's interactive command mode only available with a TTY (not in some containerized CI contexts).
- Public crypto APIs are unauthenticated; heavy polling could trigger rate limits if interval reduced aggressively.

## 11. Extension Ideas (Keep Consistent)
- For new trackers: follow CryptoTracker SIGHUP reload model and colored log prefixes.
- Emit structured IPC events for significant lifecycle milestones.

Maintain this file as patterns evolve; document only what code enforces.
