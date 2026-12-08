// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { describe, expect, it } from 'vitest';
import {
  assetIconSrcForBase,
  normalizeCoinGeckoImageUrl,
  toDisplayAssetImageUrl,
} from './coingecko-image-url.util';

describe('normalizeCoinGeckoImageUrl', () => {
  it('rewrites coin-images host to assets and large to small', () => {
    expect(
      normalizeCoinGeckoImageUrl(
        'https://coin-images.coingecko.com/coins/images/69/large/monero_logo.png?1696501460',
      ),
    ).toBe(
      'https://assets.coingecko.com/coins/images/69/small/monero_logo.png',
    );
  });

  it('returns null for empty input', () => {
    expect(normalizeCoinGeckoImageUrl(null)).toBeNull();
    expect(normalizeCoinGeckoImageUrl('  ')).toBeNull();
  });
});

describe('assetIconSrcForBase', () => {
  it('builds a same-origin path with no third-party host', () => {
    const src = assetIconSrcForBase('xmr');
    expect(src).toMatch(/\/api\/asset-icons\/img\/XMR$/);
    expect(src).not.toMatch(/coingecko/i);
  });

  it('rejects empty or slash pairs; strips quote suffixes', () => {
    expect(assetIconSrcForBase('')).toBeNull();
    expect(assetIconSrcForBase('XMR/USDT')).toBeNull();
    expect(assetIconSrcForBase('AVAXBRL')).toMatch(
      /\/api\/asset-icons\/img\/AVAX$/,
    );
    expect(assetIconSrcForBase('SOLUSDT')).toMatch(
      /\/api\/asset-icons\/img\/SOL$/,
    );
  });
});

describe('toDisplayAssetImageUrl', () => {
  it('prefers base-symbol proxy over remote CoinGecko URL', () => {
    const src = toDisplayAssetImageUrl(
      'https://coin-images.coingecko.com/coins/images/69/large/monero_logo.png',
      'XMR',
    );
    expect(src).toMatch(/\/api\/asset-icons\/img\/XMR$/);
    expect(src).not.toMatch(/coingecko/i);
  });
});
