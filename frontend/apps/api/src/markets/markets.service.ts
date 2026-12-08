// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { firstValueFrom } from 'rxjs';
import { RustBackendConfigService } from '../config/rust-backend-config.service';

/** Minimum length of search query to call backend (shorter returns empty). */
const MIN_SEARCH_QUERY_LENGTH = 3;

const MARKETS_EXCHANGES_PATH = '/markets/exchanges';
const MARKETS_SEARCH_PATH = '/markets/search';
const MARKETS_BROWSE_PATH = '/markets/browse';
const MARKETS_POPULAR_PATH = '/markets/popular';
const MARKETS_OHLC_SUFFIX = '/ohlc';
const MARKETS_PERFORMANCE_SUFFIX = '/performance';
const MARKETS_ORDERBOOK_SUFFIX = '/orderbook';
const MARKETS_TRADES_SUFFIX = '/trades';

/** Raw market data from Rust backend; omits 24h percent change. */
export interface RawMarketData {
  symbol: string;
  last_price: number;
  price_at_utc_midnight: number;
  volume: number;
  /** Base asset display name (e.g. Solana, Bitcoin). Empty when unknown. */
  base_asset_name?: string;
  /** Quote asset display name (e.g. Tether for USDT). Empty when unknown. */
  quote_asset_name?: string;
}

export interface Candle {
  open_time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketSearchHitDto {
  symbol: string;
  exchange_id: number;
  exchange: string;
  base: string;
  quote: string;
  market_type?: string;
  base_name?: string | null;
  base_image_url?: string | null;
}

export interface MarketSearchOptions {
  q: string;
  marketType: string;
  exchangeId?: number;
  quote?: string;
  limit?: number;
}

export interface MarketBrowseOptions {
  marketType: string;
  exchangeId?: number;
  quote?: string | null;
  q?: string | null;
  limit?: number;
}

export interface MarketPopularOptions {
  exchangeId?: number | null;
  quote?: string | null;
  limit?: number;
}

export interface ExchangeEntryDto {
  exchange_id: number;
  exchange: string;
  supported_market_types?: string[];
  supported_intervals?: string[];
  capabilities?: {
    bulk_ticker_24h: boolean;
    ws_bid_ask: boolean;
    native_long_period_candles: boolean;
  };
  trade_url_template?: string;
  symbol_format?:
    'concat' | 'hyphen' | 'slash' | 'lowercase_slash' | 'underscore';
}

/** MarketsService — public API. */
@Injectable()
export class MarketsService {
  private readonly logger = new Logger(MarketsService.name);
  private readonly baseUrl = this.rustBackendConfig.getBaseUrl();
  /** Cached once from Rust backend; exchanges effectively never change. */
  private exchangeCache: ExchangeEntryDto[] | null = null;

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly httpService: HttpService,
    private readonly rustBackendConfig: RustBackendConfigService,
  ) {}

  /** List exchanges: fetches once from Rust backend, then returns cache. */
  async getExchanges(): Promise<ExchangeEntryDto[]> {
    if (this.exchangeCache) return this.exchangeCache;
    try {
      const res = await firstValueFrom(
        this.httpService.get<ExchangeEntryDto[]>(
          `${this.baseUrl}${MARKETS_EXCHANGES_PATH}`,
          { timeout: 5000, proxy: false },
        ),
      );
      this.exchangeCache = res.data ?? [];
      return this.exchangeCache;
    } catch (err: unknown) {
      this.logger.error(`Exchanges list: ${err}`);
      throw err;
    }
  }

  /** Label for exchange id from cache; call getExchanges() first to prime. Returns id as string if unknown. */
  getExchangeLabel(exchangeId: number): string {
    const entry = this.exchangeCache?.find((e) => e.exchange_id === exchangeId);
    return entry?.exchange ?? String(exchangeId);
  }

  /** Search symbols with optional exchange, quote, and limit filters. */
  async searchSymbols(
    options: MarketSearchOptions,
  ): Promise<MarketSearchHitDto[]> {
    const query = (options.q || '').trim();
    if (query.length < MIN_SEARCH_QUERY_LENGTH) {
      return [];
    }
    const params: Record<string, string> = {
      q: query,
      market_type: options.marketType,
    };
    if (options.exchangeId != null) {
      params.exchange_id = String(options.exchangeId);
    }
    if (options.quote) {
      params.quote = options.quote;
    }
    if (options.limit != null) {
      params.limit = String(options.limit);
    }
    try {
      const res = await firstValueFrom(
        this.httpService.get<MarketSearchHitDto[]>(
          `${this.baseUrl}${MARKETS_SEARCH_PATH}`,
          { params, timeout: 5000, proxy: false },
        ),
      );
      return res.data ?? [];
    } catch (err) {
      this.logger.warn(`Search symbols failed: ${err}`);
      return [];
    }
  }

  /** Browse symbols by exchange and/or quote; optional substring filter. */
  async browseSymbols(
    options: MarketBrowseOptions,
  ): Promise<MarketSearchHitDto[]> {
    const hasExchange = options.exchangeId != null;
    const hasQuote = Boolean((options.quote || '').trim());
    if (!hasExchange && !hasQuote) {
      return [];
    }
    const params: Record<string, string> = {
      market_type: options.marketType,
    };
    if (options.exchangeId != null) {
      params.exchange_id = String(options.exchangeId);
    }
    if (options.quote) {
      params.quote = options.quote;
    }
    const q = (options.q || '').trim();
    if (q) {
      params.q = q;
    }
    if (options.limit != null) {
      params.limit = String(options.limit);
    }
    try {
      const res = await firstValueFrom(
        this.httpService.get<MarketSearchHitDto[]>(
          `${this.baseUrl}${MARKETS_BROWSE_PATH}`,
          { params, timeout: 5000, proxy: false },
        ),
      );
      return res.data ?? [];
    } catch (err) {
      this.logger.warn(`Browse symbols failed: ${err}`);
      return [];
    }
  }

  /** Top spot pairs by 24h volume on one exchange (default Binance). */
  async popularSymbols(
    options: MarketPopularOptions = {},
  ): Promise<MarketSearchHitDto[]> {
    const params: Record<string, string> = {};
    if (options.exchangeId != null) {
      params.exchange_id = String(options.exchangeId);
    }
    if (options.quote) {
      params.quote = options.quote;
    }
    if (options.limit != null) {
      params.limit = String(options.limit);
    }
    try {
      const res = await firstValueFrom(
        this.httpService.get<MarketSearchHitDto[]>(
          `${this.baseUrl}${MARKETS_POPULAR_PATH}`,
          { params, timeout: 8000, proxy: false },
        ),
      );
      return res.data ?? [];
    } catch (err) {
      this.logger.warn(`Popular symbols failed: ${err}`);
      return [];
    }
  }

  /**
   * Fetches raw ticker from Rust backend (no 24h percent change).
   * Returns null only for a real upstream 404. 502/503/timeouts throw so
   * callers do not collapse exchange outages into "Market not found".
   */
  async getMarketBySymbol(
    symbol: string,
    exchangeId: number,
    marketType: string,
  ): Promise<RawMarketData | null> {
    const params: Record<string, string> = {
      exchange_id: String(exchangeId),
      market_type: marketType,
    };
    try {
      const response = await firstValueFrom(
        this.httpService.get<RawMarketData>(
          `${this.baseUrl}/markets/${encodeURIComponent(symbol)}`,
          {
            params,
            timeout: 5000,
            proxy: false,
            validateStatus: (status) => status === 200,
          },
        ),
      );
      return response.data;
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response
        ?.status;
      const upstreamBody = (err as { response?: { data?: unknown } })?.response
        ?.data;
      const upstreamMessage =
        upstreamBody &&
        typeof upstreamBody === 'object' &&
        upstreamBody !== null &&
        'error' in upstreamBody &&
        typeof (upstreamBody as { error: unknown }).error === 'string'
          ? (upstreamBody as { error: string }).error
          : undefined;
      if (status === 404) return null;
      if (status === 502) {
        this.logger.warn(
          `Market ${symbol} exchange_id=${exchangeId}: upstream 502`,
        );
        throw new BadGatewayException(
          upstreamMessage ?? 'Exchange upstream failed',
        );
      }
      if (status === 503) {
        this.logger.warn(
          `Market ${symbol} exchange_id=${exchangeId}: upstream 503`,
        );
        throw new ServiceUnavailableException(
          upstreamMessage ?? 'Exchange upstream unavailable',
        );
      }
      const code = (err as { code?: string })?.code;
      if (code === 'ECONNABORTED') {
        this.logger.warn(
          `Market ${symbol} exchange_id=${exchangeId}: upstream timeout`,
        );
        throw new GatewayTimeoutException('Exchange upstream timeout');
      }
      this.logger.error(`Market ${symbol} exchange_id=${exchangeId}: ${err}`);
      throw err;
    }
  }

  /** Loads OHLC candles from the Rust backend for the requested market and interval. */
  async getOhlc(
    symbol: string,
    interval: string,
    limit: number,
    exchangeId: number,
    marketType: string,
  ): Promise<Candle[]> {
    const params: Record<string, string> = {
      exchange_id: String(exchangeId),
      interval,
      limit: String(limit),
      market_type: marketType,
    };
    try {
      const response = await firstValueFrom(
        this.httpService.get<Candle[]>(
          `${this.baseUrl}/markets/${symbol}${MARKETS_OHLC_SUFFIX}`,
          { params, proxy: false },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`Failed to fetch OHLC for ${symbol}: ${error}`);
      throw error;
    }
  }

  /** Period returns (1D, 1W, 1M, 3M, 6M, 1Y) from Rust backend. On Rust error returns {}. */
  async getPerformance(
    symbol: string,
    exchangeId: number,
    marketType: string,
  ): Promise<Record<string, number>> {
    try {
      const response = await firstValueFrom(
        this.httpService.get<Record<string, number>>(
          `${this.baseUrl}/markets/${encodeURIComponent(symbol)}${MARKETS_PERFORMANCE_SUFFIX}`,
          {
            params: {
              exchange_id: String(exchangeId),
              market_type: marketType,
            },
            proxy: false,
            timeout: 10000,
            validateStatus: () => true,
          },
        ),
      );
      if (response.status !== 200) {
        this.logger.warn(
          `Performance ${symbol} exchange_id=${exchangeId}: Rust returned ${response.status}`,
        );
        return {};
      }
      return response.data ?? {};
    } catch (error) {
      this.logger.warn(
        `Performance ${symbol} exchange_id=${exchangeId}: ${error}`,
      );
      return {};
    }
  }

  /** Loads the order book snapshot from the Rust backend. */
  async getOrderBook(
    symbol: string,
    exchangeId: number,
    marketType: string,
    depth?: number,
  ): Promise<unknown> {
    const params: Record<string, string> = {
      exchange_id: String(exchangeId),
      market_type: marketType,
    };
    if (depth != null) {
      params.depth = String(depth);
    }
    const response = await firstValueFrom(
      this.httpService.get(
        `${this.baseUrl}/markets/${encodeURIComponent(symbol)}${MARKETS_ORDERBOOK_SUFFIX}`,
        { params, proxy: false, timeout: 10000 },
      ),
    );
    return response.data;
  }

  /** Returns recent trades. */
  async getRecentTrades(
    symbol: string,
    exchangeId: number,
    marketType: string,
    limit?: number,
  ): Promise<unknown> {
    const params: Record<string, string> = {
      exchange_id: String(exchangeId),
      market_type: marketType,
    };
    if (limit != null) {
      params.limit = String(limit);
    }
    const response = await firstValueFrom(
      this.httpService.get(
        `${this.baseUrl}/markets/${encodeURIComponent(symbol)}${MARKETS_TRADES_SUFFIX}`,
        { params, proxy: false, timeout: 10000 },
      ),
    );
    return response.data;
  }
}
