<!-- Copyright (c) 2026 Interchouette-ITC -->
<!-- SPDX-License-Identifier: BUSL-1.1 -->

# Local development

[Documentation home](README.md) · [Make commands](MAKE.md) · [Database](DATABASE.md)

## Choose a mode

Pick **one** mode. Do not run the complete Docker app and the hybrid host apps at
the same time.

| Mode | When | UI | What runs where |
| --- | --- | --- | --- |
| **Docker** | Try the full app with minimal tooling | [localhost:8080](http://localhost:8080) | Everything in Compose |
| **Hybrid** | Develop Angular, NestJS, or Rust | [localhost:4200](http://localhost:4200) | SQL + PostgREST in Docker; apps on the host |
| **Apps only** | Data containers are already up | [localhost:4200](http://localhost:4200) | Host apps only |

SQL and PostgREST containers start only when you run them. They do **not**
come back automatically on machine boot.

---

## Mode: Docker (complete stack)

Install Docker with the Compose plugin and GNU Make. From the repository root:

```sh
test -f frontend/.env || cp frontend/.env.example frontend/.env
test -f backend/.env || touch backend/.env
make docker-run-dev
```

Compose requires both files even when empty. The frontend example provides a
local session secret; the container supplies local database credentials and
service addresses. Review [frontend configuration](../frontend/.env.example),
[backend configuration](../backend/README.md) and
[Compose settings](../docker/docker-compose.app.yml). Do not commit credentials.
The bundled passwords and JWT/session secrets are development defaults, not a
secure public deployment. `APP_PORT` changes the host UI port and
`MCP_HTTP_PORT` changes the loopback-only MCP port.

| Check | Command / URL |
| --- | --- |
| Workstation | [http://localhost:8080](http://localhost:8080) |
| Nest health | `curl --fail http://localhost:8080/api/health` |
| Rust health | `curl --fail http://localhost:8080/trading/health` |
| MCP HTTP | [http://127.0.0.1:8181](http://127.0.0.1:8181) |

Foreground mode shows logs; for background mode use
`make docker-run-dev-detached`. Stop with `make docker-stop-dev`; it retains
the named data volume. **`make docker-clean-dev` deletes the volume.**

If startup fails, inspect the foreground logs or run
`docker compose -f docker/docker-compose.app.yml --project-directory . logs`;
check port conflicts, the two environment files, image build errors, and Docker
disk space. Schema initialization and upgrades are explained in
[Database](DATABASE.md).

---

## Mode: Hybrid (recommended for code)

Install Node.js 24 and npm, Rust with the toolchain in
`backend/rust-toolchain.toml`, Docker and Compose. Additional OS libraries are
needed for desktop builds.

### 1. Data services (Docker)

```sh
make docker-run
```

Starts PostgreSQL (`5433`) and PostgREST (`2345`) only — not the workstation.
Stop later with `make docker-stop`.

The separate SQL service uses an anonymous Docker volume: `make docker-run`
removes and recreates its container and does **not** automatically reattach the
old volume. Back up or explicitly manage that data before recreating the
service. This differs from the complete app's named volume.

### 2. Host apps (three terminals)

Configure the `POSTGRES_*` variables required by the
[backend](../backend/README.md). Then:

```sh
# Terminal 1 — Rust API (:2000)
make run

# Terminal 2 — NestJS (:3000)
cd frontend && npm ci && npm run start:api

# Terminal 3 — Angular (:4200)
cd frontend && npm run start:www
```

`make run` builds MCP and runs the Rust API in the foreground. Follow the
[frontend guide](../frontend/README.md) for Nest and Angular details.

| Local address | Purpose |
| --- | --- |
| `localhost:4200` | Angular workstation |
| `localhost:3000` | NestJS application API |
| `localhost:2000` | Rust API |
| `localhost:5433` | PostgreSQL |
| `localhost:2345` | PostgREST |

```sh
curl --fail --show-error http://localhost:3000/api/health
curl --fail --show-error http://localhost:2000/health
```

---

## Mode: Apps only

When `open-trading-sql` and `open-trading-postgrest-dev` are already running
(for example after an earlier `make docker-run`), skip Docker and start only
the host apps from the table above (`make run`, `npm run start:api`,
`npm run start:www`).

To bring data up alone without recreating everything:

```sh
make docker-run-sql    # PostgreSQL foreground, or use make docker-run for both
make docker-run-rest   # PostgREST (after SQL is ready)
```

---

## Desktop shells

See the [Electron](../desktop/electron/README.md) and
[Tauri](../desktop/tauri/README.md) guides. Start hybrid data services first.
[Contributing](CONTRIBUTING.md) covers checks and CI prerequisites.
