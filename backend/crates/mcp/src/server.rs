// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

//! Run entrypoints: stdio and HTTP. Server type and tools live in `handler`.

use std::sync::Arc;

use rmcp::{ServiceExt, transport::stdio};

use crate::handler::OtMcpServer;

/// Runs the MCP server over stdio (for process-based MCP clients).
///
/// # Returns
///
/// `Ok(())` after the stdio session ends cleanly.
///
/// # Errors
///
/// Returns an error if the MCP service fails to start or run.
///
/// # Examples
///
/// ```no_run
/// # async fn demo() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
/// open_trading_mcp::run().await?;
/// # Ok(())
/// # }
/// ```
pub async fn run() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let server = OtMcpServer::new();
    let service = server.serve(stdio()).await?;
    service.waiting().await?;
    Ok(())
}

/// Runs the MCP server over HTTP. Bind address from shared config (`mcp_addr` + `mcp_port`, env `MCP_ADDR`, `MCP_PORT`).
///
/// Streamable HTTP: POST JSON-RPC, GET with `Mcp-Session-Id` for SSE.
///
/// # Returns
///
/// Does not return on a successful serve loop until the listener stops.
///
/// # Errors
///
/// Returns I/O error if bind or serve fails.
///
/// # Examples
///
/// ```no_run
/// # async fn demo() -> std::io::Result<()> {
/// open_trading_mcp::run_http().await?;
/// # Ok(())
/// # }
/// ```
pub async fn run_http() -> Result<(), std::io::Error> {
    let addr = shared::Config::load().mcp_listen_addr();

    let config =
        rmcp::transport::streamable_http_server::tower::StreamableHttpServerConfig::default();
    let service = rmcp::transport::streamable_http_server::tower::StreamableHttpService::new(
        || Ok(OtMcpServer::new()),
        Arc::new(
            rmcp::transport::streamable_http_server::session::local::LocalSessionManager::default(),
        ),
        config,
    );
    let cors_enabled =
        std::env::var("MCP_CORS_ENABLED").is_ok_and(|v| v.eq_ignore_ascii_case("true"));
    let method_router = if cors_enabled {
        axum::routing::options(|| async { axum::http::StatusCode::NO_CONTENT })
            .fallback_service(service)
    } else {
        axum::routing::any_service(service)
    };
    let app = axum::Router::new().route("/", method_router);
    let app = if cors_enabled {
        app.layer(tower_http::cors::CorsLayer::permissive())
    } else {
        app
    };
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!("MCP HTTP server at http://{}/", addr);
    axum::serve(listener, app).await?;
    Ok(())
}
