# zlocalhost: Plan for Mac and Windows

A lightweight, local-first desktop app and MCP control plane that shows what is running on a developer's computer, starts and stops services in cross-project groups, manages Git worktrees (checkouts), enforces per-service crash/health rules, and lets AI agents act under explicit developer control.

| | |
|---|---|
| **Name** | `zlocalhost` |
| **Repository** | `https://github.com/matthew110703/zlocalhost.git` (`main`) |
| **Licence** | MIT (see [LICENSE](../LICENSE)) |
| **UI** | Single Tauri 2 + React + TypeScript app (`apps/desktop/`) for macOS and Windows (Linux kept working opportunistically) |
| **Core** | Shared Rust core (`core/localhost-core`, `core/localhost-cli`, `core/localhost-daemon`) over Unix socket (`zlocalhostd.sock`) / Windows named pipe (`\\.\pipe\zlocalhostd-<hash>`) |
| **Audience** | One developer first; team sharing prepared through path-free group exports |

## 1. Goals & Decisions

- **Purpose:** Start whole multi-repo setups in one click, see everything running, diagnose failures fast, and give AI agents controlled access via MCP.
- **Discovery:** Auto-detect repositories, worktrees, services, Docker containers, and system services from picked root folders — always reviewed before saving; dismissed finds stay dismissed.
- **Worktrees (Checkouts):** Inspect (branch, PR state via `gh`, dirty/unpushed status, true reclaimable disk space), safely clean up, create ready-to-run, switch a service's checkout, and run two checkouts side by side.
- **Rules per service:** Configurable crash policy (Nothing / Notify / Restart with backoff & limit), unresponsive policy, and TCP/HTTP health checks.
- **Agents through MCP:** Gated by an in-app switch (off by default), over stdio + private socket/named pipe (no network port), supporting MCP `2026-07-28` + older revisions, working across both native and WSL projects, and requiring user click-to-approve (`request_change`) for any mutating/destructive action.
- **Memory & CPU targets** (app + webview + shared core, excluding user services):
  - Window open, a few services, normal logs: **≤ 250 MB**
  - Window closed (tray/menu bar icon only): **≤ 100 MB**
  - Idle CPU: **≤ 1%**

### Intentional Divergences from Upstream `AGENTS.md`
1. **Per-service crash/health rules (Stage 3):** Replaces "no automatic restarts" with explicit opt-in per-service settings (default: Notify).
2. **Cross-project Groups (Stage 2):** Dependencies and start/stop ordering extend across Projects via named Groups.
3. **Services outlive the window & quit (Stage 3):** Quitting asks whether to stop Services or leave them running in the shared core; an agent disconnecting no longer stops what it started.
4. **Approval-gated agent edits (Stage 4):** Agents cannot add, edit, or delete services or worktrees directly without user approval.

## 2. Stages & Exit Criteria

| Stage | Scope | Done when |
|---|---|---|
| **0. Baseline & identity** | Rebrand to `zlocalhost` (`io.github.matthew110703.zlocalhost`, `zlocalhost` / `zlocalhostd` / `zlocalhost-app`, own storage/secrets/IPC/MCP), strip upstream telemetry/updater/marketing/Swift app, add macOS Tauri packaging & CI, measure baseline memory | Clean repo pushed to `matthew110703/zlocalhost`; zero upstream ties outside `LICENSE`; tests & builds green; baseline memory measured |
| **1. Detect & see** | Watched root folders, deep repo & worktree grouping, Go & Makefile detectors, rspack/webpack/Vite port parsing, Docker containers & system services, "Save as Service" for unmanaged listeners, WSL daemon parity | Picking workspace roots discovers full multi-repo stacks (e.g. bus booking) without typing commands |
| **2. Groups & checkouts** | Cross-project Groups (ordered start, branch-mismatch warnings, shared-service-aware stop, path-free YAML export/import); Worktrees panel (PR state via `gh`, true APFS/NTFS reclaimable space, safe cleanup preview, ready-to-run create, checkout switch) | One click starts/stops full bus-booking Group; clean merged worktree removed safely while keeping branch |
| **3. Rules, system, scripts & persistent core** | Per-service crash/unresponsive policies & TCP/HTTP health checks; Services surviving app quit; System view (disk/RAM/load/heaviest processes + disk warning); saved one-off Scripts (per-OS commands, `ask_first`, preview); native notifications & start-at-login | Killed service follows configured rule; quitting with "Keep running" preserves active Runs |
| **4. Controlled agent access (MCP)** | In-app Agent Access switch (off by default), MCP `2026-07-28`, WSL support in `zlocalhost mcp`, `overview`/`list`/`status`/`logs` (secret redaction + untrusted framing)/`why_failed`/`ports`/`checkouts`, direct `start`/`stop`/`restart`/`use_checkout`/`run_script`, approval-gated `request_change`/`request_status` with Allow/Deny notifications, audit history | Agent starts a Group, diagnoses failure in one `why_failed` call, controls WSL Services, requires Allow/Deny for edits, and is refused when switch is off |
| **5. Side-by-side checkouts** | Secondary checkout Service copies (`quantum @ my-branch`) with explicit `--port` override & Group env overrides pointing host apps at the secondary port | Two `quantum` checkouts run concurrently behind separate `avengers` hosts |
| **6. Windows end-to-end polish** | Installed NSIS build verification on Windows 11: tray lifecycle, start-at-login, installed toast Allow/Deny buttons, native + WSL bus-booking + Docker, MCP over WSL, long-path checks (`LongPathsEnabled` / `core.longpaths`), NTFS hard-link space accuracy, memory & CPU targets | Full Windows 11 checklist passes on installed build |

## 3. Running & Checking Locally

```powershell
# Rust core
Push-Location core
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test -p localhost-core --lib --test process_tree_windows --test detection --test ports --test dependencies --test run_stats --test shared --test agents --test swift_compatibility
cargo test -p localhost-cli --test mcp
Pop-Location

# Desktop app
Push-Location apps\desktop
pnpm install
pnpm typecheck
pnpm test
pnpm build
Pop-Location

# Desktop Tauri shell
Push-Location apps\desktop\src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --lib --no-run
Pop-Location

# Memory & CPU measurement
.\scripts\measure-memory.ps1   # Windows
./scripts/measure-memory.sh    # macOS
```
