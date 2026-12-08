// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

use crate::error::{ApiError, validation_error_message};
use crate::server::AppState;
use actix_web::{Result as ActixResult, get, web::Data, web::Json, web::Path, web::Query};
use open_trading_indicators::compute_period_returns;
use serde::{Deserialize, Serialize};
use tracing::info_span;
use validator::Validate;

#[cfg(feature = "swagger-ui")]
use utoipa::ToSchema;

const MIN_SEARCH_LEN: usize = 3;

fn market_error_to_api(e: shared::markets::MarketError) -> ApiError {
    match e {
        shared::markets::MarketError::BadRequest(msg) => ApiError::BadRequest(msg),
        shared::markets::MarketError::Exchange(ex) => ApiError::Exchange(ex),
    }
}

#[utoipa::path(
    get,
    path = "/markets/exchanges",
    tag = "Markets",
    summary = "List exchanges",
    description = "Returns supported exchanges (exchange_id, exchange label). Use for dropdowns and tool params; single source of truth.",
    responses(
        (status = 200, description = "List of { exchange_id, exchange }", body = Vec<shared::markets::ExchangeEntry>)
    )
)]
#[get("/markets/exchanges")]
pub async fn market_list_exchanges()
-> ActixResult<Json<Vec<shared::markets::ExchangeEntry>>, ApiError> {
    Ok(Json(shared::markets::list_exchanges()))
}

#[derive(Deserialize, Validate)]
pub struct MarketSearchQuery {
    #[validate(custom(function = "validate_search_q"))]
    q: Option<String>,
    exchange_id: Option<u64>,
    quote: Option<String>,
    market_type: Option<String>,
    #[validate(range(min = 1, max = 500))]
    limit: Option<u16>,
}

#[derive(Deserialize, Validate)]
pub struct MarketBrowseQuery {
    exchange_id: Option<u64>,
    quote: Option<String>,
    q: Option<String>,
    market_type: Option<String>,
    #[validate(range(min = 1, max = 500))]
    limit: Option<u16>,
}

#[derive(Deserialize, Validate)]
pub struct MarketPopularQuery {
    exchange_id: Option<u64>,
    quote: Option<String>,
    #[validate(range(min = 1, max = 24))]
    limit: Option<u16>,
}

#[derive(Deserialize)]
pub struct MarketQuery {
    exchange_id: Option<u64>,
    market_type: Option<String>,
}

#[derive(Deserialize, Validate)]
pub struct MarketDepthQuery {
    exchange_id: Option<u64>,
    market_type: Option<String>,
    #[validate(range(min = 1, max = 500))]
    depth: Option<u16>,
}

#[derive(Deserialize, Validate)]
pub struct MarketTradesQuery {
    exchange_id: Option<u64>,
    market_type: Option<String>,
    #[validate(range(min = 1, max = 500))]
    limit: Option<u16>,
}

#[derive(Deserialize, Validate)]
#[cfg_attr(feature = "swagger-ui", derive(ToSchema))]
pub struct OhlcQuery {
    exchange_id: Option<u64>,
    market_type: Option<String>,
    interval: Option<String>,
    #[validate(range(min = 1, max = 5000))]
    limit: Option<u16>,
}

fn validate_search_q(q: &str) -> Result<(), validator::ValidationError> {
    if !q.is_empty() && q.len() < MIN_SEARCH_LEN {
        Err(
            validator::ValidationError::new("q").with_message(std::borrow::Cow::from(format!(
                "search query must be at least {MIN_SEARCH_LEN} characters when provided"
            ))),
        )
    } else {
        Ok(())
    }
}

#[utoipa::path(
    get,
    path = "/markets/search",
    tag = "Markets",
    summary = "Search symbols",
    description = "Returns symbol, exchange_id, exchange label, base, quote, and optional base_name for symbols matching the query across exchanges.",
    params(
        ("q" = Option<String>, Query, description = "Search query (e.g. BTC)"),
        ("exchange_id" = Option<u64>, Query, description = "Optional exchange id filter"),
        ("quote" = Option<String>, Query, description = "Optional quote currency filter (e.g. USDT)"),
        ("limit" = Option<u16>, Query, description = "Max results (default 100, max 500)")
    ),
    responses(
        (status = 200, description = "List of market search hits", body = Vec<shared::markets::MarketSearchHit>)
    )
)]
#[get("/markets/search")]
pub async fn market_search(
    query: Query<MarketSearchQuery>,
) -> ActixResult<Json<Vec<shared::markets::MarketSearchHit>>, ApiError> {
    query
        .validate()
        .map_err(|e| ApiError::BadRequest(validation_error_message(&e)))?;
    let q = query.q.as_deref().unwrap_or("");
    let span = info_span!("market_search", q = %q).entered();
    drop(span);
    let market_type = shared::markets::require_market_type(query.market_type.as_deref())
        .map_err(market_error_to_api)?;
    let results = shared::markets::market_search_with_params(shared::markets::MarketSearchParams {
        q: q.to_string(),
        exchange_id: query.exchange_id,
        quote: query.quote.clone(),
        limit: query.limit.map(usize::from),
        market_type,
    })
    .await;
    Ok(Json(results))
}

#[utoipa::path(
    get,
    path = "/markets/browse",
    tag = "Markets",
    summary = "Browse symbols",
    description = "Browse symbols by exchange and/or quote. `exchange_id` or `quote` is required; `q` is optional.",
    params(
        ("exchange_id" = Option<u64>, Query, description = "Exchange id filter"),
        ("quote" = Option<String>, Query, description = "Quote currency filter (e.g. USDT)"),
        ("q" = Option<String>, Query, description = "Optional substring filter"),
        ("limit" = Option<u16>, Query, description = "Max results (default 100, max 500)")
    ),
    responses(
        (status = 200, description = "List of market search hits", body = Vec<shared::markets::MarketSearchHit>),
        (status = 400, description = "exchange_id or quote is required")
    )
)]
#[get("/markets/browse")]
pub async fn market_browse(
    query: Query<MarketBrowseQuery>,
) -> ActixResult<Json<Vec<shared::markets::MarketSearchHit>>, ApiError> {
    query
        .validate()
        .map_err(|e| ApiError::BadRequest(validation_error_message(&e)))?;
    let market_type = shared::markets::require_market_type(query.market_type.as_deref())
        .map_err(market_error_to_api)?;
    let results = shared::markets::market_browse_response(shared::markets::MarketBrowseParams {
        exchange_id: query.exchange_id,
        quote: query.quote.clone(),
        q: query.q.clone(),
        limit: query.limit.map(usize::from),
        market_type,
    })
    .await
    .map_err(market_error_to_api)?;
    Ok(Json(results))
}

#[utoipa::path(
    get,
    path = "/markets/popular",
    tag = "Markets",
    summary = "Popular markets by volume",
    description = "Returns top spot pairs by 24h volume on one exchange (default Binance), deduped by base asset.",
    params(
        ("exchange_id" = Option<u64>, Query, description = "Exchange id (default 1 = Binance)"),
        ("quote" = Option<String>, Query, description = "Quote currency filter (default USDT)"),
        ("limit" = Option<u16>, Query, description = "Max results (default 12, max 32)")
    ),
    responses(
        (status = 200, description = "List of market search hits", body = Vec<shared::markets::MarketSearchHit>)
    )
)]
#[get("/markets/popular")]
pub async fn market_popular(
    query: Query<MarketPopularQuery>,
) -> ActixResult<Json<Vec<shared::markets::MarketSearchHit>>, ApiError> {
    query
        .validate()
        .map_err(|e| ApiError::BadRequest(validation_error_message(&e)))?;
    let results = shared::markets::market_popular_response(shared::markets::MarketPopularParams {
        exchange_id: query.exchange_id,
        quote: query.quote.clone(),
        limit: query.limit.map(usize::from),
    })
    .await
    .map_err(market_error_to_api)?;
    Ok(Json(results))
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "swagger-ui", derive(ToSchema))]
pub struct AssetImageResponse {
    pub base: String,
    pub image_url: Option<String>,
}

#[utoipa::path(
    get,
    path = "/markets/asset-image/{base}",
    tag = "Markets",
    summary = "Asset icon URL by base symbol",
    description = "Returns the cached CoinGecko image URL for a base asset symbol when known.",
    params(
        ("base" = String, Path, description = "Base asset symbol (e.g. BTC, XMR)")
    ),
    responses(
        (status = 200, description = "Cached image URL when known", body = AssetImageResponse),
        (status = 400, description = "Invalid base")
    )
)]
#[get("/markets/asset-image/{base}")]
pub async fn market_asset_image(
    path: Path<String>,
) -> ActixResult<Json<AssetImageResponse>, ApiError> {
    let raw = path.into_inner();
    let base = raw.trim().to_uppercase();
    if base.is_empty() || base.len() > 32 || !base.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(ApiError::BadRequest("base is invalid".into()));
    }
    Ok(Json(AssetImageResponse {
        image_url: shared::markets::asset_image_url(&base),
        base,
    }))
}

#[utoipa::path(
    get,
    path = "/markets/{symbol}",
    tag = "Markets",
    summary = "Get market by symbol",
    description = "Returns ticker for one symbol (same shared path as MCP); API adds asset display names from cache.",
    params(
        ("symbol" = String, Path, description = "Trading symbol (e.g., BTCUSDT)"),
        ("exchange_id" = u64, Query, description = "Exchange id from exchanges table (required)")
    ),
    responses(
        (status = 200, description = "Market ticker data", body = serde_json::Value),
        (status = 404, description = "Symbol not found")
    )
)]
#[get("/markets/{symbol}")]
pub async fn market_by_symbol(
    state: Data<AppState>,
    symbol: Path<String>,
    query: Query<MarketQuery>,
) -> ActixResult<Json<serde_json::Value>, ApiError> {
    let exchange_id = query
        .exchange_id
        .ok_or_else(|| ApiError::BadRequest("exchange_id is required".to_string()))?;
    let span =
        info_span!("market_by_symbol", symbol = %symbol, exchange_id = exchange_id).entered();
    drop(span);
    let out = shared::markets::market_by_symbol_response_with_state(
        exchange_id,
        symbol.as_ref(),
        query.market_type.as_deref(),
        Some(state.ticker_state.as_ref()),
    )
    .await
    .map_err(market_error_to_api)?;
    Ok(Json(out))
}

#[utoipa::path(
    get,
    path = "/markets/{symbol}/feed-snapshot",
    tag = "Markets",
    summary = "Get feed snapshot",
    description = "Returns ticker from WebSocket feed state when present (bid, ask, spread, stats). Returns null when no entry for (symbol, exchange_id, market_type).",
    params(
        ("symbol" = String, Path, description = "Trading symbol (e.g., BTCUSDT)"),
        ("exchange_id" = u64, Query, description = "Exchange id (required)"),
        ("market_type" = Option<String>, Query, description = "Market type (spot or perpetual; defaults to exchange primary type)")
    ),
    responses((status = 200, description = "Feed ticker or null", body = serde_json::Value))
)]
#[get("/markets/{symbol}/feed-snapshot")]
pub async fn market_feed_snapshot(
    state: Data<AppState>,
    symbol: Path<String>,
    query: Query<MarketQuery>,
) -> ActixResult<Json<serde_json::Value>, ApiError> {
    let exchange_id = query
        .exchange_id
        .ok_or_else(|| ApiError::BadRequest("exchange_id is required".to_string()))?;
    let sym = symbol.trim();
    let value = shared::markets::feed_snapshot_json(
        state.ticker_state.as_ref(),
        sym,
        exchange_id,
        query.market_type.as_deref(),
    )
    .await
    .map_err(market_error_to_api)?;
    Ok(Json(value))
}

#[utoipa::path(
    get,
    path = "/markets/{symbol}/ohlc",
    tag = "Markets",
    summary = "Get OHLC candles",
    description = "Returns OHLC candles for symbol and `exchange_id`; one exchange fetch.",
    params(
        ("symbol" = String, Path, description = "Trading symbol (e.g., BTCUSDT)"),
        ("exchange_id" = Option<u64>, Query, description = "Exchange id from exchanges table (required)"),
        ("interval" = Option<String>, Query, description = "Candle interval (e.g., 1m, 5m, 1h, 1d)"),
        ("limit" = Option<u16>, Query, description = "Number of candles to retrieve")
    ),
    responses(
        (status = 200, description = "OHLC candle data", body = Vec<serde_json::Value>)
    )
)]
#[get("/markets/{symbol}/ohlc")]
pub async fn market_ohlc(
    symbol: Path<String>,
    query: Query<OhlcQuery>,
) -> ActixResult<Json<serde_json::Value>, ApiError> {
    query
        .validate()
        .map_err(|e| ApiError::BadRequest(validation_error_message(&e)))?;
    let exchange_id = query
        .exchange_id
        .ok_or_else(|| ApiError::BadRequest("exchange_id is required".to_string()))?;
    let span = info_span!("market_ohlc", symbol = %symbol, exchange_id = exchange_id).entered();
    drop(span);
    let out = shared::markets::market_ohlc_response(
        exchange_id,
        symbol.as_ref(),
        query.interval.as_deref(),
        query.limit,
        query.market_type.as_deref(),
    )
    .await
    .map_err(market_error_to_api)?;
    tracing::debug!(count = out.len(), "OHLC candles");
    Ok(Json(serde_json::json!(out)))
}

/// Extracts close prices from OHLC JSON array for performance calculation.
fn closes_from_ohlc_json(values: &[serde_json::Value]) -> Vec<f64> {
    values
        .iter()
        .filter_map(|v| v.get("close").and_then(serde_json::Value::as_f64))
        .collect::<Vec<_>>()
}

#[utoipa::path(
    get,
    path = "/markets/{symbol}/performance",
    tag = "Markets",
    summary = "Get period performance",
    description = "Returns percent change for 1D, 1W, 1M, 3M, 6M, 1Y from daily OHLC.",
    params(
        ("symbol" = String, Path, description = "Trading symbol (e.g., BTCUSDT)"),
        ("exchange_id" = u64, Query, description = "Exchange id from exchanges table (required)")
    ),
    responses(
        (status = 200, description = "Period returns as percentages, e.g. { \"1D\": 1.5, \"1Y\": 12.3 }", body = serde_json::Value),
        (status = 400, description = "Bad request")
    )
)]
#[get("/markets/{symbol}/performance")]
pub async fn market_performance(
    symbol: Path<String>,
    query: Query<MarketQuery>,
) -> ActixResult<Json<serde_json::Value>, ApiError> {
    let exchange_id = query
        .exchange_id
        .ok_or_else(|| ApiError::BadRequest("exchange_id is required".to_string()))?;
    let span =
        info_span!("market_performance", symbol = %symbol, exchange_id = exchange_id).entered();
    drop(span);
    let values = shared::markets::market_ohlc_response(
        exchange_id,
        symbol.as_ref(),
        Some("1d"),
        Some(shared::markets::OHLC_1D_LIMIT_FOR_PERFORMANCE),
        query.market_type.as_deref(),
    )
    .await
    .map_err(market_error_to_api)?;
    let closes = closes_from_ohlc_json(&values);
    let perf = compute_period_returns(&closes);
    let mut out = serde_json::Map::new();
    if let Some(v) = perf.one_d {
        out.insert("1D".to_string(), serde_json::json!(v));
    }
    if let Some(v) = perf.one_w {
        out.insert("1W".to_string(), serde_json::json!(v));
    }
    if let Some(v) = perf.one_m {
        out.insert("1M".to_string(), serde_json::json!(v));
    }
    if let Some(v) = perf.three_m {
        out.insert("3M".to_string(), serde_json::json!(v));
    }
    if let Some(v) = perf.six_m {
        out.insert("6M".to_string(), serde_json::json!(v));
    }
    if let Some(v) = perf.one_y {
        out.insert("1Y".to_string(), serde_json::json!(v));
    }
    Ok(Json(serde_json::Value::Object(out)))
}

#[utoipa::path(
    get,
    path = "/markets/{symbol}/orderbook",
    tag = "Markets",
    summary = "Get order book",
    description = "Returns live depth from WebSocket feed state (null when not subscribed yet).",
    params(
        ("symbol" = String, Path, description = "Trading symbol (e.g., BTCUSDT)"),
        ("exchange_id" = u64, Query, description = "Exchange id (required)"),
        ("market_type" = Option<String>, Query, description = "Market type (default spot)"),
        ("depth" = Option<u16>, Query, description = "Book depth (default 50, max 500)")
    ),
    responses(
        (status = 200, description = "Order book snapshot", body = serde_json::Value)
    )
)]
#[get("/markets/{symbol}/orderbook")]
pub async fn market_orderbook(
    symbol: Path<String>,
    query: Query<MarketDepthQuery>,
    state: Data<AppState>,
) -> ActixResult<Json<serde_json::Value>, ApiError> {
    query
        .validate()
        .map_err(|e| ApiError::BadRequest(validation_error_message(&e)))?;
    let exchange_id = query
        .exchange_id
        .ok_or_else(|| ApiError::BadRequest("exchange_id is required".to_string()))?;
    let out = shared::markets::market_orderbook_response(
        shared::markets::MarketOrderbookParams {
            exchange_id,
            symbol: symbol.into_inner(),
            market_type: query.market_type.clone(),
            depth: query.depth,
        },
        Some(state.order_book_state.as_ref()),
        Some(state.order_book_subscription_registry.as_ref()),
    )
    .await
    .map_err(market_error_to_api)?;
    Ok(Json(out))
}

#[utoipa::path(
    get,
    path = "/markets/{symbol}/trades",
    tag = "Markets",
    summary = "Get recent trades",
    description = "Returns recent public trades for one instrument.",
    params(
        ("symbol" = String, Path, description = "Trading symbol (e.g., BTCUSDT)"),
        ("exchange_id" = u64, Query, description = "Exchange id (required)"),
        ("market_type" = Option<String>, Query, description = "Market type (default spot)"),
        ("limit" = Option<u16>, Query, description = "Max trades (default 100, max 500)")
    ),
    responses(
        (status = 200, description = "Recent trades", body = serde_json::Value)
    )
)]
#[get("/markets/{symbol}/trades")]
pub async fn market_trades(
    symbol: Path<String>,
    query: Query<MarketTradesQuery>,
) -> ActixResult<Json<serde_json::Value>, ApiError> {
    query
        .validate()
        .map_err(|e| ApiError::BadRequest(validation_error_message(&e)))?;
    let exchange_id = query
        .exchange_id
        .ok_or_else(|| ApiError::BadRequest("exchange_id is required".to_string()))?;
    let out = shared::markets::market_trades_response(shared::markets::MarketTradesParams {
        exchange_id,
        symbol: symbol.into_inner(),
        market_type: query.market_type.clone(),
        limit: query.limit,
    })
    .await
    .map_err(market_error_to_api)?;
    Ok(Json(out))
}
