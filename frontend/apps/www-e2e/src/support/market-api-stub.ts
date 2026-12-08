// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

/**
 * Browser → Nest `/api/markets/**` stubs (avoids exchange upstream rate limits).
 *
 * Kill switch (real upstream for debugging):
 *   CYPRESS_liveMarkets=1   or   --env liveMarkets=1
 *   (bridged to `Cypress.expose('liveMarkets')` in cypress.config)
 *
 * Default policy (see `applyDefaultMarketStubsForSpec`):
 * - Chart settle / golden specs: stub catalog + quotes; leave OHLC REST live.
 * - All other specs (including sidebar layout): stub the full market surface
 *   (including OHLC REST).
 * WebSockets: see `market-ws-stub.ts` (installed on every page load).
 */

const DAY_MS = 86_400_000;

/** Specs that need live OHLC REST for `load_settled` / goldens / paint seals. */
/** Chart band + shell app-boot need live OHLC REST for load_settled / goldens. */
const LIVE_OHLC_SPEC_RE = /(chart-|shell-5001-app)/i;

export type MarketStubOptions = {
  /** Stub GET .../ohlc. Default true. */
  ohlc?: boolean;
  /** Stub GET .../orderbook. Default true. */
  orderbook?: boolean;
  /** Stub GET .../performance. Default true. */
  performance?: boolean;
  /** Stub ticker / trades. Default true. */
  quotes?: boolean;
  /** Stub exchanges / search / browse / popular. Default true. */
  catalog?: boolean;
};

/** True when the operator asked for real Nest→exchange market HTTP. */
export function isLiveMarketsEnabled(): boolean {
  const raw = Cypress.expose('liveMarkets');
  return raw === true || raw === 1 || raw === '1' || raw === 'true';
}

/** Builds synthetic OHLC candles for trend/seasonal stubs. */
export function fakeOhlcCandles(limit = 100): {
  open_time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}[] {
  const n = Math.max(1, Math.min(limit, 500));
  const end = Date.UTC(2026, 0, 15);
  const out: {
    open_time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }[] = [];
  let close = 60_000;
  for (let i = n - 1; i >= 0; i -= 1) {
    const open = close;
    close = open + ((i % 7) - 3) * 25;
    const high = Math.max(open, close) + 40;
    const low = Math.min(open, close) - 40;
    out.push({
      open_time: end - i * DAY_MS,
      open,
      high,
      low,
      close,
      volume: 1_000 + i * 10,
    });
  }
  return out;
}

/** Fixed ticker payload used for watchlist refresh + information panel. */
export function fakeTicker(symbol: string): Record<string, unknown> {
  return {
    symbol,
    exchange_id: 1,
    market_type: 'spot',
    last_price: 64_016.43,
    last_price_display: '64016.43',
    price_at_utc_midnight: 63_000,
    volume: 12_345.67,
    base_asset_name: 'Bitcoin',
    quote_asset_name: 'Tether',
    bid_price: 64_010,
    ask_price: 64_022,
    extended: {
      high_24h: 65_000,
      low_24h: 62_500,
      prev_day_close: 63_000,
      quote_volume: 1_000_000,
      best_bid_price: 64_010,
      best_ask_price: 64_022,
    },
  };
}

const FAKE_PERFORMANCE = {
  '1D': 1.61,
  '1W': 3.2,
  '1M': 8.5,
  '3M': 12.0,
  '6M': 18.4,
  '1Y': 42.0,
};

const FAKE_ORDERBOOK = {
  bids: [
    ['64010', '1.2'],
    ['64000', '2.5'],
    ['63990', '0.8'],
  ],
  asks: [
    ['64022', '1.1'],
    ['64030', '2.0'],
    ['64040', '0.5'],
  ],
};

const FAKE_EXCHANGES = [
  {
    exchange_id: 1,
    exchange: 'Binance',
    supported_market_types: ['spot', 'perpetual'],
    // Must cover every toolbar interval (`CANDLES_TOOLBAR_INTERVALS` / chart capabilities).
    supported_intervals: [
      '1m',
      '3m',
      '5m',
      '15m',
      '30m',
      '1h',
      '2h',
      '4h',
      '8h',
      '12h',
      '1d',
      '1w',
      '1M',
      '3M',
    ],
    capabilities: {
      bulk_ticker_24h: true,
      ws_bid_ask: true,
      native_long_period_candles: true,
    },
    symbol_format: 'concat',
  },
];

const FAKE_SEARCH_HITS = [
  {
    symbol: 'BTCUSDT',
    exchange_id: 1,
    exchange: 'Binance',
    base: 'BTC',
    quote: 'USDT',
    market_type: 'spot',
    base_name: 'Bitcoin',
  },
  {
    symbol: 'ETHUSDT',
    exchange_id: 1,
    exchange: 'Binance',
    base: 'ETH',
    quote: 'USDT',
    market_type: 'spot',
    base_name: 'Ethereum',
  },
  {
    symbol: 'SOLUSDT',
    exchange_id: 1,
    exchange: 'Binance',
    base: 'SOL',
    quote: 'USDT',
    market_type: 'spot',
    base_name: 'Solana',
  },
  {
    symbol: 'SOLUSDT',
    exchange_id: 2,
    exchange: 'Kucoin',
    base: 'SOL',
    quote: 'USDT',
    market_type: 'spot',
    base_name: 'Solana',
  },
];

/**
 * Intercepts market REST that Nest would forward to exchange upstreams.
 * No-op when `liveMarkets` is set.
 */
export function stubMarketUpstreamApis(options: MarketStubOptions = {}): void {
  if (isLiveMarketsEnabled()) {
    return;
  }

  const catalog = options.catalog !== false;
  const quotes = options.quotes !== false;
  const performance = options.performance !== false;
  const orderbook = options.orderbook !== false;
  const ohlc = options.ohlc !== false;

  if (catalog) {
    cy.intercept('GET', '**/api/markets/exchanges', {
      statusCode: 200,
      body: FAKE_EXCHANGES,
    }).as('marketExchanges');

    cy.intercept('GET', '**/api/markets/search*', {
      statusCode: 200,
      body: FAKE_SEARCH_HITS,
    }).as('marketSearch');

    cy.intercept('GET', '**/api/markets/browse*', {
      statusCode: 200,
      body: FAKE_SEARCH_HITS,
    }).as('marketBrowse');

    cy.intercept('GET', '**/api/markets/popular*', {
      statusCode: 200,
      body: FAKE_SEARCH_HITS,
    }).as('marketPopular');
  }

  if (ohlc) {
    cy.intercept('GET', '**/api/markets/*/ohlc*', (req) => {
      const limitRaw = String(req.query['limit'] ?? '100');
      const limit = Number.parseInt(limitRaw, 10);
      req.reply({
        statusCode: 200,
        body: fakeOhlcCandles(Number.isFinite(limit) ? limit : 100),
      });
    }).as('marketOhlc');
  }

  if (performance) {
    cy.intercept('GET', '**/api/markets/*/performance*', {
      statusCode: 200,
      body: FAKE_PERFORMANCE,
    }).as('marketPerformance');
  }

  if (orderbook) {
    cy.intercept('GET', '**/api/markets/*/orderbook*', {
      statusCode: 200,
      body: FAKE_ORDERBOOK,
    }).as('marketOrderbook');
  }

  if (quotes) {
    cy.intercept('GET', '**/api/markets/*/trades*', {
      statusCode: 200,
      body: [],
    }).as('marketTrades');

    cy.intercept(
      {
        method: 'GET',
        url: /\/api\/markets\/[^/?]+(\?.*)?$/,
      },
      (req) => {
        const path = req.url.replace(/\?.*$/, '');
        const symbol = decodeURIComponent(path.split('/').pop() ?? 'BTCUSDT');
        const reserved = new Set([
          'exchanges',
          'search',
          'browse',
          'popular',
          'ohlc',
          'performance',
          'orderbook',
          'trades',
        ]);
        if (reserved.has(symbol)) {
          if (symbol === 'exchanges' && catalog) {
            req.reply({ statusCode: 200, body: FAKE_EXCHANGES });
            return;
          }
          if (
            catalog &&
            (symbol === 'search' || symbol === 'browse' || symbol === 'popular')
          ) {
            req.reply({ statusCode: 200, body: FAKE_SEARCH_HITS });
            return;
          }
          req.continue();
          return;
        }
        req.reply({ statusCode: 200, body: fakeTicker(symbol) });
      },
    ).as('marketTicker');
  }
}

/**
 * Applies the default stub policy for the current spec file.
 * Call from `support/e2e.ts` `beforeEach` (or before `cy.reload`).
 */
export function applyDefaultMarketStubsForSpec(specName?: string): void {
  if (isLiveMarketsEnabled()) {
    return;
  }
  const name = specName ?? Cypress.spec.relative;
  // info-1006 owns the ticker hold (must not auto-reply quotes).
  if (/info-1006-load-hold/i.test(name)) {
    stubMarketUpstreamApis({ quotes: false });
    return;
  }
  if (LIVE_OHLC_SPEC_RE.test(name)) {
    stubMarketUpstreamApis({ ohlc: false });
    return;
  }
  stubMarketUpstreamApis();
}
