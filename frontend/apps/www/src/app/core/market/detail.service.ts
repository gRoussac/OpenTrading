// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { API_PREFIX } from '../constants/api.constants';
import type { MarketType } from './market-type.util';

/** Payload returned by GET /api/markets/:symbol?exchange_id= */
export interface DetailTickerPayload {
  symbol: string;
  exchange_id: number;
  market_type?: MarketType;
  last_price: number;
  /** Exchange-provided price string when API sends it. */
  last_price_display?: string;
  price_at_utc_midnight: number;
  volume: number;
  /** Top-level bid/ask when provided by feed (e.g. Binance). */
  bid_price?: number | null;
  ask_price?: number | null;
  /** Base asset display name from data feed (e.g. Bitcoin for BTC). Empty when unknown. */
  base_asset_name?: string;
  /** Quote asset display name (e.g. Tether for USDT). Empty when unknown. */
  quote_asset_name?: string;
  extended?: DetailTickerExtended;
  perpetual?: PerpetualMarketInfo;
}

/** Optional perpetual-only fields from the markets API. */
export interface PerpetualMarketInfo {
  funding_rate?: number | null;
  predicted_funding?: number | null;
  open_interest?: number | null;
  open_interest_delta?: number | null;
  mark_price?: number | null;
  index_price?: number | null;
  basis?: number | null;
  long_short_ratio?: number | null;
  liquidation_statistics?: Record<string, unknown> | null;
  exchange_specific?: Record<string, unknown> | null;
}

/** Optional extended fields when backend provides them. */
export interface DetailTickerExtended {
  high_24h?: number;
  low_24h?: number;
  weighted_avg_price?: number;
  prev_day_close?: number;
  quote_volume?: number;
  num_trades?: number;
  rolling_24h_open?: number;
  best_bid_price?: number | null;
  best_ask_price?: number | null;
}

/** Selection passed from sidebar (symbol + exchange + market type). */
export interface DetailSelection {
  symbol: string;
  exchangeId: number;
  exchange: string;
  marketType: MarketType;
}

/** View model for the detail panel (payload + computed display fields). */
export interface DetailTicker extends DetailTickerPayload {
  changeMidnight?: number;
  changePercentMidnight?: number;
}

/** Loads and caches detail-panel market metadata for the current selection. */
@Injectable({
  providedIn: 'root',
})
export class DetailService {
  private readonly http = inject(HttpClient);

  /**
   * Fetches ticker for the given symbol and exchange. 24h change is derived from
   * price_at_utc_midnight when present.
   */
  getTicker(
    symbol: string,
    exchangeId: number,
    marketType: MarketType,
  ): Observable<DetailTicker | null> {
    const url = `${API_PREFIX}/markets/${encodeURIComponent(symbol)}`;
    return this.http
      .get<DetailTickerPayload>(url, {
        params: {
          exchange_id: exchangeId,
          market_type: marketType,
        },
      })
      .pipe(map((payload) => this.toDetailTicker(payload)));
  }

  private toDetailTicker(p: DetailTickerPayload): DetailTicker {
    const ticker: DetailTicker = { ...p, exchange_id: p.exchange_id };
    if (
      p.last_price > 0 &&
      p.price_at_utc_midnight != null &&
      Number.isFinite(p.price_at_utc_midnight) &&
      p.price_at_utc_midnight !== 0
    ) {
      ticker.changeMidnight = p.last_price - p.price_at_utc_midnight;
      ticker.changePercentMidnight =
        (ticker.changeMidnight / p.price_at_utc_midnight) * 100;
    }
    return ticker;
  }
}
