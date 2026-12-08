// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

/** Wire/API quote currency codes (uppercase). */
export enum QuoteCurrency {
  Usdt = 'USDT',
  Usdc = 'USDC',
  Busd = 'BUSD',
  Fdusd = 'FDUSD',
  Tusd = 'TUSD',
  Usdd = 'USDD',
  Usdp = 'USDP',
  Dai = 'DAI',
  Frax = 'FRAX',
  Btc = 'BTC',
  Eth = 'ETH',
  Bnb = 'BNB',
  Eur = 'EUR',
  Gbp = 'GBP',
  Aud = 'AUD',
  Try = 'TRY',
  Brl = 'BRL',
  Idr = 'IDR',
  Usd = 'USD',
}

export const QUOTE_CURRENCY_SPOT_DEFAULT = QuoteCurrency.Usdt;
export const QUOTE_CURRENCY_PERPETUAL_DEFAULT = QuoteCurrency.Usd;

/** Longest-first order for symbol suffix parsing. */
export const QUOTE_CURRENCIES_PARSE_ORDER: readonly QuoteCurrency[] = [
  QuoteCurrency.Usdt,
  QuoteCurrency.Usdc,
  QuoteCurrency.Busd,
  QuoteCurrency.Fdusd,
  QuoteCurrency.Tusd,
  QuoteCurrency.Usdd,
  QuoteCurrency.Usdp,
  QuoteCurrency.Dai,
  QuoteCurrency.Frax,
  QuoteCurrency.Btc,
  QuoteCurrency.Eth,
  QuoteCurrency.Bnb,
  QuoteCurrency.Eur,
  QuoteCurrency.Gbp,
  QuoteCurrency.Aud,
  QuoteCurrency.Try,
  QuoteCurrency.Brl,
  QuoteCurrency.Idr,
  QuoteCurrency.Usd,
];

export const MARKET_PICKER_PRIMARY_QUOTES: readonly QuoteCurrency[] = [
  QuoteCurrency.Usdt,
  QuoteCurrency.Usdc,
  QuoteCurrency.Usd,
  QuoteCurrency.Btc,
  QuoteCurrency.Eth,
  QuoteCurrency.Eur,
  QuoteCurrency.Gbp,
  QuoteCurrency.Bnb,
];

export const MARKET_PICKER_PERPETUAL_QUOTES: readonly QuoteCurrency[] = [
  QuoteCurrency.Usd,
  QuoteCurrency.Usdc,
];

export const MARKET_PICKER_DEFAULT_SPOT_QUOTE = QUOTE_CURRENCY_SPOT_DEFAULT;
export const MARKET_PICKER_DEFAULT_PERPETUAL_QUOTE =
  QUOTE_CURRENCY_PERPETUAL_DEFAULT;

export const MARKET_PICKER_OTHER_QUOTES: readonly QuoteCurrency[] =
  QUOTE_CURRENCIES_PARSE_ORDER.filter(
    (quote) => !MARKET_PICKER_PRIMARY_QUOTES.includes(quote),
  );

/** Parses quote currency. */
export function parseQuoteCurrency(
  value: string | null | undefined,
): QuoteCurrency | null {
  const normalized = (value || '').trim().toUpperCase();
  if (!normalized) return null;
  return (
    QUOTE_CURRENCIES_PARSE_ORDER.find((quote) => quote === normalized) ?? null
  );
}

/** Quote currency or default. */
export function quoteCurrencyOrDefault(
  value: string | null | undefined,
  fallback: QuoteCurrency,
): QuoteCurrency {
  return parseQuoteCurrency(value) ?? fallback;
}
