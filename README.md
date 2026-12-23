# zlocalhost

Every local project, one place to run it. For macOS, Windows, and Linux.

zlocalhost is a local-first desktop process manager built with Rust and Tauri 2 (React + TypeScript). It remembers how each of your local development projects runs and lets you start, stop, and watch their Services from one window instead of a row of terminal tabs — with an MCP server so AI coding agents share the exact same state.

- **One place for every project**: Start All / Stop All, Dependencies between Services, and one merged log view.
- **Ports that make sense**: a Service counts as Running once its Port accepts connections. Port conflicts show who holds the port and can move to the next free port for that Run. The **Ports** view lists every TCP listener on your machine.
- **Environment & Secrets**: variables on Projects, Services, and Environment Profiles. Secrets live in the system secret store (Keychain, Windows Credential Manager, or Secret Service) under `io.github.matthew110703.zlocalhost.secret`.
- **Service detection**: scans folders for Node, Docker Compose, Python, and Cargo Services, always reviewed before saving.
- **Windows + WSL 2**: Projects can run natively on Windows or inside a WSL 2 distro.
- **Coding agents (MCP)**: connects Claude Code, Cursor, and Codex to the `zlocalhost` MCP server and installs the `zlocalhost-mcp` skill (`skills/zlocalhost-mcp/SKILL.md`).
- **Local-only**: no account, no cloud, no telemetry, no automatic network requests.

## Data storage

| OS | Storage folder | Secret store |
|---|---|---|
| macOS | `~/Library/Application Support/zlocalhost` | Login Keychain (`io.github.matthew110703.zlocalhost.secret`) |
| Windows | `%APPDATA%\zlocalhost` (WSL distros: `~/.local/share/zlocalhost/windows/`) | Credential Manager (`io.github.matthew110703.zlocalhost.secret/<account>`) |
| Linux | `$XDG_DATA_HOME/zlocalhost` (`~/.local/share/zlocalhost`) | Secret Service (`io.github.matthew110703.zlocalhost.secret`) |

App settings live in `~/.config/io.github.matthew110703.zlocalhost` or `%APPDATA%\io.github.matthew110703.zlocalhost`. Set `LOCALHOST_STORAGE_ROOT` to override the storage root during development.

## Development

Requirements: Rust 1.90+, Node.js 22+, `pnpm`, and Tauri 2 platform prerequisites (Microsoft C++ Build Tools on Windows; Xcode Command Line Tools on macOS).

### Run the desktop app

```sh
cd apps/desktop
pnpm install
pnpm tauri dev
```

### Run checks & tests

```sh
# Rust core
cd core
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt --check

# Desktop UI & Tauri shell
cd apps/desktop
pnpm typecheck
pnpm test
pnpm build
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
```

See [AGENTS.md](AGENTS.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [docs/configuration.md](docs/configuration.md) for architecture details and the Project file format.

## License

MIT — see [LICENSE](LICENSE).
