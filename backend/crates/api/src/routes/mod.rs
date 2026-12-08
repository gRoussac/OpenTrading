// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

#![allow(clippy::needless_for_each)] // utoipa OpenApi derive expands to .for_each
pub mod handlers;

#[cfg(feature = "swagger-ui")]
use utoipa::OpenApi;

#[cfg(feature = "swagger-ui")]
#[derive(OpenApi)]
#[openapi(
    tags(
        (name = "Health", description = "Readiness and liveness"),
        (name = "Feedback", description = "User feedback to Slack"),
        (name = "Markets", description = "Market data endpoints"),
        (name = "Watchlist", description = "Watchlist and bulk prices"),
        (name = "LLM", description = "LLM chat endpoints"),
    ),
    paths(
        handlers::feedback::feedback,
        handlers::health::health,
        handlers::watchlist_prices::watchlist_prices,
        handlers::markets::market_list_exchanges,
        handlers::markets::market_search,
        handlers::markets::market_browse,
        handlers::markets::market_popular,
        handlers::markets::market_asset_image,
        handlers::markets::market_orderbook,
        handlers::markets::market_trades,
        handlers::markets::market_by_symbol,
        handlers::markets::market_feed_snapshot,
        handlers::markets::market_ohlc,
        handlers::markets::market_performance,
        handlers::llm::llm_ollama_models,
    ),
    components(schemas(
        handlers::feedback::FeedbackRequest,
        handlers::feedback::FeedbackAttachmentRequest,
        handlers::feedback::FeedbackResponse,
        handlers::health::HealthResult,
        handlers::llm::LlmChatRequest,
        handlers::llm::LlmMessageRequest,
        handlers::llm::OllamaModelsResponse,
        handlers::markets::OhlcQuery,
        handlers::markets::AssetImageResponse,
        shared::markets::ExchangeEntry,
        shared::markets::MarketSearchHit,
    )),
)]
pub struct ApiDoc;

use actix_web::web;

pub fn configure_routes(cfg: &mut web::ServiceConfig) {
    cfg.service(handlers::feedback::feedback)
        .service(handlers::hosted_turn::hosted_turn)
        .service(handlers::health::health)
        .service(handlers::watchlist_prices::watchlist_prices)
        .service(handlers::markets::market_list_exchanges)
        .service(handlers::markets::market_search)
        .service(handlers::markets::market_browse)
        .service(handlers::markets::market_popular)
        .service(handlers::markets::market_asset_image)
        .service(handlers::markets::market_orderbook)
        .service(handlers::markets::market_trades)
        .service(handlers::markets::market_by_symbol)
        .service(handlers::markets::market_feed_snapshot)
        .service(handlers::markets::market_ohlc)
        .service(handlers::markets::market_performance)
        .service(handlers::ohlc_stream::market_ohlc_stream)
        .service(handlers::orderbook_stream::market_orderbook_stream)
        .service(handlers::watchlist_stream::watchlist_stream)
        .service(handlers::llm::llm_ollama_models)
        .service(handlers::llm::llm_providers)
        .service(handlers::llm::llm_providers_with_credentials)
        .service(handlers::llm::llm_providers_test)
        .service(handlers::llm::llm_openai_models)
        .service(handlers::llm::llm_anthropic_models)
        .service(handlers::llm::llm_provider_models)
        .service(handlers::llm::llm_providers_catalog)
        .service(handlers::llm::llm_illustration_status)
        .service(handlers::pattern_recognize::llm_pattern_recognize)
        .service(handlers::trading_plan_invoke::llm_trading_plan)
        .service(handlers::llm_stream::llm_chat_stream);
}
