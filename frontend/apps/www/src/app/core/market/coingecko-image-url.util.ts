// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { symbolToBase } from './asset-name.util';

/**
 * Rewrites CoinGecko icon URLs to assets.coingecko.com /small/ without query.
 */
export function normalizeCoinGeckoImageUrl(
  url: string | null | undefined,
): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('/api/asset-icons') ||
    trimmed.includes('/api/asset-icons/')
  ) {
    return trimmed;
  }
  const withoutQuery = trimmed.split('?')[0] ?? trimmed;
  return withoutQuery
    .replace(
      /^https?:\/\/coin-images\.coingecko\.com\//i,
      'https://assets.coingecko.com/',
    )
    .replace('/large/', '/small/');
}

/**
 * Absolute same-origin icon URL for a base asset symbol.
 * Pair-looking inputs (e.g. AVAXBRL) are reduced via symbolToBase first.
 * Uses `/img/:base` so clients are not stuck on a previously cached 404 for
 * the legacy `/asset-icons/:base` path.
 */
export function assetIconSrcForBase(
  base: string | null | undefined,
): string | null {
  const key = symbolToBase((base || '').trim().toUpperCase());
  if (!key || !/^[A-Z0-9]+$/.test(key)) {
    return null;
  }
  const relative = `api/asset-icons/img/${encodeURIComponent(key)}`;
  if (typeof document === 'undefined') {
    return `/${relative}`;
  }
  return new URL(relative, document.baseURI).href;
}

/**
 * Display URL for an asset icon: prefer base-symbol proxy (Firefox-safe).
 * Falls back to normalizing a remote URL only when no base is available.
 */
export function toDisplayAssetImageUrl(
  url: string | null | undefined,
  base?: string | null,
): string | null {
  const byBase = assetIconSrcForBase(base);
  if (byBase) {
    return byBase;
  }
  return normalizeCoinGeckoImageUrl(url);
}
