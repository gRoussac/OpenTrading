# open-trading-mcp

Product MCP server: typed tools for external AI clients (stdio / HTTP) and the in-app chat subprocess.

**Public tool count:** keep in sync with `src/tool_catalog.rs` (currently **38**).

## Local stack before tools

MCP is not a substitute for the workstation. Start OpenTrading first (Hybrid
`:4200`, Hybrid shortcut when data is already up, or Complete Docker `:8080` —
see [local development](../../../docs/DEVELOPMENT.md)), then point this server
at Nest (`OT_NEST_URL`) and Rust (`OT_RUST_URL`). Hybrid defaults are Nest
`:3000` and Rust `:2000`. Complete Docker users must point at the proxied APIs
on `:8080` instead. Agent boot recipes for the Hybrid stack live in the product
Cursor skill `open-trading-dev-stack`.

## Layout

| Path                  | Role                                                          |
| --------------------- | ------------------------------------------------------------- |
| `src/handler.rs`      | Thin `#[tool]` router only                                    |
| `src/tool_catalog.rs` | Canonical names, descriptions, `on_public_router`             |
| `src/clients/`        | `NestClient` (`OT_NEST_URL`), `RustApiClient` (`OT_RUST_URL`) |
| `src/tools/`          | Tool implementations                                          |
| `src/in_process.rs`   | `run_tool` / `get_tool_definitions`                           |

## Add a tool

1. Implement `tools/<domain>.rs` (params + async fn → `CallToolResult`).
2. Add a `ToolMeta` row to `TOOLS` in `tool_catalog.rs`.
3. Add one `#[tool]` method on `OtMcpServer` — **exact** name/description from the catalog.
4. Add `run_tool` / dispatch + `schema_for_tool` arms in `in_process.rs`.
5. Use `NestClient` / `RustApiClient` for Nest/Rust HTTP (no ad-hoc clients).
6. `make lint`; smoke (`make/mcp/smoke-product-mcp.sh` or `make run-mcp`).

## Env

| Variable                      | Default                 | Role                                                 |
| ----------------------------- | ----------------------- | ---------------------------------------------------- |
| `OT_RUST_URL`                 | `http://localhost:2000` | Rust API (live feed/orderbook, plan, pattern, LLM)   |
| `OT_NEST_URL`                 | `http://localhost:3000` | Nest CRUD                                            |
| `OT_NEST_SESSION`             | unset                   | Nest session: `ot_session=<jwt>` or bare JWT         |
| `VISION_*_MODEL` / provider   | (Rust API)              | Vision models for pattern reco (same as in-app chat) |
| `PATTERN_VISION_OLLAMA_MODEL` | (Rust API)              | Ollama vision model override for pattern recognition |

Illustration uses the Rust API image-edit path when `request_pattern_illustration` is true (same env/keys as www).

## Nest session model (alerts / watchlists)

- By default MCP calls `POST /api/session/ensure` and keeps its **own** anonymous Nest session.
- www and MCP therefore see **different** alert stores unless you set `OT_NEST_SESSION` to the browser’s `ot_session` cookie (or bare JWT).
- Alert tools auto-ensure a session before each Nest request.

## Public tools

Markets / plan / LLM / pattern: `list_exchanges`, `market_*`, `feed_snapshot`, `indicator_bundle`,
`performance_bundle`, `compute_plan_levels`, `generate_trading_plan`, `list_llm_providers`,
`list_llm_models`, `list_ollama_models`, `recognize_pattern`.

Alerts (Nest `/api/alerts`): `alerts_get_store`, `alerts_update_preferences`,
`alerts_create_group`, `alerts_rename_group`, `alerts_delete_group`, `alerts_set_group_enabled`,
`alerts_create`, `alerts_upsert`, `alerts_patch`, `alerts_delete`, `alerts_record_firing`,
`alerts_clear_history`, `alerts_delete_firing`.

Watchlists (Nest `/api/watchlist`): `watchlists_get`, `watchlists_get_lists`,
`watchlists_create_list`, `watchlists_delete_list`, `watchlists_add_symbol`,
`watchlists_remove_symbol`, `watchlists_prices`.

Live feed/orderbook, LLM catalog, `generate_trading_plan`, and pattern recognition require a running Rust API at `OT_RUST_URL`.
Alert and watchlist tools require Nest at `OT_NEST_URL`.

## `compute_plan_levels` param parity (www chat levels helper)

OHLC + ticker → Nest-shaped level JSON (fixed %). Not the UI generate-plan action.

| MCP param         | www / Rust chat equivalent | Notes                                                 |
| ----------------- | -------------------------- | ----------------------------------------------------- |
| `symbol`          | context Symbol             | Required                                              |
| `timeframe`       | context Timeframe          | Toolbar (`60`, `240`, `1D`) or API (`1h`, `4h`, `1d`) |
| `exchange_id`     | context exchange_id        | From `list_exchanges`                                 |
| `market_type`     | context Market type        | Optional; defaults to exchange primary                |
| `sentiment_hint`  | `user_sentiment`           | Optional: `bullish` / `bearish` / `neutral`           |
| `context_summary` | prior analysis line        | Required string; use `""` if none (never null)        |

**Result JSON** (Nest save shape): `direction` (`LONG`\|`SHORT`), `entry`, `targets[]`, `invalidation`, `timing` (echoes input timeframe). Optional `context_summary` when non-empty. No Nest persist from this tool.

## `generate_trading_plan` (UI request_plan path)

Calls Rust `POST /llm/trading-plan` — same finance + chat path as www AI chat with `request_plan=true`. No Nest persist.

| MCP param                                                  | Notes                            |
| ---------------------------------------------------------- | -------------------------------- |
| `symbol` / `timeframe` / `exchange_id`                     | Required chart context           |
| `market_type` / `user_sentiment` / `message`               | Optional                         |
| `finance_provider` / `finance_model`                       | Optional; else Rust env defaults |
| `chat_provider` / `chat_model`                             | Optional; else Rust env defaults |
| `openai_api_key` / `anthropic_api_key` / `ollama_base_url` | Optional credentials body fields |

**Result JSON:** `analysis`, `plan`, `chat` (same shape as the UI path).

## LLM catalog tools

| Tool                 | Backend                            | Notes                                       |
| -------------------- | ---------------------------------- | ------------------------------------------- |
| `list_llm_providers` | Rust `GET /llm/providers`          | Provider ids for plan / pattern model knobs |
| `list_llm_models`    | Rust `POST /llm/{provider}/models` | Optional credentials in body                |
| `list_ollama_models` | Rust `GET /llm/ollama/models`      | Local Ollama tags                           |

## `recognize_pattern` param parity (www AI chat)

Calls Rust `POST /llm/pattern/recognize` — same vision path as the chat WebSocket. No Nest persist.

| MCP param                              | www equivalent              | Notes                                                        |
| -------------------------------------- | --------------------------- | ------------------------------------------------------------ |
| `screenshot_images`                    | `screenshot_images`         | Required; raw base64 or data URLs (same captures as UI)      |
| `screenshot_image_entries`             | image entry metadata        | Optional; use `chart_type: "patternReco"` for the reco chart |
| `chart_viewport`                       | visible bar/price window    | Optional                                                     |
| `symbol` / `exchange_id` / `timeframe` | chart context               | Optional                                                     |
| `vision_provider` / `vision_model`     | vision override             | Optional; else Rust env defaults                             |
| `request_pattern_illustration`         | illustration request        | Optional bool; when true may return `illustration_data_url`  |
| `illustration_model`                   | illustration model override | Optional                                                     |
| `finance_candidates`                   | candidate pattern ids       | Optional                                                     |

**Result JSON:** `patterns[]`, `parse_ok`, optional `chart_viewport`, `error`, `illustration_data_url`.

## Alerts tools

Mirror Nest `frontend/apps/api/src/alerts` (`GET/POST/PATCH/PUT/DELETE /api/alerts…`).
`alerts_create` / `alerts_upsert` take a full `AlertDefinition` JSON object (`kind`: `candle_sound` | `condition`); missing `id` / `createdAt` / `updatedAt` are filled by the tool.

## Watchlists tools

Mirror Nest `frontend/apps/api/src/watchlist` (`/api/watchlist…`). Same Nest session as alerts.
`watchlists_prices` is Nest’s bulk price endpoint (REST fallback when WS unavailable).

## Run

- Stdio: prefer the repo wrapper (builds/runs the local binary), or `make run-mcp`
- HTTP: `make run-mcp-http` → `http://localhost:8181` (set `MCP_CORS_ENABLED=true` for hosted Inspector)
- Smoke (host Hybrid Nest + markets): `bash make/mcp/smoke-product-mcp.sh`

### Cursor / Claude Desktop (stdio)

Run the client with **cwd = product repository root** (or pass an absolute path
to the script). The wrapper builds/executes the repo-local binary:

```json
{
  "mcpServers": {
    "open-trading-mcp": {
      "command": "bash",
      "args": [".cursor/scripts/open-trading-mcp.sh"],
      "env": {
        "OT_RUST_URL": "http://localhost:2000",
        "OT_NEST_URL": "http://localhost:3000"
      }
    }
  }
}
```

| Client         | How                                                             |
| -------------- | --------------------------------------------------------------- |
| Cursor         | Wrapper script entry above (or absolute path to the same script) |
| Claude Desktop | Same wrapper pattern                                             |
| MCP Inspector  | `make run-mcp-http` + Streamable HTTP `http://localhost:8181`   |

See the [backend guide](../../README.md#testing-the-mcp-server) for MCP
Inspector instructions.
