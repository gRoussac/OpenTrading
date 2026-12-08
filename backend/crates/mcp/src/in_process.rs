// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

//! In-process tool execution (same tool names and args as MCP server).

use rmcp::model::{ErrorCode, ErrorData as McpError};
use schemars::schema_for;
use serde_json::Value as JsonValue;

use crate::clients::{NestClient, RustApiClient};
use crate::tool_catalog::TOOLS;
use crate::tools::alerts::{
    AlertsClearHistoryParams, AlertsCreateGroupParams, AlertsCreateParams,
    AlertsDeleteFiringParams, AlertsDeleteGroupParams, AlertsDeleteParams, AlertsGetStoreParams,
    AlertsPatchParams, AlertsRecordFiringParams, AlertsRenameGroupParams,
    AlertsSetGroupEnabledParams, AlertsUpdatePreferencesParams, AlertsUpsertParams,
    alerts_clear_history, alerts_create, alerts_create_group, alerts_delete, alerts_delete_firing,
    alerts_delete_group, alerts_get_store, alerts_patch, alerts_record_firing, alerts_rename_group,
    alerts_set_group_enabled, alerts_update_preferences, alerts_upsert,
};
use crate::tools::indicators::{IndicatorBundleParams, indicator_bundle};
use crate::tools::llm_catalog::{
    EmptyLlmParams, ListLlmModelsParams, list_llm_models, list_llm_providers, list_ollama_models,
};
use crate::tools::markets::{
    FeedSnapshotParams, ListExchangesParams, MarketBrowseParams, MarketBySymbolParams,
    MarketOhlcParams, MarketOrderbookParams, MarketPerformanceParams, MarketPopularParams,
    MarketSearchParams, MarketTradesParams, feed_snapshot, list_exchanges, market_browse,
    market_by_symbol, market_ohlc, market_orderbook, market_performance, market_popular,
    market_search, market_trades,
};
use crate::tools::pattern::{RecognizePatternParams, recognize_pattern};
use crate::tools::performance::{PerformanceBundleParams, performance_bundle};
use crate::tools::trading_plan::{
    ComputePlanLevelsParams, GenerateTradingPlanParams, compute_plan_levels, generate_trading_plan,
};
use crate::tools::watchlists::{
    WatchlistsAddSymbolParams, WatchlistsCreateListParams, WatchlistsDeleteListParams,
    WatchlistsGetListsParams, WatchlistsGetParams, WatchlistsPricesParams,
    WatchlistsRemoveSymbolParams, watchlists_add_symbol, watchlists_create_list,
    watchlists_delete_list, watchlists_get, watchlists_get_lists, watchlists_prices,
    watchlists_remove_symbol,
};

fn call_result_to_string(result: &rmcp::model::CallToolResult) -> String {
    let mut out = String::new();
    for content in &result.content {
        if let Some(text) = content.as_text() {
            if !out.is_empty() {
                out.push('\n');
            }
            out.push_str(&text.text);
        }
    }
    if out.is_empty() {
        out = serde_json::to_string(&result.structured_content).unwrap_or_default();
    }
    out
}

fn params_from_json<T: serde::de::DeserializeOwned>(args: &str) -> Result<T, McpError> {
    if args.trim().is_empty() {
        return serde_json::from_value(JsonValue::Object(serde_json::Map::new()))
            .map_err(|e| McpError::new(ErrorCode(-32602), e.to_string(), None));
    }
    serde_json::from_str(args).map_err(|e| McpError::new(ErrorCode(-32602), e.to_string(), None))
}

/// Runs one tool by name with JSON arguments.
///
/// # Arguments
///
/// * `name` — MCP tool name (for example `market_search`).
/// * `arguments` — JSON object string of tool parameters; empty or `{}` for none.
///
/// # Returns
///
/// Text (or serialized structured content) from the tool result.
///
/// # Errors
///
/// Returns `McpError` on parse or tool failure.
///
/// # Examples
///
/// ```no_run
/// # async fn demo() -> Result<(), rmcp::model::ErrorData> {
/// let out = open_trading_mcp::run_tool("list_exchanges", "{}").await?;
/// assert!(!out.is_empty());
/// # Ok(())
/// # }
/// ```
pub async fn run_tool(name: &str, arguments: &str) -> Result<String, McpError> {
    let rust_api = RustApiClient::from_env();
    let nest = NestClient::from_env();
    let result = match name {
        n if n.starts_with("alerts_") => dispatch_alerts(n, arguments, &nest).await,
        n if n.starts_with("watchlists_") => dispatch_watchlists(n, arguments, &nest).await,
        n => dispatch_non_alerts(n, arguments, &rust_api).await,
    };
    result.map(|r| call_result_to_string(&r))
}

async fn dispatch_alerts(
    name: &str,
    arguments: &str,
    nest: &NestClient,
) -> Result<rmcp::model::CallToolResult, McpError> {
    match name {
        "alerts_get_store" => {
            let params: AlertsGetStoreParams = params_from_json(arguments)?;
            alerts_get_store(params, nest).await
        }
        "alerts_update_preferences" => {
            let params: AlertsUpdatePreferencesParams = params_from_json(arguments)?;
            alerts_update_preferences(params, nest).await
        }
        "alerts_create_group" => {
            let params: AlertsCreateGroupParams = params_from_json(arguments)?;
            alerts_create_group(params, nest).await
        }
        "alerts_rename_group" => {
            let params: AlertsRenameGroupParams = params_from_json(arguments)?;
            alerts_rename_group(params, nest).await
        }
        "alerts_delete_group" => {
            let params: AlertsDeleteGroupParams = params_from_json(arguments)?;
            alerts_delete_group(params, nest).await
        }
        "alerts_set_group_enabled" => {
            let params: AlertsSetGroupEnabledParams = params_from_json(arguments)?;
            alerts_set_group_enabled(params, nest).await
        }
        "alerts_create" => {
            let params: AlertsCreateParams = params_from_json(arguments)?;
            alerts_create(params, nest).await
        }
        "alerts_upsert" => {
            let params: AlertsUpsertParams = params_from_json(arguments)?;
            alerts_upsert(params, nest).await
        }
        "alerts_patch" => {
            let params: AlertsPatchParams = params_from_json(arguments)?;
            alerts_patch(params, nest).await
        }
        "alerts_delete" => {
            let params: AlertsDeleteParams = params_from_json(arguments)?;
            alerts_delete(params, nest).await
        }
        "alerts_record_firing" => {
            let params: AlertsRecordFiringParams = params_from_json(arguments)?;
            alerts_record_firing(params, nest).await
        }
        "alerts_clear_history" => {
            let params: AlertsClearHistoryParams = params_from_json(arguments)?;
            alerts_clear_history(params, nest).await
        }
        "alerts_delete_firing" => {
            let params: AlertsDeleteFiringParams = params_from_json(arguments)?;
            alerts_delete_firing(params, nest).await
        }
        _ => unknown_tool(name),
    }
}

async fn dispatch_non_alerts(
    name: &str,
    arguments: &str,
    rust_api: &RustApiClient,
) -> Result<rmcp::model::CallToolResult, McpError> {
    match name {
        "list_exchanges" => list_exchanges(),
        "market_by_symbol" => {
            let params: MarketBySymbolParams = params_from_json(arguments)?;
            market_by_symbol(params).await
        }
        "feed_snapshot" => {
            let params: FeedSnapshotParams = params_from_json(arguments)?;
            feed_snapshot(params, rust_api).await
        }
        "market_search" => {
            let params: MarketSearchParams = params_from_json(arguments)?;
            market_search(params).await
        }
        "market_popular" => {
            let params: MarketPopularParams = params_from_json(arguments)?;
            market_popular(params).await
        }
        "market_browse" => {
            let params: MarketBrowseParams = params_from_json(arguments)?;
            market_browse(params).await
        }
        "market_ohlc" => {
            let params: MarketOhlcParams = params_from_json(arguments)?;
            market_ohlc(params).await
        }
        "market_orderbook" => {
            let params: MarketOrderbookParams = params_from_json(arguments)?;
            market_orderbook(params, rust_api).await
        }
        "market_trades" => {
            let params: MarketTradesParams = params_from_json(arguments)?;
            market_trades(params).await
        }
        "market_performance" => {
            let params: MarketPerformanceParams = params_from_json(arguments)?;
            market_performance(params).await
        }
        "indicator_bundle" => {
            let params: IndicatorBundleParams = params_from_json(arguments)?;
            indicator_bundle(params).await
        }
        "performance_bundle" => {
            let params: PerformanceBundleParams = params_from_json(arguments)?;
            performance_bundle(params).await
        }
        "compute_plan_levels" => {
            let params: ComputePlanLevelsParams = params_from_json(arguments)?;
            compute_plan_levels(params).await
        }
        "generate_trading_plan" => {
            let params: GenerateTradingPlanParams = params_from_json(arguments)?;
            generate_trading_plan(params, rust_api).await
        }
        "list_llm_providers" => {
            let params: EmptyLlmParams = params_from_json(arguments)?;
            list_llm_providers(params, rust_api).await
        }
        "list_llm_models" => {
            let params: ListLlmModelsParams = params_from_json(arguments)?;
            list_llm_models(params, rust_api).await
        }
        "list_ollama_models" => {
            let params: EmptyLlmParams = params_from_json(arguments)?;
            list_ollama_models(params, rust_api).await
        }
        "recognize_pattern" => {
            let params: RecognizePatternParams = params_from_json(arguments)?;
            recognize_pattern(params, rust_api).await
        }
        _ => unknown_tool(name),
    }
}

fn unknown_tool(name: &str) -> Result<rmcp::model::CallToolResult, McpError> {
    let known = crate::tool_catalog::all_tool_names().join(", ");
    Err(McpError::new(
        ErrorCode(-32601),
        format!("unknown tool: {name}; known: {known}"),
        None,
    ))
}

async fn dispatch_watchlists(
    name: &str,
    arguments: &str,
    nest: &NestClient,
) -> Result<rmcp::model::CallToolResult, McpError> {
    match name {
        "watchlists_get" => {
            let params: WatchlistsGetParams = params_from_json(arguments)?;
            watchlists_get(params, nest).await
        }
        "watchlists_get_lists" => {
            let params: WatchlistsGetListsParams = params_from_json(arguments)?;
            watchlists_get_lists(params, nest).await
        }
        "watchlists_create_list" => {
            let params: WatchlistsCreateListParams = params_from_json(arguments)?;
            watchlists_create_list(params, nest).await
        }
        "watchlists_delete_list" => {
            let params: WatchlistsDeleteListParams = params_from_json(arguments)?;
            watchlists_delete_list(params, nest).await
        }
        "watchlists_add_symbol" => {
            let params: WatchlistsAddSymbolParams = params_from_json(arguments)?;
            watchlists_add_symbol(params, nest).await
        }
        "watchlists_remove_symbol" => {
            let params: WatchlistsRemoveSymbolParams = params_from_json(arguments)?;
            watchlists_remove_symbol(params, nest).await
        }
        "watchlists_prices" => {
            let params: WatchlistsPricesParams = params_from_json(arguments)?;
            watchlists_prices(params, nest).await
        }
        _ => unknown_tool(name),
    }
}

fn tool_def(
    name: &'static str,
    description: &'static str,
    parameters: JsonValue,
) -> open_trading_llm::LlmToolDef {
    open_trading_llm::LlmToolDef {
        name: name.to_string(),
        description: description.to_string(),
        parameters,
    }
}

fn schema_json<T: schemars::JsonSchema>() -> JsonValue {
    serde_json::to_value(schema_for!(T))
        .unwrap_or_else(|_| JsonValue::Object(serde_json::Map::new()))
}

fn schema_for_tool(name: &str) -> JsonValue {
    match name {
        "list_exchanges" => schema_json::<ListExchangesParams>(),
        "market_by_symbol" => schema_json::<MarketBySymbolParams>(),
        "feed_snapshot" => schema_json::<FeedSnapshotParams>(),
        "market_search" => schema_json::<MarketSearchParams>(),
        "market_popular" => schema_json::<MarketPopularParams>(),
        "market_browse" => schema_json::<MarketBrowseParams>(),
        "market_ohlc" => schema_json::<MarketOhlcParams>(),
        "market_orderbook" => schema_json::<MarketOrderbookParams>(),
        "market_trades" => schema_json::<MarketTradesParams>(),
        "market_performance" => schema_json::<MarketPerformanceParams>(),
        "indicator_bundle" => schema_json::<IndicatorBundleParams>(),
        "performance_bundle" => schema_json::<PerformanceBundleParams>(),
        "compute_plan_levels" => schema_json::<ComputePlanLevelsParams>(),
        "generate_trading_plan" => schema_json::<GenerateTradingPlanParams>(),
        "list_llm_providers" | "list_ollama_models" => schema_json::<EmptyLlmParams>(),
        "list_llm_models" => schema_json::<ListLlmModelsParams>(),
        "recognize_pattern" => schema_json::<RecognizePatternParams>(),
        "alerts_get_store" => schema_json::<AlertsGetStoreParams>(),
        "alerts_update_preferences" => schema_json::<AlertsUpdatePreferencesParams>(),
        "alerts_create_group" => schema_json::<AlertsCreateGroupParams>(),
        "alerts_rename_group" => schema_json::<AlertsRenameGroupParams>(),
        "alerts_delete_group" => schema_json::<AlertsDeleteGroupParams>(),
        "alerts_set_group_enabled" => schema_json::<AlertsSetGroupEnabledParams>(),
        "alerts_create" => schema_json::<AlertsCreateParams>(),
        "alerts_upsert" => schema_json::<AlertsUpsertParams>(),
        "alerts_patch" => schema_json::<AlertsPatchParams>(),
        "alerts_delete" => schema_json::<AlertsDeleteParams>(),
        "alerts_record_firing" => schema_json::<AlertsRecordFiringParams>(),
        "alerts_clear_history" => schema_json::<AlertsClearHistoryParams>(),
        "alerts_delete_firing" => schema_json::<AlertsDeleteFiringParams>(),
        "watchlists_get" => schema_json::<WatchlistsGetParams>(),
        "watchlists_get_lists" => schema_json::<WatchlistsGetListsParams>(),
        "watchlists_create_list" => schema_json::<WatchlistsCreateListParams>(),
        "watchlists_delete_list" => schema_json::<WatchlistsDeleteListParams>(),
        "watchlists_add_symbol" => schema_json::<WatchlistsAddSymbolParams>(),
        "watchlists_remove_symbol" => schema_json::<WatchlistsRemoveSymbolParams>(),
        "watchlists_prices" => schema_json::<WatchlistsPricesParams>(),
        _ => JsonValue::Object(serde_json::Map::new()),
    }
}

/// Returns tool definitions for the LLM (same names/descriptions as [`TOOLS`]).
///
/// # Returns
///
/// One [`open_trading_llm::LlmToolDef`] per catalog entry, including JSON Schema
/// for arguments.
///
/// # Examples
///
/// ```
/// let defs = open_trading_mcp::get_tool_definitions();
/// assert!(!defs.is_empty());
/// ```
#[must_use]
pub fn get_tool_definitions() -> Vec<open_trading_llm::LlmToolDef> {
    TOOLS
        .iter()
        .map(|t| tool_def(t.name, t.description, schema_for_tool(t.name)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tool_catalog::all_tool_names;

    #[test]
    fn definitions_cover_catalog() {
        let defs = get_tool_definitions();
        let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
        assert_eq!(names, all_tool_names());
        for t in TOOLS {
            let def = defs.iter().find(|d| d.name == t.name).expect("def");
            assert_eq!(def.description, t.description);
        }
    }

    #[test]
    fn unknown_tool_errors() {
        let err = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("rt")
            .block_on(run_tool("not_a_real_tool", "{}"))
            .expect_err("unknown");
        assert!(err.message.contains("unknown tool"));
    }

    #[test]
    fn catalog_has_no_in_process_only_tools() {
        let in_process_only: Vec<_> = TOOLS
            .iter()
            .filter(|t| !t.on_public_router)
            .map(|t| t.name)
            .collect();
        assert!(
            in_process_only.is_empty(),
            "unexpected in-process-only tools: {in_process_only:?}"
        );
    }

    /// In-app chat uses the same definitions as the public router.
    #[test]
    fn in_app_definitions_include_nest_domains() {
        let defs = get_tool_definitions();
        let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
        assert!(names.contains(&"alerts_get_store"));
        assert!(names.contains(&"watchlists_get"));
        assert!(names.contains(&"recognize_pattern"));
        assert!(names.contains(&"compute_plan_levels"));
        assert!(names.contains(&"generate_trading_plan"));
        assert!(names.contains(&"list_llm_providers"));
    }
}

#[cfg(test)]
mod live_smoke {
    use super::*;
    use crate::tool_catalog::all_tool_names;

    /// Host hybrid: Nest (:3000) + exchange/market data for plan. Pattern checked via validation only.
    #[tokio::test]
    #[ignore = "needs host hybrid stack"]
    async fn smoke_product_domains() {
        let names = all_tool_names();
        for expected in [
            "list_exchanges",
            "compute_plan_levels",
            "generate_trading_plan",
            "list_llm_providers",
            "recognize_pattern",
            "alerts_get_store",
            "watchlists_get",
        ] {
            assert!(
                names.contains(&expected),
                "missing tool {expected} from catalog"
            );
        }

        let exchanges = run_tool("list_exchanges", "{}")
            .await
            .expect("list_exchanges");
        assert!(
            exchanges.contains("exchange_id") || exchanges.contains("exchange"),
            "unexpected exchanges payload: {exchanges}"
        );

        let _store = run_tool("alerts_get_store", "{}")
            .await
            .expect("alerts_get_store");
        let _wl = run_tool("watchlists_get", "{}")
            .await
            .expect("watchlists_get");

        let pattern_err = run_tool("recognize_pattern", r#"{"screenshot_images":[]}"#)
            .await
            .expect_err("empty screenshots must fail");
        assert!(
            pattern_err.message.contains("screenshot"),
            "unexpected pattern error: {}",
            pattern_err.message
        );

        let plan = run_tool(
            "compute_plan_levels",
            r#"{
                "symbol": "BTCUSDT",
                "timeframe": "1h",
                "exchange_id": 1,
                "market_type": "spot",
                "context_summary": ""
            }"#,
        )
        .await
        .expect("compute_plan_levels");
        assert!(
            plan.contains("LONG") || plan.contains("SHORT") || plan.contains("entry"),
            "unexpected plan payload: {plan}"
        );
    }
}
