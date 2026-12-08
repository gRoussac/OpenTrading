// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

//! Binance Spot API client (public endpoints only).

use crate::{
    Cache, Candle, ExchangeError, MarketDataClient, MarketType, PerpetualMarketInfo, RateLimiter,
    Ticker24h, TickerBySymbol, Trade, TradeSide,
    constants::{
        BINANCE_KLINES_MAX, CACHE_TTL_SYMBOLS, CACHE_TTL_TICKER, CACHE_TTL_UTC_MIDNIGHT_PRICE,
        DEFAULT_RATE_LIMIT_CAPACITY, MS_PER_SEC,
    },
    http::get_with_retry,
    interval::parse_canonical_interval,
    retry::{RetryConfig, retry_with_backoff},
    util::{body_preview_bytes, parse_json_api_body},
};
use reqwest::Client;
use serde::Deserialize;
use std::sync::Arc;

use crate::de::{deser_f64_str, deser_f64_str_opt};

const BINANCE_BASE: &str = "https://api.binance.com";
const PATH_TICKER_24HR: &str = "/api/v3/ticker/24hr?type=FULL";
const PATH_KLINES: &str = "/api/v3/klines";
const PATH_EXCHANGE_INFO: &str = "/api/v3/exchangeInfo";
const PATH_TRADES: &str = "/api/v3/trades";
const BINANCE_TRADES_MAX: u16 = 1000;
/// Symbol status value for active spot symbols in exchangeInfo.
const BINANCE_STATUS_TRADING: &str = "TRADING";
/// Conservative to stay under 1200/min (20/s) IP limit.
const BINANCE_RATE_LIMIT: f64 = 5.0;
/// Binance Spot API client with rate limiting, retry, and caching.
pub struct BinanceClient {
    client: Client,
    base_url: String,
    rate_limiter: Arc<RateLimiter>,
    ticker_cache: Arc<Cache<String, Vec<Ticker24h>>>,
    symbols_cache: Arc<Cache<(), Vec<String>>>,
    price_at_utc_midnight_cache: Arc<Cache<String, f64>>,
    retry_config: RetryConfig,
}

impl BinanceClient {
    #[must_use]
    pub fn new() -> Self {
        Self::with_base(BINANCE_BASE.to_string())
    }

    #[must_use]
    pub fn with_base(base_url: String) -> Self {
        Self {
            client: Client::new(),
            base_url,
            rate_limiter: Arc::new(RateLimiter::new(
                DEFAULT_RATE_LIMIT_CAPACITY,
                BINANCE_RATE_LIMIT,
            )),
            ticker_cache: Arc::new(Cache::new(CACHE_TTL_TICKER)),
            symbols_cache: Arc::new(Cache::new(CACHE_TTL_SYMBOLS)),
            price_at_utc_midnight_cache: Arc::new(Cache::new(CACHE_TTL_UTC_MIDNIGHT_PRICE)),
            retry_config: RetryConfig::default(),
        }
    }

    /// GET /api/v3/ticker/24hr - 24h statistics for all or one symbol.
    ///
    /// # Errors
    /// Returns `ExchangeError` on HTTP failure, rate limit, or invalid JSON.
    pub async fn ticker_24h(&self, symbol: Option<&str>) -> Result<Vec<Ticker24h>, ExchangeError> {
        let cache_key = symbol.unwrap_or("all").to_string();

        // Check cache first
        if let Some(cached) = self.ticker_cache.get(&cache_key).await {
            return Ok(cached);
        }

        let url = symbol.map_or_else(
            || format!("{}{PATH_TICKER_24HR}", self.base_url),
            |s| {
                format!(
                    "{}{PATH_TICKER_24HR}&symbol={}",
                    self.base_url,
                    s.to_uppercase()
                )
            },
        );
        let res = get_with_retry(
            &self.client,
            &url,
            &self.rate_limiter,
            &self.retry_config,
            "Binance ticker/24hr",
        )
        .await?;
        let body = res.bytes().await?;
        let items: Vec<BinanceTicker24h> = match serde_json::from_slice::<serde_json::Value>(&body)
            .map_err(|e| {
                let preview = body_preview_bytes(&body);
                ExchangeError::Api(format!(
                    "Binance ticker/24hr JSON: {e} (body: {preview}...)"
                ))
            })? {
            serde_json::Value::Array(arr) => arr
                .into_iter()
                .filter_map(|v| serde_json::from_value(v).ok())
                .collect(),
            serde_json::Value::Object(_) => {
                let one: BinanceTicker24h = serde_json::from_slice(&body)
                    .map_err(|e| ExchangeError::Api(format!("Binance ticker/24hr JSON: {e}")))?;
                vec![one]
            }
            _ => vec![],
        };
        let result: Vec<Ticker24h> = items
            .into_iter()
            .map(BinanceTicker24h::try_into_ticker)
            .collect();

        // Cache the result
        self.ticker_cache.set(cache_key, result.clone()).await;
        Ok(result)
    }
}

#[async_trait::async_trait]
impl TickerBySymbol for BinanceClient {
    async fn ticker_for_symbol(&self, symbol: &str) -> Result<Ticker24h, ExchangeError> {
        let ticker = self
            .ticker_24h(Some(symbol))
            .await?
            .into_iter()
            .next()
            .ok_or_else(|| ExchangeError::Api(format!("Symbol {symbol} not found")))?;
        let price_at_utc_midnight = self.get_price_at_utc_midnight(symbol).await.ok();
        Ok(Ticker24h {
            price_at_utc_midnight,
            ..ticker
        })
    }
    async fn fetch_usdt_symbols(&self) -> Result<Vec<String>, ExchangeError> {
        self.usdt_symbols().await
    }
    async fn fetch_ticker_24h_all(&self) -> Result<Vec<Ticker24h>, ExchangeError> {
        self.ticker_24h(None).await
    }
    async fn fetch_klines(
        &self,
        symbol: &str,
        interval: &str,
        limit: u16,
    ) -> Result<Vec<Candle>, ExchangeError> {
        self.klines(symbol, interval, limit).await
    }
}

#[async_trait::async_trait]
impl MarketDataClient for BinanceClient {
    fn default_market_type(&self) -> MarketType {
        MarketType::Spot
    }

    async fn fetch_recent_trades(
        &self,
        symbol: &str,
        limit: u16,
    ) -> Result<Vec<Trade>, ExchangeError> {
        self.recent_trades(symbol, limit).await
    }

    async fn fetch_perpetual_info(
        &self,
        _symbol: &str,
    ) -> Result<Option<PerpetualMarketInfo>, ExchangeError> {
        Ok(None)
    }
}

impl BinanceClient {
    /// GET /api/v3/klines - OHLCV candles.
    /// Binance allows at most 1000 klines per request; larger limits are capped.
    ///
    /// # Errors
    /// Returns `ExchangeError` on HTTP failure, rate limit, or invalid JSON.
    pub async fn klines(
        &self,
        symbol: &str,
        interval: &str,
        limit: u16,
    ) -> Result<Vec<Candle>, ExchangeError> {
        self.rate_limiter.acquire().await;

        let limit = limit.min(BINANCE_KLINES_MAX);
        let interval = parse_canonical_interval(interval);
        let url = format!("{}{PATH_KLINES}", self.base_url);
        let client = self.client.clone();
        let symbol = symbol.to_uppercase();
        let interval = interval.to_string();

        retry_with_backoff(&self.retry_config, || {
            let url = url.clone();
            let client = client.clone();
            let symbol = symbol.clone();
            let interval = interval.clone();
            async move {
                let res = client
                    .get(&url)
                    .query(&[
                        ("symbol", symbol.as_str()),
                        ("interval", interval.as_str()),
                        ("limit", &limit.to_string()),
                    ])
                    .send()
                    .await?;
                if !res.status().is_success() {
                    let status = res.status();
                    let body = res.text().await.unwrap_or_default();
                    let first_line = body.lines().next().unwrap_or("");
                    return Err(ExchangeError::Api(format!(
                        "Binance klines {status}: {first_line}"
                    )));
                }
                let body_text = res.text().await?;
                let res: Vec<Vec<serde_json::Value>> =
                    parse_json_api_body(&body_text, "Binance klines")?;
                let candles = res
                    .into_iter()
                    .filter_map(|arr| {
                        if arr.len() >= 6 {
                            let open_time = arr[0].as_i64()?;
                            let open = arr[1].as_str()?.parse().ok()?;
                            let high = arr[2].as_str()?.parse().ok()?;
                            let low = arr[3].as_str()?.parse().ok()?;
                            let close = arr[4].as_str()?.parse().ok()?;
                            let volume = arr[5].as_str()?.parse().ok()?;
                            Some(Candle {
                                open_time,
                                open,
                                high,
                                low,
                                close,
                                volume,
                            })
                        } else {
                            None
                        }
                    })
                    .collect();
                Ok(candles)
            }
        })
        .await
    }

    /// Get price at session open (00:00 UTC). Not rolling 24h ago.
    /// Uses cache; key includes session timestamp so it resets at each session.
    ///
    /// # Errors
    /// Returns `ExchangeError` if klines fail or no session open price is found.
    pub async fn get_price_at_utc_midnight(&self, symbol: &str) -> Result<f64, ExchangeError> {
        let session_open_secs = crate::session_open_timestamp_utc_secs();
        let session_open_ms = session_open_secs * (MS_PER_SEC as u64);
        let session_open_ms_i64 = session_open_ms.try_into().unwrap_or(i64::MAX);
        crate::common::utc_midnight::price_at_utc_midnight(
            &self.price_at_utc_midnight_cache,
            symbol,
            session_open_ms_i64,
            || self.klines(symbol, "1h", 48),
            &format!("No candles found for {symbol}"),
            &format!("Could not find session open price for {symbol}"),
        )
        .await
    }

    /// GET /api/v3/exchangeInfo - symbol list (all TRADING pairs, any quote).
    ///
    /// # Errors
    /// Returns `ExchangeError` on HTTP failure or invalid JSON.
    pub async fn usdt_symbols(&self) -> Result<Vec<String>, ExchangeError> {
        #[derive(Deserialize)]
        struct ExchangeInfo {
            symbols: Vec<SymbolInfo>,
        }
        #[derive(Deserialize)]
        struct SymbolInfo {
            symbol: String,
            #[serde(rename = "quoteAsset")]
            _quote_asset: String,
            status: String,
        }

        // Check cache first
        if let Some(cached) = self.symbols_cache.get(&()).await {
            return Ok(cached);
        }

        // Rate limit
        self.rate_limiter.acquire().await;

        let url = format!("{}{PATH_EXCHANGE_INFO}", self.base_url);
        let client = self.client.clone();

        let result: Vec<String> = retry_with_backoff(&self.retry_config, || {
            let url = url.clone();
            let client = client.clone();
            async move {
                let res = client.get(&url).send().await?;
                if !res.status().is_success() {
                    let status = res.status();
                    let body = res.text().await.unwrap_or_default();
                    let first_line = body.lines().next().unwrap_or("");
                    return Err(ExchangeError::Api(format!(
                        "Binance exchangeInfo {status}: {first_line}"
                    )));
                }
                let body_text = res.text().await?;
                let info: ExchangeInfo = parse_json_api_body(&body_text, "Binance exchangeInfo")?;
                Ok(info
                    .symbols
                    .into_iter()
                    .filter(|s| s.status == BINANCE_STATUS_TRADING)
                    .map(|s| s.symbol)
                    .collect())
            }
        })
        .await?;

        // Cache the result
        self.symbols_cache.set((), result.clone()).await;
        Ok(result)
    }

    /// GET /api/v3/trades — recent public trades.
    ///
    /// # Errors
    /// Returns `ExchangeError` on HTTP failure, rate limit, or invalid JSON.
    pub async fn recent_trades(
        &self,
        symbol: &str,
        limit: u16,
    ) -> Result<Vec<Trade>, ExchangeError> {
        self.rate_limiter.acquire().await;
        let limit = limit.clamp(1, BINANCE_TRADES_MAX);
        let symbol = symbol.to_uppercase();
        let url = format!("{}{PATH_TRADES}", self.base_url);
        let res = self
            .client
            .get(&url)
            .query(&[("symbol", symbol.as_str()), ("limit", &limit.to_string())])
            .send()
            .await?;
        if !res.status().is_success() {
            let status = res.status();
            let body = res.text().await.unwrap_or_default();
            return Err(ExchangeError::Api(format!(
                "Binance trades {status}: {body}"
            )));
        }
        let rows: Vec<BinanceTradeRow> = res.json().await?;
        Ok(rows
            .into_iter()
            .filter_map(|row| {
                let price = row.price.parse().ok()?;
                let quantity = row.qty.parse().ok()?;
                Some(Trade {
                    price,
                    quantity,
                    side: if row.is_buyer_maker {
                        TradeSide::Sell
                    } else {
                        TradeSide::Buy
                    },
                    timestamp_ms: row.time,
                })
            })
            .collect())
    }
}

impl Default for BinanceClient {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Deserialize)]
struct BinanceTicker24h {
    symbol: String,
    #[serde(deserialize_with = "deser_f64_str", rename = "lastPrice")]
    last_price: f64,
    #[serde(deserialize_with = "deser_f64_str", rename = "priceChange", default)]
    _price_change: f64, // Deserialized; unused
    #[serde(
        deserialize_with = "deser_f64_str",
        rename = "priceChangePercent",
        default
    )]
    _price_change_pct: f64, // Deserialized; unused
    #[serde(deserialize_with = "deser_f64_str")]
    volume: f64,
    // Extended fields - all optional
    #[serde(deserialize_with = "deser_f64_str_opt", rename = "highPrice", default)]
    high_price: Option<f64>,
    #[serde(deserialize_with = "deser_f64_str_opt", rename = "lowPrice", default)]
    low_price: Option<f64>,
    #[serde(
        deserialize_with = "deser_f64_str_opt",
        rename = "weightedAvgPrice",
        default
    )]
    weighted_avg_price: Option<f64>,
    #[serde(
        deserialize_with = "deser_f64_str_opt",
        rename = "prevClosePrice",
        default
    )]
    prev_close_price: Option<f64>,
    #[serde(
        deserialize_with = "deser_f64_str_opt",
        rename = "quoteVolume",
        default
    )]
    quote_volume: Option<f64>,
    #[serde(default)]
    count: Option<u64>,
    #[serde(rename = "openTime", default)]
    open_time: Option<i64>,
    #[serde(rename = "closeTime", default)]
    close_time: Option<i64>,
    #[serde(rename = "firstId", default)]
    first_id: Option<u64>,
    #[serde(rename = "lastId", default)]
    last_id: Option<u64>,
    #[serde(deserialize_with = "deser_f64_str_opt", rename = "lastQty", default)]
    last_qty: Option<f64>,
    #[serde(deserialize_with = "deser_f64_str_opt", rename = "openPrice", default)]
    open_price: Option<f64>,
}

impl BinanceTicker24h {
    fn try_into_ticker(self) -> Ticker24h {
        let extended = crate::TickerExtended {
            high_24h: self.high_price,
            low_24h: self.low_price,
            weighted_avg_price: self.weighted_avg_price,
            prev_day_close: self.prev_close_price,
            quote_volume: self.quote_volume,
            num_trades: self.count,
            stats_open_time: self.open_time,
            stats_close_time: self.close_time,
            first_trade_id: self.first_id,
            last_trade_id: self.last_id,
            last_trade_qty: self.last_qty,
            rolling_24h_open: self.open_price,
        };

        Ticker24h {
            symbol: self.symbol,
            last_price: self.last_price,
            last_price_display: None,
            volume: self.volume,
            price_at_utc_midnight: None,
            bid_price: None,
            ask_price: None,
            extended: Some(extended),
        }
    }
}

#[derive(Debug, Deserialize)]
struct BinanceTradeRow {
    price: String,
    #[serde(rename = "qty")]
    qty: String,
    time: i64,
    #[serde(rename = "isBuyerMaker")]
    is_buyer_maker: bool,
}

#[cfg(test)]
mod tests {
    use crate::interval::{CANONICAL_INTERVAL_TEST_CASES, parse_canonical_interval};

    /// All toolbar intervals (1m–30m, 1h–12h, D, W, M, 3M) must map to a Binance-supported interval.
    #[test]
    fn binance_interval_normalizer_all_toolbar_intervals() {
        for (input, expected) in CANONICAL_INTERVAL_TEST_CASES {
            assert_eq!(
                parse_canonical_interval(input),
                *expected,
                "input {input:?}"
            );
        }
    }
}
