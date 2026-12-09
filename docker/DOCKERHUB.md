# open-trading

All-in-one OpenTrading image: charts, exchanges, Nest + Rust APIs, PostgreSQL,
PostgREST, and product MCP — desktop parity for self-hosting.

Source: [open-trading-ai/OpenTrading](https://github.com/open-trading-ai/OpenTrading)

Website: [open-trading.ai](https://open-trading.ai) · Demo: [demo.open-trading.ai](https://demo.open-trading.ai) · Docs: [docs.open-trading.dev](https://docs.open-trading.dev)

> Trading involves risk. Outputs are not financial advice.

## Quick start

```bash
docker pull interchouette/open-trading:pre-release
# or after a stable release:
# docker pull interchouette/open-trading:latest

docker run --rm -p 8080:8080 -p 8181:8181 interchouette/open-trading:pre-release
```

UI: http://localhost:8080 · MCP HTTP (localhost only): http://127.0.0.1:8181

Prefer Compose from the repository: `make docker-run-dev` (see product docs).

## Tags

| Tag            | Meaning                                |
| -------------- | -------------------------------------- |
| `:pre-release` | Manual tip image from `dev` (mutable)  |
| `:X.Y.Z`       | Stable release matching product SemVer |
| `:latest`      | Last stable release                    |

## Registries

| Registry          | Image                                    |
| ----------------- | ---------------------------------------- |
| Docker Hub        | `interchouette/open-trading`             |
| Product org GHCR  | `ghcr.io/open-trading-ai/open-trading`   |
| OpenTradingAI     | `ghcr.io/opentradingai/open-trading`     |
| Interchouette-ITC | `ghcr.io/interchouette-itc/open-trading` |

## Docs

- [Releasing](https://github.com/open-trading-ai/OpenTrading/blob/dev/docs/RELEASING.md)
- [Development](https://github.com/open-trading-ai/OpenTrading/blob/dev/docs/DEVELOPMENT.md)
- [Risk disclaimer](https://github.com/open-trading-ai/OpenTrading/blob/dev/legal/RISK_DISCLAIMER.md)

## License

BUSL-1.1. See the repository `LICENSE`.
