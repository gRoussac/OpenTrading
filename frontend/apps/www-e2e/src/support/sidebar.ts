// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

/**
 * Sidebar e2e helpers — light theme, clean widgetbar storage, `__otSidebar` dump.
 */

import { waitLoadSettled } from './chart-dump';
import { VIEWPORT_HORIZONTAL, VIEWPORT_VERTICAL } from './e2e-geometry';
import { fakeTicker } from './market-api-stub';
import { installMarketWsStub, type MarketWsOrderBook } from './market-ws-stub';
import { seedDisplaySettings } from './theme';

export { VIEWPORT_HORIZONTAL, VIEWPORT_VERTICAL };

export const ORDER_BOOK_EXPANDED_KEY =
  'open-trading.detail.order-book-expanded';
export const DETAIL_EXPANDED_KEY = 'open-trading.detail.expanded';
export const LAYOUT_KEY = 'open-trading.widgetbar.layout-settings';
export const CHART_LOAD_DEBUG_STORAGE_KEY = 'open-trading.chart-load-debug';
export const OB_LAYOUT_DEBUG_STORAGE_KEY = 'open-trading.ob-layout-debug';
export const SIDEBAR_LAYOUT_DEBUG_STORAGE_KEY =
  'open-trading.sidebar-layout-debug';

/** Watchlist floor rem (must match `WATCHLIST_MIN_HEIGHT_REM` in www). */
export const WATCHLIST_MIN_HEIGHT_REM_E2E = 6;

/**
 * Wraps a flat layout bucket into landscape+portrait (orientation-keyed root).
 * Mega specs that seed rem heights must use this — bare flat JSON is ignored.
 */
export function wrapOrientedLayout(bucket: unknown): string {
  return JSON.stringify({ landscape: bucket, portrait: bucket });
}

/**
 * Asserts the current-orientation expand flag side equals `0` or `1`.
 */
export function assertExpandFlagStored(key: string, value: '0' | '1'): void {
  cy.window().should((win) => {
    const raw = win.localStorage.getItem(key);
    expect(raw, key).to.be.a('string');
    const parsed = JSON.parse(raw as string) as Record<string, string>;
    const orient = win.innerWidth >= win.innerHeight ? 'landscape' : 'portrait';
    expect(parsed[orient], `${key}.${orient}`).to.eq(value);
  });
}

/** Default center-chart interval load token (toolbar “D”). */
export const SIDEBAR_DEFAULT_LOAD_TOKEN = ':1d:';

export const SEL = {
  watchlist: '[data-test-id-widget-type="watchlist"]',
  orderbook: '[data-test-id-widget-type="orderbook"]',
  detail: '[data-test-id-widget-type="detail"]',
  detailHeader: '[data-test-id="detail-section-header"]',
  orderbookHeader: '[data-test-id="orderbook-section-header"]',
  orderbookMid: '.order-book-panel__spread-mid',
  orderbookRow: '.order-book-panel__row',
  orderbookRowAsk: '.order-book-panel__row--ask',
  orderbookRowBid: '.order-book-panel__row--bid',
  orderbookWalls: '.order-book-panel__walls',
  orderbookHeadMetrics: '.order-book-panel__head-metrics',
  watchlistRow: '.watchlist__row-wrap',
  listLeftover: '[data-test-id="widgetbar-list-leftover"]',
  obLeftover: '[data-test-id="widgetbar-ob-leftover"]',
  priceValue: '.detail__price-value',
  bidAsk: '.detail__price-bid-ask',
  stats: '.detail__stats',
  chart: '.detail__chart',
  chartTab: '.detail__chart-tab',
  performance: '.detail__performance',
  performancePanel: '.performance-panel',
  performanceCard: '.performance-panel__card',
  performanceLabel: '.performance-panel__label',
  performancePct: '.performance-panel__pct',
} as const;

/** Performance period labels expected in the Information panel. */
export const INFO_PERFORMANCE_PERIODS = [
  '1D',
  '1W',
  '1M',
  '3M',
  '6M',
  '1Y',
] as const;

/** Stats row labels expected in the Information panel. */
export const INFO_STATS_LABELS = [
  'Prev close',
  'Volume',
  'Base volume',
  'Low',
  'High',
  'Trades',
] as const;

export type OtSidebarDump = {
  listBottom: number | null;
  obTop: number | null;
  obBottom: number | null;
  obHeight: number | null;
  infoTop: number | null;
  infoBottom: number | null;
  infoHeight: number | null;
  infoContentBottom?: number | null;
  obContentBottom?: number | null;
  listLeftoverRem: number;
  listCompressRem: number;
  obLeftoverRem: number;
  infoLeftoverRem?: number;
  listContentRem?: number;
  orderBookExpanded: boolean;
  detailExpanded: boolean;
  cssVars: Record<string, string> | null;
  infoLayout?: {
    detailExpanded?: boolean;
    detailHeightRem?: number;
    detailSlotRem?: number;
    infoLeftoverRem?: number;
    detailHeightBeforeCollapseRem?: number | null;
    contentFitRem?: number;
    measuredContentRem?: number;
    paintedInfoHeightPx?: number;
    collapsedStuck?: boolean;
    infoTop?: number | null;
    infoBottom?: number | null;
  };
  obLayout?: {
    orderBookExpanded?: boolean;
    detailExpanded?: boolean;
    foldParked?: boolean;
    wallsFloorHeld?: boolean;
    orderbookHeightRem?: number;
    orderbookSlotRem?: number;
    orderbookHeightTargetRem?: number | null;
    listLeftoverRem?: number;
    listCompressRem?: number;
    listContentRem?: number;
    obLeftoverRem?: number;
    detailHeightRem?: number;
    obTop?: number | null;
    obBottom?: number | null;
    infoTop?: number | null;
    gapObToInfoPx?: number | null;
  };
};

/** Probe Ys used before/after expand, collapse, and drags. */
export type SidebarYProbe = {
  obTop: number;
  infoTop: number;
};

/** Pixel tolerance for expand/collapse Y stability (probe). */
export const EXPAND_COLLAPSE_Y_TOL_PX = 4;

/** Walls-only floor rem — storage/probe void check. */
const OB_WALLS_FLOOR_REM = 6.5;

export type VisitSidebarOptions = {
  /** Clear layout + expand keys (default true). */
  clearLayout?: boolean;
  layoutJson?: string;
  viewport?: { width: number; height: number };
  /** Override streamed depth without changing the default three-level fixture. */
  orderBook?: MarketWsOrderBook;
  /** Extra `localStorage` / window setup before Angular boots. */
  beforeLoad?: (win: Window) => void;
};

/** Light theme + chart-load debug + optional clean storage, then visit `/`. */
export function visitSidebar(options: VisitSidebarOptions = {}): void {
  const {
    clearLayout = true,
    layoutJson,
    viewport = VIEWPORT_HORIZONTAL,
    orderBook,
    beforeLoad,
  } = options;

  cy.viewport(viewport.width, viewport.height);
  cy.visit('/', {
    onBeforeLoad(win) {
      // Manual light via display-settings (`themeMode: 'light'`).
      seedDisplaySettings(win, { themeMode: 'light' });
      installMarketWsStub(win, orderBook);
      win.localStorage.setItem(CHART_LOAD_DEBUG_STORAGE_KEY, '1');
      win.localStorage.setItem(OB_LAYOUT_DEBUG_STORAGE_KEY, '1');
      win.localStorage.setItem(SIDEBAR_LAYOUT_DEBUG_STORAGE_KEY, '1');
      win.localStorage.removeItem('chart-interval');
      if (clearLayout) {
        win.localStorage.removeItem(LAYOUT_KEY);
        win.localStorage.removeItem(ORDER_BOOK_EXPANDED_KEY);
        win.localStorage.removeItem(DETAIL_EXPANDED_KEY);
      }
      if (layoutJson != null) {
        let payload: unknown = layoutJson;
        try {
          const parsed = JSON.parse(layoutJson) as Record<string, unknown>;
          if (
            parsed &&
            typeof parsed === 'object' &&
            !Array.isArray(parsed) &&
            !('landscape' in parsed) &&
            !('portrait' in parsed)
          ) {
            payload = JSON.stringify({
              landscape: parsed,
              portrait: parsed,
            });
          }
        } catch {
          payload = layoutJson;
        }
        win.localStorage.setItem(
          LAYOUT_KEY,
          typeof payload === 'string' ? payload : JSON.stringify(payload),
        );
      }
      beforeLoad?.(win);
    },
  });
  cy.closeDisclaimer();
}

/** Wait until `window.__otSidebar.dump` exists. */
export function waitOtSidebarProbe(timeout = 20_000): void {
  cy.window({ timeout }).should((win) => {
    expect(
      (win as Window & { __otSidebar?: { dump?: () => string } }).__otSidebar
        ?.dump,
      '__otSidebar.dump',
    ).to.be.a('function');
  });
}

/**
 * Wait until center charts emit `ot-center-chart-settled` (window flag + log).
 * Center stack only — not Information / OB / whole shell.
 */
export function waitOtCenterChartSettled(timeout = 45_000): void {
  cy.window({ timeout }).should((win) => {
    const ready = (
      win as Window & {
        __otCenterChartSettled?: { loadId?: string };
      }
    ).__otCenterChartSettled;
    expect(ready, 'window.__otCenterChartSettled').to.exist;
    expect(ready?.loadId, '__otCenterChartSettled.loadId').to.be.a('string').and
      .not.be.empty;
  });
}

/** Assert center Price chart canvas is painted (non-zero box). */
export function assertCenterChartsPainted(timeout = 20_000): void {
  cy.get('app-price-chart .price-chart__container', { timeout }).should(
    'be.visible',
  );
  cy.get('app-price-chart .price-chart__container canvas', { timeout })
    .should('exist')
    .and(($canvases) => {
      const painted = [...$canvases].some((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 32 && box.height > 32;
      });
      expect(painted, 'price chart canvas painted').to.eq(true);
    });
  cy.window({ timeout }).should((win) => {
    const ot = (
      win as Window & {
        __ot?: { paneSnap?: () => string };
      }
    ).__ot;
    expect(ot?.paneSnap, '__ot.paneSnap').to.be.a('function');
    const panes = JSON.parse(ot!.paneSnap!()) as Array<{
      paneId?: string;
      candleCount?: number;
      seriesLength?: number | null;
    }>;
    const price = panes.find(
      (p) => typeof p.paneId === 'string' && p.paneId.includes('price'),
    );
    expect(price, 'price pane in paneSnap').to.exist;
    expect(price!.candleCount ?? 0, 'price candleCount').to.be.greaterThan(10);
  });
}

/** Assert document has no horizontal overflow (no page X scrollbar). */
export function assertNoPageXScroll(): void {
  cy.window().should((win) => {
    const doc = win.document.documentElement;
    const body = win.document.body;
    const layout = win.document.querySelector('.layout');
    const maxScroll = Math.max(
      doc.scrollWidth,
      body.scrollWidth,
      layout?.scrollWidth ?? 0,
    );
    const client = doc.clientWidth;
    expect(
      maxScroll,
      `page scrollWidth (${maxScroll}) vs clientWidth (${client})`,
    ).to.be.at.most(client + 1);
    const overflowX = win.getComputedStyle(body).overflowX;
    expect(overflowX, 'body overflow-x').to.be.oneOf(['hidden', 'clip']);
  });
}

/**
 * Shell ready gate before sidebar asserts: sidebar probe, center-chart settle,
 * load_settled dump, painted Price canvas, no page X scroll.
 */
export function waitAppUiReady(opts?: {
  loadToken?: string;
  timeout?: number;
}): void {
  const loadToken = opts?.loadToken ?? SIDEBAR_DEFAULT_LOAD_TOKEN;
  const timeout = opts?.timeout ?? 45_000;
  waitOtSidebarProbe(timeout);
  waitOtCenterChartSettled(timeout);
  waitLoadSettled(loadToken, `sidebar shell ${loadToken}`, timeout);
  assertCenterChartsPainted(timeout);
  assertNoPageXScroll();
  assertOrderBookHeaderVisible();
}

/** Order book section header stays painted (not squeezed out by Information). */
export function assertOrderBookHeaderVisible(): void {
  cy.get(SEL.orderbookHeader).should('be.visible');
  cy.contains(SEL.orderbookHeader, /Order book/i).should('be.visible');
}

export type OrderBookSlotBaseline = Pick<
  OtSidebarDump,
  'obTop' | 'obBottom' | 'obHeight'
>;

/** Capture OB painted edges for stable-slot asserts during Information drag. */
export function orderBookSlotBaseline(
  dump: OtSidebarDump,
): OrderBookSlotBaseline {
  return {
    obTop: dump.obTop,
    obBottom: dump.obBottom,
    obHeight: dump.obHeight,
  };
}

/**
 * Information drag must not move or resize the order-book slot (contract:
 * OB header top stays fixed when Information reclaims ob-leftover).
 */
export function assertOrderBookSlotStable(
  baseline: OrderBookSlotBaseline,
  tolerancePx = 4,
): void {
  otSidebarDump().then((d) => {
    expect(d.obTop ?? 0, 'OB top unchanged').to.be.closeTo(
      baseline.obTop ?? 0,
      tolerancePx,
    );
    expect(d.obBottom ?? 0, 'OB bottom unchanged').to.be.closeTo(
      baseline.obBottom ?? 0,
      tolerancePx,
    );
    if (baseline.obHeight != null) {
      expect(d.obHeight ?? 0, 'OB height unchanged').to.be.closeTo(
        baseline.obHeight,
        tolerancePx,
      );
    }
  });
}

/**
 * Drag Information header; assert OB slot unchanged end-state **and** OB top
 * stable on every mid-gesture sample (catches snap-back hacks).
 */
export function dragInfoHeaderExpectObStable(
  dy: number,
  obBaseline: OrderBookSlotBaseline,
  options: { watchlist?: boolean; tolerancePx?: number; steps?: number } = {},
): void {
  const tolerancePx = options.tolerancePx ?? 4;
  const steps = options.steps ?? 12;
  const expectedObTop = Math.round(obBaseline.obTop ?? 0);
  dragInfoHeaderSampled(dy, steps).then(({ obTops }) => {
    assertYSamplesStable(
      obTops,
      expectedObTop,
      tolerancePx,
      'OB top during Info drag',
    );
  });
  assertOrderBookSlotStable(obBaseline, tolerancePx);
  if (options.watchlist !== false) {
    assertWatchlistFiveAssetsVisible();
  }
}

/** Drag the order-book top handle. Positive dy moves down; negative moves up. */
export function dragOrderBookTopHandle(dy: number): void {
  cy.window().then((win) => {
    const handle = win.document.querySelectorAll(
      '.widgetbar-page--resizable .widgetbar-widgethandle',
    )[0] as HTMLElement | undefined;
    expect(handle, 'order book top handle').to.not.eq(undefined);
    const box = handle!.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y0 = box.top + box.height / 2;
    const opts = (clientY: number, buttons = 1) =>
      ({
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY,
        button: 0,
        buttons,
        view: win,
      }) as MouseEventInit;
    handle!.dispatchEvent(new win.MouseEvent('mousedown', opts(y0)));
    win.dispatchEvent(
      new win.MouseEvent('mousemove', opts(y0 + Math.sign(dy || 1) * 8)),
    );
    const steps = 12;
    for (let i = 1; i <= steps; i += 1) {
      const y = y0 + (dy * i) / steps;
      win.dispatchEvent(new win.MouseEvent('mousemove', opts(y)));
    }
    win.dispatchEvent(new win.MouseEvent('mouseup', opts(y0 + dy, 0)));
  });
}

/**
 * Drag OB top handle up to list floor in one gesture (sized from dump).
 */
export function dragOrderBookTopHandleToMax(): void {
  otSidebarDump().then((d) => {
    dragOrderBookTopHandle(-oneGestureObClimbDyPx(d));
  });
}

/** Information chrome top equals content-fit Y max (highest allowed position). */
export function assertInfoChromeAtContentFitYMax(tolerancePx = 8): void {
  otSidebarDump().then((d) => {
    const contentFit = d.infoLayout?.contentFitRem ?? 0;
    expect(contentFit, 'contentFitRem').to.be.greaterThan(2.5);
    cy.window().should((win) => {
      const page = win.document.querySelector(
        '.widgetbar-page--resizable',
      ) as HTMLElement | null;
      const detail = win.document.querySelector(
        SEL.detail,
      ) as HTMLElement | null;
      expect(page, 'widgetbar page').to.not.eq(null);
      expect(detail, 'detail widget').to.not.eq(null);
      const pageBottom = page!.getBoundingClientRect().bottom;
      const maxTop = pageBottom - contentFit * 16;
      expect(
        d.infoTop ?? detail!.getBoundingClientRect().top,
        'chrome at content-fit Y max',
      ).to.be.closeTo(maxTop, tolerancePx);
    });
  });
}

/** Default watchlist: five asset rows visible in the list clip. */
export function assertWatchlistFiveAssetsVisible(): void {
  cy.get(SEL.watchlistRow)
    .should('have.length', 5)
    .and(($rows) => {
      const visible = [...$rows].filter((row) => {
        const el = row as HTMLElement;
        const box = el.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) return false;
        const wl = el.closest(
          '[data-test-id-widget-type="watchlist"]',
        ) as HTMLElement | null;
        if (!wl) return false;
        const clip = wl.getBoundingClientRect();
        return box.bottom > clip.top + 1 && box.top < clip.bottom - 1;
      });
      expect(visible.length, 'all 5 watchlist rows visible in the list').to.eq(
        5,
      );
      const texts = visible.map((row) =>
        (row.textContent || '').replace(/\s+/g, ' '),
      );
      expect(
        texts.filter((t) => t.includes('BTCUSDT')).length,
        'BTCUSDT visible 3 times',
      ).to.eq(3);
      expect(
        texts.filter((t) => t.includes('ETHUSDT')).length,
        'ETHUSDT visible 1 time',
      ).to.eq(1);
      expect(
        texts.filter((t) => t.includes('SOLUSDT')).length,
        'SOLUSDT visible 1 time',
      ).to.eq(1);
    });
}

/**
 * After packed walls-open shortens the list slot (rows keep size): in-clip
 * count satisfies `minInclusive <= visible < maxExclusive` (e.g. 3..5 → 3 or 4).
 */
export function assertWatchlistVisibleRowCountInRange(
  minInclusive: number,
  maxExclusive: number,
): void {
  cy.get(SEL.watchlistRow)
    .should('have.length', 5)
    .and(($rows) => {
      const visible = [...$rows].filter((row) => {
        const el = row as HTMLElement;
        const box = el.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) return false;
        const wl = el.closest(
          '[data-test-id-widget-type="watchlist"]',
        ) as HTMLElement | null;
        if (!wl) return false;
        const clip = wl.getBoundingClientRect();
        return box.bottom > clip.top + 1 && box.top < clip.bottom - 1;
      });
      expect(
        visible.length,
        `watchlist in-clip rows in [${minInclusive}, ${maxExclusive})`,
      )
        .to.be.at.least(minInclusive)
        .and.to.be.below(maxExclusive);
    });
}

/** List floor: only two BTC rows stay painted in the watchlist clip. */
export function assertWatchlistTwoAssetsVisible(): void {
  cy.get(SEL.watchlistRow)
    .should('have.length', 5)
    .and(($rows) => {
      const visible = [...$rows].filter((row) => {
        const el = row as HTMLElement;
        const box = el.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) return false;
        const wl = el.closest(
          '[data-test-id-widget-type="watchlist"]',
        ) as HTMLElement | null;
        if (!wl) return false;
        const clip = wl.getBoundingClientRect();
        return box.bottom > clip.top + 1 && box.top < clip.bottom - 1;
      });
      expect(
        visible.length,
        'only 2 watchlist rows visible at list floor',
      ).to.eq(2);
      const texts = visible.map((row) =>
        (row.textContent || '').replace(/\s+/g, ' '),
      );
      expect(
        texts.every((t) => t.includes('BTCUSDT')),
        'both visible rows are BTCUSDT',
      ).to.eq(true);
      expect(
        texts.filter((t) => t.includes('ETHUSDT')).length,
        'ETHUSDT not visible at list floor',
      ).to.eq(0);
      expect(
        texts.filter((t) => t.includes('SOLUSDT')).length,
        'SOLUSDT not visible at list floor',
      ).to.eq(0);
    });
  cy.get(SEL.watchlistRow)
    .filter(':contains("BTCUSDT")')
    .should(($r) => {
      const visibleBtc = [...$r].filter((el) => {
        const box = (el as HTMLElement).getBoundingClientRect();
        const wl = (el as HTMLElement).closest(
          '[data-test-id-widget-type="watchlist"]',
        ) as HTMLElement | null;
        if (!wl || box.height < 1) return false;
        const clip = wl.getBoundingClientRect();
        return box.bottom > clip.top + 1 && box.top < clip.bottom - 1;
      });
      expect(visibleBtc.length, '2 BTCUSDT rows painted').to.eq(2);
    });
}

/** Watchlist painted height stays at or above the 6rem floor. */
export function assertWatchlistFloorHeight(tolPx = 1): void {
  cy.window().should((win) => {
    const wl = win.document.querySelector(SEL.watchlist) as HTMLElement | null;
    expect(wl, 'watchlist').to.not.eq(null);
    const rem =
      parseFloat(win.getComputedStyle(win.document.documentElement).fontSize) ||
      16;
    const minPx = WATCHLIST_MIN_HEIGHT_REM_E2E * rem;
    const h = wl!.getBoundingClientRect().height;
    expect(h, 'watchlist height ≥ 6rem').to.be.at.least(minPx - tolPx);
  });
}

/** Default start: list-leftover rem and painted height near zero. */
export function assertListLeftoverNearZero(tolRem = 1): void {
  otSidebarDump().should((d) => {
    expect(d.listLeftoverRem ?? 0, 'listLeftoverRem≈0').to.be.at.most(tolRem);
  });
  cy.get(SEL.listLeftover).should(($el) => {
    const h = ($el[0] as HTMLElement).getBoundingClientRect().height;
    expect(h, 'list-leftover painted height≈0').to.be.at.most(tolRem * 16 + 2);
  });
}

/** Intentional park: list-leftover rem above min and leftover node has height. */
export function assertListLeftoverParked(minRem = 4): void {
  otSidebarDump().should((d) => {
    expect(d.listLeftoverRem ?? 0, 'listLeftoverRem parked').to.be.at.least(
      minRem,
    );
  });
  cy.get(SEL.listLeftover).should(($el) => {
    const h = ($el[0] as HTMLElement).getBoundingClientRect().height;
    expect(h, 'list-leftover chart-bg height').to.be.at.least(minRem * 16 - 8);
  });
}

/**
 * Median height of rows currently intersecting the watchlist clip.
 */
export function readVisibleWatchlistRowHeightPx(): Cypress.Chainable<number> {
  return cy.get(SEL.watchlistRow).then(($rows) => {
    const heights = [...$rows]
      .map((row) => {
        const el = row as HTMLElement;
        const box = el.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) return 0;
        const wl = el.closest(
          '[data-test-id-widget-type="watchlist"]',
        ) as HTMLElement | null;
        if (!wl) return 0;
        const clip = wl.getBoundingClientRect();
        if (!(box.bottom > clip.top + 1 && box.top < clip.bottom - 1)) {
          return 0;
        }
        return box.height;
      })
      .filter((h) => h > 0)
      .sort((a, b) => a - b);
    expect(heights.length, 'visible row heights').to.be.at.least(1);
    const mid = heights[Math.floor(heights.length / 2)]!;
    return mid;
  });
}

/** Information stays under the order book (contract: infoTop >= obBottom). */
export function assertInfoPackedUnderOrderBook(): void {
  otSidebarDump().then((d) => {
    expect(d.obBottom, 'obBottom').to.be.a('number');
    expect(d.infoTop, 'infoTop').to.be.a('number');
    expect(d.infoTop! + 1, 'info packed under OB').to.be.at.least(
      d.obBottom ?? 0,
    );
  });
}

/**
 * Information section header must not paint over the order-book header
 * (contract §13 — sections never overlap).
 */
export function assertInfoHeaderBelowOrderBookHeader(tolerancePx = 2): void {
  cy.window().should((win) => {
    const obHeader = win.document.querySelector(
      SEL.orderbookHeader,
    ) as HTMLElement | null;
    const infoHeader = win.document.querySelector(
      SEL.detailHeader,
    ) as HTMLElement | null;
    expect(obHeader, 'order book header').to.not.eq(null);
    expect(infoHeader, 'information header').to.not.eq(null);
    const obBox = obHeader!.getBoundingClientRect();
    const infoBox = infoHeader!.getBoundingClientRect();
    expect(
      infoBox.top,
      'information header below order book header',
    ).to.be.at.least(obBox.bottom - tolerancePx);
  });
}

/** Count infoTop increases while dragging up (oscillation / paint-feedback). */
export function countInfoTopReversalsOnDragUp(
  infoTops: number[],
  tolerancePx = 2,
): number {
  let reversals = 0;
  for (let i = 1; i < infoTops.length; i += 1) {
    if (infoTops[i] > infoTops[i - 1] + tolerancePx) {
      reversals += 1;
    }
  }
  return reversals;
}

/**
 * Every mid-gesture Y sample stays within `tolerancePx` of `expectedY`.
 * Use when a contract says a section must not move during another section's drag
 * — end-state alone can miss shove-then-snap-back hacks.
 */
export function assertYSamplesStable(
  samples: number[],
  expectedY: number,
  tolerancePx: number,
  label: string,
): void {
  expect(samples.length, `${label}: sampled frames`).to.be.greaterThan(0);
  for (let i = 0; i < samples.length; i += 1) {
    expect(
      samples[i],
      `${label} mid-gesture frame ${i + 1}/${samples.length}`,
    ).to.be.closeTo(expectedY, tolerancePx);
  }
}

/** Count info-leftover drops while dragging up (signal ↔ paint ping-pong). */
export function countGapRemDropsOnDragUp(
  gapRems: number[],
  toleranceRem = 0.05,
): number {
  let drops = 0;
  for (let i = 1; i < gapRems.length; i += 1) {
    if (gapRems[i] + toleranceRem < gapRems[i - 1]) {
      drops += 1;
    }
  }
  return drops;
}

/**
 * Vertical load: Information docked to page bottom; painted height follows
 * content (no empty void under PERFORMANCE); at most the rem drag budget.
 */
export function assertInfoFitsContentDockedBottom(): void {
  cy.window().should((win) => {
    const page = win.document.querySelector(
      '.widgetbar-page--resizable',
    ) as HTMLElement | null;
    const detail = win.document.querySelector(SEL.detail) as HTMLElement | null;
    const inner = win.document.querySelector(
      '.detail__content-inner',
    ) as HTMLElement | null;
    expect(page, 'widgetbar page').to.not.eq(null);
    expect(detail, 'detail widget').to.not.eq(null);
    expect(inner, 'detail content inner').to.not.eq(null);
    const pr = page!.getBoundingClientRect();
    const dr = detail!.getBoundingClientRect();
    const ir = inner!.getBoundingClientRect();
    expect(pr.bottom - dr.bottom, 'Info docked to page bottom').to.be.lessThan(
      24,
    );
    expect(dr.bottom - ir.bottom, 'no empty void under content').to.be.lessThan(
      32,
    );
    const remRaw = win
      .getComputedStyle(page!)
      .getPropertyValue('--detail-height-rem')
      .trim();
    const remPx = parseFloat(remRaw) * 16;
    expect(remPx, 'detail rem budget').to.be.greaterThan(0);
    expect(dr.height, 'Info at most rem budget (content cap)').to.be.at.most(
      remPx + 2,
    );
  });
}

/**
 * info-6 loading: Information already at rem max (no min→content jump when
 * ticker arrives); docked to page bottom.
 */
export function assertInfoLoadingAtRemMax(): void {
  cy.get(`${SEL.detail} .detail__loading-block`).should('exist');
  cy.window().should((win) => {
    const page = win.document.querySelector(
      '.widgetbar-page--resizable',
    ) as HTMLElement | null;
    const detail = win.document.querySelector(SEL.detail) as HTMLElement | null;
    expect(page, 'widgetbar page').to.not.eq(null);
    expect(detail, 'detail widget').to.not.eq(null);
    const pr = page!.getBoundingClientRect();
    const dr = detail!.getBoundingClientRect();
    const remRaw = win
      .getComputedStyle(page!)
      .getPropertyValue('--detail-height-rem')
      .trim();
    const remPx = parseFloat(remRaw) * 16;
    expect(remPx, 'detail rem budget').to.be.greaterThan(0);
    expect(dr.height, 'loading Info at rem max').to.be.closeTo(remPx, 24);
    expect(pr.bottom - dr.bottom, 'Info docked to page bottom').to.be.lessThan(
      24,
    );
  });
}

/** Parse `__otSidebar.dump()` JSON. */
export function otSidebarDump(): Cypress.Chainable<OtSidebarDump> {
  return cy.window().then((win) => {
    const raw = (
      win as unknown as Window & { __otSidebar: { dump: () => string } }
    ).__otSidebar.dump();
    return JSON.parse(raw) as OtSidebarDump;
  });
}

/** Painted gap between OB bottom and Info top (px). */
export function paintedMidPx(d: OtSidebarDump): number {
  return (d.infoTop ?? 0) - (d.obBottom ?? 0);
}

/** Fail unless painted mid ≥ minPx. */
export function assertPaintedMidAtLeast(
  d: OtSidebarDump,
  minPx: number,
  label = 'painted mid under Information',
): void {
  expect(paintedMidPx(d), label).to.be.greaterThan(minPx);
}

/** Canonical OB height rem from dump (signal first, painted fallback). */
export function dumpOrderbookHeightRem(d: OtSidebarDump): number {
  if (d.obLayout?.orderbookHeightRem != null) {
    return d.obLayout.orderbookHeightRem;
  }
  return d.obHeight != null ? d.obHeight / 16 : 0;
}

/** Canonical ob-leftover rem from dump. */
export function dumpObLeftoverRem(d: OtSidebarDump): number {
  return d.obLayout?.obLeftoverRem ?? d.obLeftoverRem ?? 0;
}

/** Canonical info-leftover rem from dump. */
export function dumpInfoLeftoverRem(d: OtSidebarDump): number {
  return d.infoLayout?.infoLeftoverRem ?? d.infoLeftoverRem ?? 0;
}

/**
 * Info chrome Y (and optional bottom) unchanged vs expected — retries via dump.
 */
export function assertInfoYUnchanged(
  expected: { top: number; bottom?: number },
  tolPx = 1,
): void {
  otSidebarDump().should((d) => {
    expect(d.infoTop ?? 0, 'Info top Y unchanged').to.be.closeTo(
      expected.top,
      tolPx,
    );
    if (expected.bottom != null) {
      expect(d.infoBottom ?? 0, 'Info bottom Y unchanged').to.be.closeTo(
        expected.bottom,
        tolPx,
      );
    }
  });
}

/**
 * After open: expanded health + leftover must not cover Mid/bids + min painted height.
 * Replaces cloned Mid/leftover DOM blocks in recent open-full specs.
 */
export function assertFullBookOpenVisible(opts?: {
  minObHeightPx?: number;
  minHeightRem?: number;
  detailExpanded?: boolean;
}): void {
  const minObHeightPx = opts?.minObHeightPx ?? 200;
  assertOrderBookExpandedHealth();
  otSidebarDump().should((d) => {
    expect(d.orderBookExpanded, 'OB expanded').to.eq(true);
    expect(d.obHeight ?? 0, 'full OB body painted').to.be.greaterThan(
      minObHeightPx,
    );
    if (opts?.minHeightRem != null) {
      expect(
        dumpOrderbookHeightRem(d),
        'open taller than walls-only',
      ).to.be.greaterThan(opts.minHeightRem);
    }
    if (opts?.detailExpanded != null) {
      expect(d.detailExpanded, 'Info expand flag').to.eq(opts.detailExpanded);
    }
  });
  cy.get(SEL.orderbookMid).should('be.visible').and('contain.text', 'Mid');
}

/** `__otSidebar` probe: OB top + Info top. */
export function probeSidebarYs(): Cypress.Chainable<SidebarYProbe> {
  return otSidebarDump().then((d) => ({
    obTop: d.obTop ?? 0,
    infoTop: d.infoTop ?? 0,
  }));
}

/**
 * After expand/collapse: probe asserts neither OB nor Info header Y moved.
 */
export function assertSidebarYsUnchanged(
  before: SidebarYProbe,
  label: string,
  tolPx = EXPAND_COLLAPSE_Y_TOL_PX,
): void {
  otSidebarDump().then((after) => {
    expect(after.obTop ?? 0, `${label}: OB Y unchanged (probe)`).to.be.closeTo(
      before.obTop,
      tolPx,
    );
    expect(
      after.infoTop ?? 0,
      `${label}: Info Y unchanged (probe)`,
    ).to.be.closeTo(before.infoTop, tolPx);
  });
}

/**
 * Reads landscape orderbook widget row from layout storage (null if missing).
 */
export function readWidgetbarOrderbookStorage(): Cypress.Chainable<{
  heightRem: number;
  obLeftoverRem: number;
  listLeftoverRem: number;
  listCompressRem: number;
} | null> {
  return cy.window().then((win) => {
    const raw = win.localStorage.getItem(LAYOUT_KEY);
    if (!raw) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as {
        landscape?: {
          widgets?: {
            orderbook?: Array<{
              heightRem?: number;
              obLeftoverRem?: number;
              listLeftoverRem?: number;
              listCompressRem?: number;
            }>;
          };
        };
        widgets?: {
          orderbook?: Array<{
            heightRem?: number;
            obLeftoverRem?: number;
            listLeftoverRem?: number;
            listCompressRem?: number;
          }>;
        };
      };
      const row =
        parsed.landscape?.widgets?.orderbook?.[0] ??
        parsed.widgets?.orderbook?.[0];
      if (!row) {
        return null;
      }
      return {
        heightRem: Number(row.heightRem ?? 0),
        obLeftoverRem: Number(row.obLeftoverRem ?? 0),
        listLeftoverRem: Number(row.listLeftoverRem ?? 0),
        listCompressRem: Number(row.listCompressRem ?? 0),
      };
    } catch {
      return null;
    }
  });
}

/**
 * Expanded OB: probe + layout storage must not be walls-only with leftover void
 * (`heightRem≈6.5` + `obLeftoverRem≫0`).
 */
export function assertOrderBookOpenStorageHealthy(): void {
  otSidebarDump().then((d) => {
    if (!d.orderBookExpanded) {
      return;
    }
    const heightRem = dumpOrderbookHeightRem(d);
    const leftoverRem = dumpObLeftoverRem(d);
    if (leftoverRem > 0.25) {
      expect(
        heightRem,
        'probe: walls-only + leftover void forbidden',
      ).to.be.greaterThan(OB_WALLS_FLOOR_REM + 1);
    }
  });
  readWidgetbarOrderbookStorage().then((ob) => {
    if (!ob) {
      return;
    }
    if (ob.obLeftoverRem > 0.25) {
      expect(
        ob.heightRem,
        'storage: walls-only + leftover void forbidden',
      ).to.be.greaterThan(OB_WALLS_FLOOR_REM + 1);
    }
  });
}

/**
 * Runs an expand/collapse click after probing Ys.
 * Info header Y must never move (except collapse while flush to page bottom —
 * leftover cannot park past the page). OB header Y must stay when signal mid is
 * large enough to grow-down without list-compress; flush/short-mid walls-up may
 * climb OB Y but never Info.
 */
export function runExpandCollapseYStable(
  label: string,
  action: () => void,
): void {
  waitOtSidebarProbe();
  cy.get('[data-test-id-widget-type="orderbook"]', { timeout: 20_000 }).should(
    'exist',
  );
  cy.get('[data-test-id-widget-type="detail"]', { timeout: 20_000 }).should(
    'exist',
  );
  // Wait until sidebar geometry is painted — first-load probes can see obTop=0.
  otSidebarDump().should((d) => {
    expect(
      d.obTop ?? 0,
      'OB laid out before expand/collapse',
    ).to.be.greaterThan(8);
    expect(
      d.infoTop ?? 0,
      'Info laid out before expand/collapse',
    ).to.be.greaterThan(8);
  });
  cy.window().then((win) => {
    const page = win.document.querySelector(
      '.widgetbar-page--resizable',
    ) as HTMLElement | null;
    const pageBottom = page?.getBoundingClientRect().bottom ?? 0;
    otSidebarDump().then((beforeDump) => {
      const before: SidebarYProbe = {
        obTop: beforeDump.obTop ?? 0,
        infoTop: beforeDump.infoTop ?? 0,
      };
      const midRem = beforeDump.obLeftoverRem ?? 0;
      const isInfoToggle = /Info/i.test(label);
      const collapsingInfo = isInfoToggle && beforeDump.detailExpanded === true;
      const expandingInfo = isInfoToggle && beforeDump.detailExpanded === false;
      const infoBottom = beforeDump.infoBottom ?? 0;
      const infoLeftoverRem = beforeDump.infoLeftoverRem ?? 0;
      const atPageBottom = pageBottom > 0 && infoBottom >= pageBottom - 8;
      // Collapse/expand at page bottom without parked info-leftover cannot keep Y
      // (grow/shrink has no room below chrome).
      const requireInfoYStable = !(
        (collapsingInfo && atPageBottom) ||
        (expandingInfo && atPageBottom && infoLeftoverRem < 0.5)
      );
      // Grow-down keeps OB Y whenever mid can hold walls; climb only when mid
      // is short of the walls floor (intoMid < walls).
      const obHeightRem = dumpOrderbookHeightRem(beforeDump);
      const intoMidRem = obHeightRem + midRem;
      const requireObYStable =
        isInfoToggle ||
        (midRem > 0.5 && intoMidRem + 0.05 >= OB_WALLS_FLOOR_REM);
      action();
      otSidebarDump().then((after) => {
        if (requireInfoYStable) {
          expect(
            after.infoTop ?? 0,
            `${label}: Info Y unchanged (probe)`,
          ).to.be.closeTo(before.infoTop, EXPAND_COLLAPSE_Y_TOL_PX);
        }
        if (requireObYStable) {
          expect(
            after.obTop ?? 0,
            `${label}: OB Y unchanged (probe)`,
          ).to.be.closeTo(before.obTop, EXPAND_COLLAPSE_Y_TOL_PX);
        }
        if (after.orderBookExpanded) {
          assertOrderBookOpenStorageHealthy();
        }
      });
    });
  });
}

/** Wait until Information body has measurable content (price / stats / chart). */
export function waitInfoBodyReady(timeout = 20_000): void {
  cy.get(SEL.detail, { timeout }).should('exist');
  cy.get(
    `${SEL.detail} .detail__price, ${SEL.detail} .detail__stats, ${SEL.detail} .detail__chart`,
    { timeout },
  ).should('exist');
}

/**
 * Wait until async Information paint is settled (chart paths + performance
 * cards). Avoids early seasonal-chart “oscilloscope” frames.
 */
export function waitInfoPaintSettled(timeout = 25_000): void {
  waitInfoBodyReady(timeout);
  cy.get(SEL.priceValue, { timeout }).should('be.visible');
  cy.get(`${SEL.detail} .performance-panel[aria-busy='true']`).should(
    'not.exist',
  );
  cy.get(
    `${SEL.performance} .performance-panel__content, ${SEL.performance} .performance-panel__error`,
    { timeout },
  ).should('exist');
  cy.get(`${SEL.performance} ${SEL.performanceCard}`, { timeout }).should(
    'have.length.at.least',
    1,
  );
  cy.get(
    `${SEL.detail} .seasonal-chart__svg, ${SEL.detail} .trend-chart__svg, ${SEL.detail} .seasonal-chart__error, ${SEL.detail} .trend-chart__error`,
    { timeout },
  ).should('exist');
  cy.get(
    `${SEL.detail} .seasonal-chart__svg path, ${SEL.detail} .trend-chart__svg path, ${SEL.detail} .seasonal-chart__error, ${SEL.detail} .trend-chart__error`,
    { timeout },
  ).should('exist');
  cy.window({ timeout }).should((win) => {
    const svg = win.document.querySelector(
      `${SEL.detail} .seasonal-chart__svg, ${SEL.detail} .trend-chart__svg`,
    ) as SVGElement | null;
    const err = win.document.querySelector(
      `${SEL.detail} .seasonal-chart__error, ${SEL.detail} .trend-chart__error`,
    );
    if (err) return;
    expect(svg, 'detail chart svg').to.not.eq(null);
    const box = svg!.getBoundingClientRect();
    expect(box.height, 'chart painted height').to.be.greaterThan(48);
    expect(box.width, 'chart painted width').to.be.greaterThan(48);
  });
}

/**
 * Expanded Order book body health — header Ask/Bid %, Offer/Demand walls,
 * Price/Size columns, Mid, and depth rows on both sides.
 */
export function assertOrderBookExpandedHealth(): void {
  cy.get('.order-book-panel--expanded').should('exist');
  cy.get(SEL.orderbookHeader).should('be.visible');
  cy.contains(SEL.orderbookHeader, /Order book/i).should('be.visible');

  cy.get(SEL.orderbookHeadMetrics, { timeout: 20_000 }).should('be.visible');
  cy.contains(
    `${SEL.orderbookHeadMetrics} .order-book-panel__head-metrics-side--ask`,
    /^Ask$/,
  ).should('be.visible');
  cy.contains(
    `${SEL.orderbookHeadMetrics} .order-book-panel__head-metrics-side--bid`,
    /^Bid$/,
  ).should('be.visible');
  cy.get(`${SEL.orderbookHeadMetrics} .order-book-panel__head-metrics-pct`)
    .should('have.length', 2)
    .each(($pct) => {
      expect(($pct.text() || '').trim(), 'Ask/Bid %').to.match(/^\d+%$/);
    });

  assertOrderBookBothWallsVisible();

  cy.get('.order-book-panel__toolbar-btn')
    .should('be.visible')
    .and('contain.text', 'Cumulative');
  cy.get('.order-book-panel__toolbar-label')
    .should('be.visible')
    .and('contain.text', 'Group');
  cy.get('.order-book-panel__toolbar-select').should('be.visible');

  cy.contains(
    '.order-book-panel__header .order-book-panel__cell--price',
    /^Price$/,
  ).should('be.visible');
  cy.contains(
    '.order-book-panel__header .order-book-panel__cell--size',
    /^Size$/,
  ).should('be.visible');

  assertOrderBookNoVisibleScrollbars();

  cy.get(SEL.orderbookMid, { timeout: 20_000 })
    .should('be.visible')
    .and('contain.text', 'Mid')
    .invoke('text')
    .should('match', /Mid\s+\d/);

  cy.get(SEL.orderbookRowAsk, { timeout: 20_000 })
    .should('have.length.at.least', 1)
    .first()
    .should('be.visible');
  cy.get(SEL.orderbookRowBid)
    .should('have.length.at.least', 1)
    .first()
    .should('be.visible');

  assertOrderBookLeftoverNotCoveringBook();
}

/**
 * Open must not paint walls-only with a tall `widgetbar-ob-leftover` void under
 * the walls (leftover must sit below Mid/bids, never replace the book body).
 */
export function assertOrderBookLeftoverNotCoveringBook(): void {
  assertOrderBookOpenStorageHealthy();

  otSidebarDump().then((d) => {
    const heightRem = dumpOrderbookHeightRem(d);
    const leftoverRem = dumpObLeftoverRem(d);
    if (leftoverRem > 1) {
      expect(
        heightRem,
        'walls-only + leftover void forbidden (leftover must not replace book)',
      ).to.be.greaterThan(OB_WALLS_FLOOR_REM + 1);
    }
  });

  cy.window().should((win) => {
    const scroll = win.document.querySelector(
      '.order-book-panel__scroll',
    ) as HTMLElement | null;
    const mid = win.document.querySelector(
      SEL.orderbookMid,
    ) as HTMLElement | null;
    const bid = win.document.querySelector(
      SEL.orderbookRowBid,
    ) as HTMLElement | null;
    const leftover = win.document.querySelector(
      SEL.obLeftover,
    ) as HTMLElement | null;
    expect(scroll, 'OB scroll').to.not.eq(null);
    expect(mid, 'Mid').to.not.eq(null);
    expect(bid, 'bid row').to.not.eq(null);
    const clip = scroll!.getBoundingClientRect();
    const inClip = (el: HTMLElement): boolean => {
      const box = el.getBoundingClientRect();
      return (
        box.height > 1 && box.bottom > clip.top + 1 && box.top < clip.bottom - 1
      );
    };
    expect(inClip(mid!), 'Mid in OB clip (not under leftover)').to.eq(true);
    expect(inClip(bid!), 'bid row in OB clip (not under leftover)').to.eq(true);
    if (leftover) {
      const gap = leftover.getBoundingClientRect();
      if (gap.height > 8) {
        expect(
          gap.top + 1,
          'widgetbar-ob-leftover below bid rows, never above book body',
        ).to.be.at.least(bid!.getBoundingClientRect().bottom - 2);
      }
    }
  });
}

/** Check the painted slot, not just row visibility inside its own scroll clip. */
export function assertOrderBookPaintNotClipped(): void {
  cy.document().should((doc) => {
    const required = (selector: string): HTMLElement => {
      const el = doc.querySelector<HTMLElement>(selector);
      expect(el, selector).to.not.eq(null);
      return el!;
    };
    const book = required(SEL.orderbook);
    const scroll = required('.order-book-panel__scroll');
    const leftover = required(SEL.obLeftover);
    const info = required(SEL.detailHeader);
    const bookBox = book.getBoundingClientRect();
    const scrollBox = scroll.getBoundingClientRect();
    const gapBox = leftover.getBoundingClientRect();
    const style = getComputedStyle(leftover);

    expect(style.backgroundColor, 'leftover is transparent').to.eq(
      'rgba(0, 0, 0, 0)',
    );
    expect(style.pointerEvents, 'leftover cannot intercept the book').to.eq(
      'none',
    );
    expect(scrollBox.height, 'OB scroll has painted height').to.be.greaterThan(
      1,
    );
    expect(
      gapBox.top,
      'leftover starts below the whole OB slot',
    ).to.be.at.least(bookBox.bottom - 1);
    expect(
      info.getBoundingClientRect().top,
      'Information does not cover the OB slot',
    ).to.be.at.least(bookBox.bottom - 1);
    if (gapBox.height > 8) {
      for (const selector of [SEL.orderbookMid, SEL.orderbookRowBid]) {
        const row = required(selector).getBoundingClientRect();
        expect(
          row.top,
          `${selector}: surplus below OB must not replace its body`,
        ).to.be.at.least(scrollBox.top - 1);
        expect(
          row.bottom,
          `${selector}: fully painted above leftover`,
        ).to.be.at.most(scrollBox.bottom + 1);
      }
    }

    for (
      let parent = scroll.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      if (
        ['hidden', 'clip', 'auto', 'scroll'].includes(
          getComputedStyle(parent).overflowY,
        )
      ) {
        const box = parent.getBoundingClientRect();
        expect(
          scrollBox.top,
          `${parent.className}: OB scroll top inside clip`,
        ).to.be.at.least(box.top - 1);
        expect(
          scrollBox.bottom,
          `${parent.className}: OB scroll bottom inside clip`,
        ).to.be.at.most(box.bottom + 1);
      }
    }

    // Resizing intentionally disables pointer events on the whole book.
    if (getComputedStyle(book).pointerEvents !== 'none') {
      const x = scrollBox.left + scrollBox.width / 2;
      for (const y of [scrollBox.top + 2, scrollBox.bottom - 2]) {
        const painted = doc.elementFromPoint(x, y);
        expect(
          painted != null && scroll.contains(painted),
          `OB scroll unobscured at y=${y}`,
        ).to.eq(true);
      }
    }
  });
}

/** Waits until expanded OB paints Mid + at least one depth row. */
export function waitOrderBookReady(timeout = 20_000): void {
  cy.get('.order-book-panel--expanded', { timeout }).should('exist');
  cy.get(SEL.orderbookMid, { timeout }).should('be.visible');
  cy.get(SEL.orderbookRow, { timeout }).should('be.visible');
}

/**
 * Short-slot open: expanded with walls painted; Mid may still be folded under
 * the body clip (use before scroll / Info-bottom grow).
 * Both Offer+Demand in-clip is locked by {@link assertOrderBookWallsOnlyFolded}
 * (e.g. ob-2042) — this wait only settles that the walls block is up.
 */
export function waitOrderBookExpandedWalls(timeout = 20_000): void {
  cy.get('.order-book-panel--expanded', { timeout }).should('exist');
  cy.get(SEL.orderbookWalls, { timeout }).should('be.visible');
  cy.get(`${SEL.orderbookWalls} .order-book-panel__wall-value`, {
    timeout,
  }).should('be.visible');
}

/**
 * Expanded Information body health — symbol, price, offer/demand/spread,
 * stats, chart tabs. Does not assert PERFORMANCE fold visibility (callers
 * use {@link assertInfoPerformanceBelowFoldHidden} /
 * {@link assertInfoPerformanceAllVisible} /
 * {@link assertInfoPerformanceBelowFoldVisible}).
 */
export function assertInfoExpandedHealth(): void {
  assertOrderBookHeaderVisible();
  cy.get(SEL.detail).should('have.class', 'widgetbar-widget-detail--expanded');
  cy.get(SEL.detailHeader).should('be.visible');
  cy.get(`${SEL.detail} .detail__symbol`, { timeout: 20_000 })
    .should('be.visible')
    .and('not.be.empty');
  cy.get(
    `${SEL.detail} .detail__exchange, ${SEL.detail} .detail__exchange--link`,
  )
    .should('be.visible')
    .and('contain.text', 'Binance');
  cy.get(SEL.priceValue, { timeout: 20_000 })
    .should('be.visible')
    .invoke('text')
    .should('match', /\d/);
  cy.get(`${SEL.detail} .detail__quote`)
    .should('be.visible')
    .and('contain.text', 'USDT');
  cy.get(`${SEL.detail} .detail__change-value`).should('be.visible');
  cy.get(`${SEL.detail} .detail__change-pct`).should('be.visible');

  cy.get(SEL.bidAsk).should('be.visible');
  cy.contains(
    `${SEL.bidAsk} .detail__price-bid-ask-label-word`,
    /^Offer$/,
  ).should('be.visible');
  cy.contains(
    `${SEL.bidAsk} .detail__price-bid-ask-label-word`,
    /^Demand$/,
  ).should('be.visible');
  cy.contains(SEL.bidAsk, /Spread/i).should('be.visible');
  cy.get(`${SEL.bidAsk} .detail__price-bid-ask-value`).should(
    'have.length.at.least',
    2,
  );

  cy.get(SEL.stats).should('be.visible');
  cy.contains(`${SEL.stats} legend`, /Stats/i).should('be.visible');
  for (const label of INFO_STATS_LABELS) {
    cy.contains(`${SEL.stats} .detail__stat-label`, label).should('be.visible');
  }
  cy.get(`${SEL.stats} .detail__stat-value`).should('have.length.at.least', 6);

  cy.get(SEL.chart).should('be.visible');
  cy.get(`${SEL.detail} ${SEL.chartTab}`).should('have.length.at.least', 5);
  cy.get(
    `${SEL.detail} .seasonal-chart__svg, ${SEL.detail} .trend-chart__svg, ${SEL.detail} .seasonal-chart__error, ${SEL.detail} .trend-chart__error`,
    { timeout: 20_000 },
  ).should('be.visible');

  // PERFORMANCE block is in the tree with all period cards (fold rules separate).
  cy.get(SEL.performance, { timeout: 20_000 }).should('exist');
  cy.get(`${SEL.performance} ${SEL.performancePanel}`, {
    timeout: 20_000,
  }).should('exist');
  cy.contains(
    `${SEL.performance} .performance-panel__title`,
    /Performance/i,
  ).should('exist');
  cy.get(`${SEL.performance} ${SEL.performanceCard}`, {
    timeout: 20_000,
  }).should('have.length', INFO_PERFORMANCE_PERIODS.length);
  for (const period of INFO_PERFORMANCE_PERIODS) {
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    ).should('exist');
  }
  cy.get(`${SEL.performance} ${SEL.performancePct}`).should(
    'have.length',
    INFO_PERFORMANCE_PERIODS.length,
  );

  cy.window().should((win) => {
    const stats = win.document.querySelector(SEL.stats);
    const chart = win.document.querySelector(SEL.chart);
    expect(stats, 'stats').to.not.eq(null);
    expect(chart, 'chart').to.not.eq(null);
    const gap =
      chart!.getBoundingClientRect().top -
      stats!.getBoundingClientRect().bottom;
    expect(
      gap,
      'no internal white split between stats and chart',
    ).to.be.lessThan(48);
  });
}

/** Periods above the fold on horizontal Information (no body scroll). */
export const INFO_PERFORMANCE_ABOVE_FOLD = ['1D', '1W', '1M'] as const;

/** Periods below the fold on horizontal Information (no body scroll). */
export const INFO_PERFORMANCE_BELOW_FOLD = ['3M', '6M', '1Y'] as const;

/**
 * info-1 / info-3 before scroll: PERFORMANCE visible; 1D/1W/1M visible;
 * 3M/6M/1Y % exist with no visible area after overflow clipping.
 */
export function assertInfoPerformanceBelowFoldHidden(): void {
  cy.get(SEL.performance).should('be.visible');
  cy.contains(
    `${SEL.performance} .performance-panel__title`,
    /Performance/i,
  ).should('be.visible');
  for (const period of INFO_PERFORMANCE_ABOVE_FOLD) {
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    ).should('be.visible');
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    )
      .closest('.performance-panel__card')
      .find(SEL.performancePct)
      .should('be.visible');
  }
  for (const period of INFO_PERFORMANCE_BELOW_FOLD) {
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    )
      .closest('.performance-panel__card')
      .find(SEL.performancePct)
      .should('exist')
      .and(($pct) => {
        expect(
          paintedVisibleArea($pct[0] as HTMLElement),
          `${period} % visible area after clipping`,
        ).to.be.at.most(1);
      });
  }
}

/** info-2: every PERFORMANCE period label and % is visible (no scroll). */
export function assertInfoPerformanceAllVisible(): void {
  cy.get(SEL.performance).should('be.visible');
  for (const period of INFO_PERFORMANCE_PERIODS) {
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    ).should('be.visible');
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    )
      .closest('.performance-panel__card')
      .find(SEL.performancePct)
      .should('be.visible');
  }
}

/** info-3 after scroll: 3M / 6M / 1Y (and %) are visible. */
export function assertInfoPerformanceBelowFoldVisible(): void {
  cy.get(SEL.performance).should('be.visible');
  for (const period of INFO_PERFORMANCE_BELOW_FOLD) {
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    ).should('be.visible');
    cy.contains(
      `${SEL.performance} ${SEL.performanceLabel}`,
      new RegExp(`^${period}$`),
    )
      .closest('.performance-panel__card')
      .find(SEL.performancePct)
      .should('be.visible');
  }
}

/** Reset Information body scroll to top (independent drag / load starts). */
export function resetInfoBodyScroll(): void {
  cy.get(`${SEL.detail} .detail__scroll`).then(($el) => {
    const el = $el[0] as HTMLElement;
    el.scrollTop = 0;
  });
}

/** Scroll the Information body to the bottom. */
export function scrollInfoBodyToBottom(): void {
  cy.get(`${SEL.detail} .detail__scroll`).scrollTo('bottom', {
    ensureScrollable: false,
  });
}

/** Order book body scroll slot (hidden scrollbar; wheel / programmatic scroll). */
export const ORDER_BOOK_SCROLL_SEL = '.order-book-panel__scroll';

/** Asserts the expanded OB body content is taller than the painted slot. */
export function assertOrderBookBodyOverflows(): void {
  cy.get(ORDER_BOOK_SCROLL_SEL, { timeout: 20_000 }).should(($el) => {
    const node = $el[0] as HTMLElement;
    expect(
      node.scrollHeight,
      'OB body overflows painted slot',
    ).to.be.greaterThan(node.clientHeight + 8);
  });
}

/**
 * Scrolls the OB body via the real scroll container (not rem/layout hacks).
 * Asserts scrollTop holds after settle so stream/layout cannot pin it to 0.
 */
export function scrollOrderBookBodyAndAssertHolds(
  to: 'bottom' | number = 'bottom',
  minTopPx = 48,
): void {
  if (to === 'bottom') {
    cy.get(ORDER_BOOK_SCROLL_SEL).scrollTo('bottom', {
      ensureScrollable: true,
    });
  } else {
    cy.get(ORDER_BOOK_SCROLL_SEL).scrollTo(0, to, { ensureScrollable: true });
  }
  cy.get(ORDER_BOOK_SCROLL_SEL).should(($el) => {
    expect(
      ($el[0] as HTMLElement).scrollTop,
      'OB scrollTop after scroll',
    ).to.be.at.least(minTopPx);
  });
  // Retry window: book ticks / ResizeObserver must not jump scroll back to 0.
  cy.get(ORDER_BOOK_SCROLL_SEL, { timeout: 4_000 }).should(($el) => {
    expect(
      ($el[0] as HTMLElement).scrollTop,
      'OB scrollTop holds after settle',
    ).to.be.at.least(minTopPx);
  });
}

/** Resets OB body scroll to the top of the slot. */
export function resetOrderBookBodyScroll(): void {
  cy.get(ORDER_BOOK_SCROLL_SEL).then(($el) => {
    ($el[0] as HTMLElement).scrollTop = 0;
  });
}

/** Drag Information section header by `dy` CSS pixels (positive = down). */
export function dragInfoHeader(dy: number): void {
  // Probe: sample OB Y every step — Info drag must not shove the order book.
  dragInfoHeaderSampled(dy, 12).then(({ obTops }) => {
    const expected = obTops[0] ?? 0;
    assertYSamplesStable(
      obTops,
      expected,
      EXPAND_COLLAPSE_Y_TOL_PX,
      'OB top during Info drag (probe)',
    );
  });
}

/** Drag Order book section header by `dy` CSS pixels (positive = down). */
export function dragObHeader(dy: number): void {
  // Probe: Info Y must stay put for the whole gesture (same contract as expand).
  otSidebarDump().then((before) => {
    dragObHeaderExpectInfoYStable(dy, before.infoTop ?? 0, {
      tolerancePx: EXPAND_COLLAPSE_Y_TOL_PX,
      steps: 12,
    });
    otSidebarDump().then((after) => {
      expect(
        after.infoTop ?? 0,
        'dragObHeader end: Info Y unchanged (probe)',
      ).to.be.closeTo(before.infoTop ?? 0, EXPAND_COLLAPSE_Y_TOL_PX);
    });
  });
}

/**
 * Single mousedown → interpolated mousemove → mouseup on the OB header.
 * Use when the contract requires unfold + climb (or full travel) in one gesture.
 */
export function dragObHeaderOneGesture(dy: number, steps = 24): void {
  cy.window().then((win) => {
    dispatchObHeaderDrag(win, dy, steps);
  });
}

/**
 * OB-header one gesture; sample infoTop + obTop after every move.
 * Prefer over end-state-only when asserting another section's Y must not move.
 */
export function dragObHeaderSampled(
  dy: number,
  steps = 24,
): Cypress.Chainable<{ infoTops: number[]; obTops: number[] }> {
  return cy.window().then((win) => {
    const infoTops: number[] = [];
    const obTops: number[] = [];
    dispatchObHeaderDrag(win, dy, steps, (d) => {
      infoTops.push(Math.round(d.infoTop ?? 0));
      obTops.push(Math.round(d.obTop ?? 0));
    });
    return { infoTops, obTops };
  });
}

/**
 * OB-header drag that must keep Information Y put mid-gesture and at end.
 */
export function dragObHeaderExpectInfoYStable(
  dy: number,
  infoTopPx: number,
  options: { tolerancePx?: number; steps?: number } = {},
): Cypress.Chainable<{ infoTops: number[]; obTops: number[] }> {
  const tolerancePx = options.tolerancePx ?? 1;
  const steps = options.steps ?? 24;
  const expected = Math.round(infoTopPx);
  return dragObHeaderSampled(dy, steps).then((samples) => {
    assertYSamplesStable(
      samples.infoTops,
      expected,
      tolerancePx,
      'Info top during OB drag',
    );
    return samples;
  });
}

/**
 * One OB-header gesture with multiple dy legs (e.g. fold down then reverse up).
 * Samples Info Y after every move — catches mid-gesture push on reverse.
 */
export function dragObHeaderPolylineExpectInfoYStable(
  legs: { dy: number; steps?: number }[],
  infoTopPx: number,
  options: { tolerancePx?: number } = {},
): Cypress.Chainable<{ infoTops: number[]; obTops: number[] }> {
  const tolerancePx = options.tolerancePx ?? 1;
  const expected = Math.round(infoTopPx);
  return cy.window().then((win) => {
    const infoTops: number[] = [];
    const obTops: number[] = [];
    dispatchObHeaderDragPolyline(win, legs, (d) => {
      infoTops.push(Math.round(d.infoTop ?? 0));
      obTops.push(Math.round(d.obTop ?? 0));
    });
    assertYSamplesStable(
      infoTops,
      expected,
      tolerancePx,
      'Info top during OB polyline drag',
    );
    return { infoTops, obTops };
  });
}

/**
 * Walls-only (or short) expanded OB: one upward gesture must reach list floor.
 * Fails when unfold consumes slack but blocks list-compress in the same gesture.
 * When `dy` is omitted, sizes the stroke from slack + list-compress room (fixed
 * e2e geometry) so unfold and climb fit in one drag.
 */
export function assertObDragUpOneGestureReachesListFloor(
  dy?: number,
  listFloorTolPx = 56,
): void {
  otSidebarDump().then((before) => {
    const obTopBefore = before.obTop ?? 0;
    const gestureDy = dy ?? -oneGestureObClimbDyPx(before);
    dragObHeaderOneGesture(gestureDy);
    assertOrderBookLayoutSettled();
    otSidebarDump().then((after) => {
      const listBottom = after.listBottom ?? 0;
      const obTop = after.obTop ?? 0;
      expect(
        obTop - listBottom,
        'one gesture docks OB under list',
      ).to.be.lessThan(listFloorTolPx);
      expect(obTop, 'OB header rose in one gesture').to.be.lessThan(
        obTopBefore - 48,
      );
      expect(
        after.listCompressRem ?? 0,
        'list compress spent at floor',
      ).to.be.greaterThan(1);
      expect(
        after.listLeftoverRem ?? 0,
        'list-leftover spent at floor',
      ).to.be.lessThan(1);
    });
  });
}

/**
 * Upward OB-header `dy` (px) to cover unfold-from-slack plus list compress to
 * the watchlist floor in one gesture.
 */
function oneGestureObClimbDyPx(dump: OtSidebarDump): number {
  const slackRem = Math.max(0, dump.listLeftoverRem ?? 0);
  const compressRem = Math.max(0, dump.listCompressRem ?? 0);
  const contentRaw = dump.cssVars?.listContent ?? '';
  const contentRem = Number.parseFloat(contentRaw);
  const roomCompressRem = Number.isFinite(contentRem)
    ? Math.max(0, contentRem - WATCHLIST_MIN_HEIGHT_REM_E2E - compressRem)
    : 12;
  const gapPx = Math.max(0, (dump.obTop ?? 0) - (dump.listBottom ?? 0));
  const fromSignalsPx = (slackRem + roomCompressRem + 2) * 16;
  return Math.ceil(Math.max(gapPx + roomCompressRem * 16, fromSignalsPx));
}

/** Downward OB-header `dy` (px) to fold expanded body to walls-only in one gesture. */
function oneGestureObFoldToWallsDyPx(dump: OtSidebarDump): number {
  const wallsMinPx = 6.5 * 16;
  const overPx = Math.max(0, (dump.obHeight ?? 0) - wallsMinPx);
  const midPx = Math.max(0, (dump.obLeftoverRem ?? 0) * 16);
  // Eat painted mid first, then fold height to walls (one gesture).
  return Math.ceil(Math.max(midPx + overPx + 48, 40 * 16));
}

/** Downward OB-header `dy` (px) to close painted gap to Information in one gesture. */
function oneGestureObTouchInfoDyPx(dump: OtSidebarDump): number {
  const gap = Math.max(0, (dump.infoTop ?? 0) - (dump.obBottom ?? 0));
  return Math.ceil(gap + 32);
}

/**
 * Drag collapsed/expanded OB header down until painted bottom meets Information
 * top — one gesture sized from the current gap. When already flush, still applies
 * one downward stroke (matches prior multi-stroke first move; releases fold /
 * list-compress when parked on Info).
 */
export function dragObHeaderToTouchInfo(touchTolPx = 4): void {
  otSidebarDump().then((d) => {
    const gap = (d.infoTop ?? 0) - (d.obBottom ?? 0);
    if (gap > touchTolPx) {
      dragObHeaderOneGesture(oneGestureObTouchInfoDyPx(d));
      return;
    }
    dragObHeaderOneGesture(12 * 16);
  });
}

/**
 * Drag OB header up to the list floor in one gesture (sized from leftover +
 * list-compress room on fixed e2e geometry).
 */
export function dragObHeaderToListFloor(): void {
  otSidebarDump().then((d) => {
    dragObHeaderOneGesture(-oneGestureObClimbDyPx(d));
  });
}

/** Painted OB bottom sits flush against Information top (no ob-leftover). */
export function assertOrderBookTouchingInfo(tolerancePx = 4): void {
  otSidebarDump().then((d) => {
    const obBottom = d.obBottom ?? 0;
    const infoTop = d.infoTop ?? 0;
    expect(infoTop, 'Info below OB').to.be.at.least(obBottom - 1);
    expect(infoTop - obBottom, 'OB touching Info').to.be.at.most(tolerancePx);
  });
}

/**
 * Drag expanded OB header down while flush with Information until the slot is
 * at the walls-only fold floor — one gesture (no multi-stroke nudge loop).
 */
export function dragObHeaderToWallsOnlyFold(): void {
  otSidebarDump().then((d) => {
    dragObHeaderOneGesture(oneGestureObFoldToWallsDyPx(d));
  });
}

/**
 * Both Offer (Ask) and Demand (Bid) walls are fully painted in the OB scroll
 * clip with price × size values — Demand must not be cut by the Info handle.
 * Probe heightRem / painted height must meet the walls-only floor (6.5rem);
 * a half-clipped Demand label must not pass.
 */
export function assertOrderBookBothWallsVisible(): void {
  cy.get('.order-book-panel--expanded').should('exist');
  cy.get(SEL.orderbookWalls, { timeout: 20_000 }).should('be.visible');

  otSidebarDump().should((d) => {
    const heightRem =
      d.obLayout?.orderbookHeightRem ??
      (d.obHeight != null ? d.obHeight / 16 : 0);
    expect(
      heightRem,
      'probe orderbookHeightRem >= walls floor (6.5rem)',
    ).to.be.at.least(OB_WALLS_FLOOR_REM - 0.05);
    expect(
      d.obHeight ?? 0,
      'probe painted obHeight >= walls floor px',
    ).to.be.at.least(OB_WALLS_FLOOR_REM * 16 - 2);
  });

  cy.get('.order-book-panel__scroll', { timeout: 20_000 }).should(($scroll) => {
    const clip = ($scroll[0] as HTMLElement).getBoundingClientRect();
    const fullyInClip = (el: Element | null): boolean => {
      if (!el) return false;
      const box = (el as HTMLElement).getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return false;
      return box.top >= clip.top - 1 && box.bottom <= clip.bottom + 1;
    };
    const offer = [
      ...$scroll[0].querySelectorAll('.order-book-panel__info-label-word'),
    ].find((el) => (el.textContent || '').trim() === 'Offer');
    const demand = [
      ...$scroll[0].querySelectorAll('.order-book-panel__info-label-word'),
    ].find((el) => (el.textContent || '').trim() === 'Demand');
    const walls = $scroll[0].querySelector(SEL.orderbookWalls);
    expect(
      fullyInClip(offer ?? null),
      'Offer wall label fully in OB clip',
    ).to.eq(true);
    expect(
      fullyInClip(demand ?? null),
      'Demand wall label fully in OB clip',
    ).to.eq(true);
    expect(fullyInClip(walls), 'walls block fully in OB clip').to.eq(true);
  });

  cy.contains(`${SEL.orderbookWalls} .order-book-panel__wall-label`, /\(Ask\)/)
    .should('be.visible')
    .and('contain.text', 'wall');
  cy.contains(`${SEL.orderbookWalls} .order-book-panel__wall-label`, /\(Bid\)/)
    .should('be.visible')
    .and('contain.text', 'wall');
  cy.get(`${SEL.orderbookWalls} .order-book-panel__wall-sep`)
    .should('have.length', 2)
    .and('be.visible')
    .each(($sep) => {
      expect(($sep.text() || '').trim(), 'wall × separator').to.eq('x');
    });
  cy.get(`${SEL.orderbookWalls} .order-book-panel__wall-value`)
    .should('have.length', 2)
    .and('be.visible')
    .each(($val) => {
      expect(
        ($val.text() || '').replace(/\s+/g, ' '),
        'wall price × size',
      ).to.match(/\d/);
    });
}

/**
 * Short expanded OB: only Offer/Demand walls paint in the slot; Cumulative,
 * Group, Price/Size, and depth exist in the DOM but sit under the slot bottom.
 * Also asserts no visible scrollbar gutters on the panel tree (Info-like).
 * Walls floor is locked by {@link assertOrderBookBothWallsVisible} (probe rem).
 */
export function assertOrderBookWallsOnlyFolded(): void {
  cy.get('.order-book-panel--expanded').should('exist');
  assertOrderBookNoVisibleScrollbars();
  assertOrderBookBothWallsVisible();

  otSidebarDump().should((d) => {
    expect(
      d.obLeftoverRem ?? 0,
      'walls-only: no parked mid leftover rem',
    ).to.be.lessThan(0.25);
  });

  cy.get('.order-book-panel__scroll', { timeout: 20_000 }).should(($scroll) => {
    const clip = ($scroll[0] as HTMLElement).getBoundingClientRect();
    const inClip = (el: Element | null): boolean => {
      if (!el) return false;
      const box = (el as HTMLElement).getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return false;
      return box.bottom > clip.top + 1 && box.top < clip.bottom - 1;
    };

    const toolbar = $scroll[0].querySelector('.order-book-panel__toolbar');
    const price = [
      ...$scroll[0].querySelectorAll(
        '.order-book-panel__header .order-book-panel__cell--price',
      ),
    ].find((el) => /Price/i.test(el.textContent || ''));
    const size = [
      ...$scroll[0].querySelectorAll(
        '.order-book-panel__header .order-book-panel__cell--size',
      ),
    ].find((el) => /Size/i.test(el.textContent || ''));
    const mid = $scroll[0].querySelector(SEL.orderbookMid);

    expect(inClip(toolbar), 'toolbar folded under slot').to.eq(false);
    expect(inClip(price ?? null), 'Price folded under slot').to.eq(false);
    expect(inClip(size ?? null), 'Size folded under slot').to.eq(false);
    expect(inClip(mid), 'Mid folded under slot').to.eq(false);
  });

  cy.get('.order-book-panel__toolbar-btn')
    .should('exist')
    .and('contain.text', 'Cumulative');
  cy.get('.order-book-panel__toolbar-label')
    .should('exist')
    .and('contain.text', 'Group');
  cy.get('.order-book-panel__toolbar-select').should('exist');
  cy.contains(
    '.order-book-panel__header .order-book-panel__cell--price',
    /^Price$/,
  ).should('exist');
  cy.contains(
    '.order-book-panel__header .order-book-panel__cell--size',
    /^Size$/,
  ).should('exist');
  cy.get(SEL.orderbookMid).should('exist');
  cy.get(SEL.orderbookRowAsk).should('have.length.at.least', 1);
  cy.get(SEL.orderbookRowBid).should('have.length.at.least', 1);
}

/**
 * Order book panel / body / scroll / content have no visible scrollbar gutters
 * (overflow may clip; wheel may use a hidden scrollbar like Information).
 */
export function assertOrderBookNoVisibleScrollbars(): void {
  cy.get('.order-book-panel').should(($panel) => {
    const root = $panel[0] as HTMLElement;
    const check = (el: HTMLElement | null, label: string): void => {
      if (!el) return;
      expect(
        el.offsetWidth - el.clientWidth,
        `${label} no vertical scrollbar gutter`,
      ).to.eq(0);
      expect(
        el.offsetHeight - el.clientHeight,
        `${label} no horizontal scrollbar gutter`,
      ).to.eq(0);
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') {
        expect(
          getComputedStyle(el).scrollbarWidth,
          `${label} scrollbar-width none`,
        ).to.eq('none');
      }
    };
    check(root, 'order-book-panel');
    check(
      root.querySelector('.order-book-panel__body') as HTMLElement | null,
      'body',
    );
    check(
      root.querySelector('.order-book-panel__scroll') as HTMLElement | null,
      'scroll',
    );
    check(
      root.querySelector(
        '.order-book-panel__content-inner',
      ) as HTMLElement | null,
      'content-inner',
    );
  });
}

/**
 * Drag Information header in `steps` move events; sample infoTop, info-leftover,
 * and obTop each frame. Used to catch oscillation and cross-section Y hacks.
 */
export function dragInfoHeaderSampled(
  dy: number,
  steps = 32,
): Cypress.Chainable<{
  infoTops: number[];
  gapRems: number[];
  obTops: number[];
}> {
  return cy.window().then((win) => {
    const infoTops: number[] = [];
    const gapRems: number[] = [];
    const obTops: number[] = [];
    const dumpSidebar = () => {
      const raw = (
        win as Window & { __otSidebar: { dump: () => string } }
      ).__otSidebar.dump();
      return JSON.parse(raw) as OtSidebarDump;
    };
    const header = win.document.querySelector(
      SEL.detailHeader,
    ) as HTMLElement | null;
    expect(header, 'detail header').to.not.eq(null);
    const box = header!.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y0 = box.top + box.height / 2;
    const opts = (clientY: number, buttons = 1) =>
      ({
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY,
        button: 0,
        buttons,
        view: win,
      }) as MouseEventInit;

    header!.dispatchEvent(new win.MouseEvent('mousedown', opts(y0)));
    win.dispatchEvent(
      new win.MouseEvent('mousemove', opts(y0 + Math.sign(dy || 1) * 8)),
    );
    for (let i = 1; i <= steps; i += 1) {
      const y = y0 + (dy * i) / steps;
      win.dispatchEvent(new win.MouseEvent('mousemove', opts(y)));
      const d = dumpSidebar();
      infoTops.push(Math.round(d.infoTop ?? 0));
      obTops.push(Math.round(d.obTop ?? 0));
      gapRems.push(
        Math.round(
          (d.infoLayout?.infoLeftoverRem ?? d.infoLeftoverRem ?? 0) * 100,
        ) / 100,
      );
    }
    win.dispatchEvent(new win.MouseEvent('mouseup', opts(y0 + dy, 0)));
    return { infoTops, gapRems, obTops };
  });
}

/**
 * After drag-to-min: header near page bottom, height ≈ min, compact price
 * visible, bid/ask and stats not painted in the slot.
 */
/**
 * Visible area of `el` after intersecting the viewport and every overflow
 * clipping ancestor (both axes). 0 when not painted.
 */
export function paintedVisibleArea(el: HTMLElement): number {
  const win = el.ownerDocument.defaultView!;
  const painted = (node: HTMLElement): boolean => {
    const style = win.getComputedStyle(node);
    return (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      Number(style.opacity) !== 0
    );
  };
  if (!painted(el)) {
    return 0;
  }
  const r = el.getBoundingClientRect();
  let left = Math.max(r.left, 0);
  let top = Math.max(r.top, 0);
  let right = Math.min(r.right, win.innerWidth);
  let bottom = Math.min(r.bottom, win.innerHeight);
  const clips = ['hidden', 'clip', 'auto', 'scroll'];
  for (
    let node = el.parentElement;
    node && right > left && bottom > top;
    node = node.parentElement
  ) {
    if (!painted(node)) {
      return 0;
    }
    const style = win.getComputedStyle(node);
    const c = node.getBoundingClientRect();
    if (clips.includes(style.overflowX)) {
      left = Math.max(left, c.left);
      right = Math.min(right, c.right);
    }
    if (clips.includes(style.overflowY)) {
      top = Math.max(top, c.top);
      bottom = Math.min(bottom, c.bottom);
    }
  }
  return Math.max(0, right - left) * Math.max(0, bottom - top);
}

/** Element has no visible area after ancestor overflow clipping. */
export function assertNotPaintedVisible(selector: string): void {
  cy.get(selector).should(($el) => {
    const area = paintedVisibleArea($el[0] as HTMLElement);
    expect(area, `${selector} visible area after clipping`).to.be.at.most(1);
  });
}

export function assertInfoDraggedToBottomMin(): void {
  const minPx = 7.25 * 16;
  assertOrderBookHeaderVisible();
  otSidebarDump().then((d) => {
    expect(d.detailExpanded, 'stays expanded').to.eq(true);
    expect(d.infoHeight ?? 0, 'height at fixed min').to.be.closeTo(minPx, 20);
  });

  cy.get(SEL.priceValue).should('be.visible');
  assertNotPaintedVisible(SEL.stats);
  assertNotPaintedVisible(SEL.chart);
  assertNotPaintedVisible(SEL.performance);

  cy.window().should((win) => {
    const page = win.document.querySelector(
      '.widgetbar-page--resizable',
    ) as HTMLElement | null;
    const header = win.document.querySelector(
      SEL.detailHeader,
    ) as HTMLElement | null;
    const detail = win.document.querySelector(SEL.detail) as HTMLElement | null;
    expect(page, 'widgetbar page').to.not.eq(null);
    expect(header, 'detail header').to.not.eq(null);
    expect(detail, 'detail widget').to.not.eq(null);
    const pr = page!.getBoundingClientRect();
    const hr = header!.getBoundingClientRect();
    const dr = detail!.getBoundingClientRect();
    // Header close to page bottom (esp. vertical) — not floating mid-page.
    expect(pr.bottom - hr.bottom, 'header near page bottom').to.be.lessThan(
      minPx + 48,
    );
    expect(
      pr.bottom - dr.bottom,
      'detail docked to page bottom',
    ).to.be.lessThan(24);

    const price = win.document.querySelector(
      SEL.priceValue,
    ) as HTMLElement | null;
    expect(price, 'price in compact chrome').to.not.eq(null);
    const priceBox = price!.getBoundingClientRect();
    expect(priceBox.bottom, 'price inside min slot').to.be.at.most(
      dr.bottom + 2,
    );

    const bidAsk = win.document.querySelector(SEL.bidAsk) as HTMLElement | null;
    if (bidAsk) {
      expect(
        bidAsk.getBoundingClientRect().top,
        'bid/ask not split above slot',
      ).to.be.at.least(dr.bottom - 2);
    }
  });
}

/** Clicks the Information header to toggle expand/collapse (not a drag). */
export function clickInfoHeader(): void {
  runExpandCollapseYStable('clickInfoHeader', () => {
    cy.get(SEL.detailHeader).should('be.visible').click();
  });
}

/** Clicks the Order book section header to toggle expand/collapse (not a drag). */
export function clickObHeader(): void {
  runExpandCollapseYStable('clickObHeader', () => {
    cy.get(SEL.orderbookHeader).should('be.visible').click();
  });
}

/** Clicks the order-book header toggle (expand/collapse, not a drag). */
export function clickOrderBookToggle(): void {
  runExpandCollapseYStable('clickOrderBookToggle', () => {
    cy.get('.order-book-panel__toggle')
      .should('be.visible')
      .click({ force: true });
  });
}

/** Expand order book via UI when collapsed (default first load). */
export function ensureOrderBookExpanded(): void {
  cy.get('.order-book-panel__toggle').then(($toggle) => {
    if ($toggle.attr('aria-expanded') === 'false') {
      runExpandCollapseYStable('ensureOrderBookExpanded', () => {
        cy.wrap($toggle).click({ force: true });
      });
    }
  });
  cy.get('.order-book-panel--expanded').should('exist');
  assertOrderBookOpenStorageHealthy();
}

/** Collapse order book via UI when expanded. */
export function ensureOrderBookCollapsed(): void {
  cy.get('.order-book-panel__toggle').then(($toggle) => {
    if ($toggle.attr('aria-expanded') === 'true') {
      runExpandCollapseYStable('ensureOrderBookCollapsed', () => {
        cy.wrap($toggle).click({ force: true });
      });
    }
  });
  cy.get('.order-book-panel--expanded').should('not.exist');
}

/** Collapse Information via UI when expanded (default first load). */
export function ensureInfoCollapsed(): void {
  cy.get(SEL.detail).then(($detail) => {
    if ($detail.hasClass('widgetbar-widget-detail--expanded')) {
      runExpandCollapseYStable('ensureInfoCollapsed', () => {
        cy.get(SEL.detailHeader).click();
      });
    }
  });
  cy.get(SEL.detail).should('have.class', 'widgetbar-widget-detail--collapsed');
}

/** Expand Information via UI when collapsed. */
export function ensureInfoExpanded(): void {
  cy.get(SEL.detail).then(($detail) => {
    if ($detail.hasClass('widgetbar-widget-detail--collapsed')) {
      runExpandCollapseYStable('ensureInfoExpanded', () => {
        cy.get(SEL.detailHeader).click();
      });
    }
  });
  cy.get(SEL.detail).should('have.class', 'widgetbar-widget-detail--expanded');
}

/**
 * Collapse keeps the Information header Y; slot shrinks to chrome only.
 */
export function assertInfoCollapsedInPlace(beforeTop: number): void {
  const collapsedPx = 2.5 * 16;
  otSidebarDump().then((d) => {
    expect(d.detailExpanded, 'collapsed').to.eq(false);
    expect(d.infoHeight ?? 0, 'chrome-only height').to.be.closeTo(
      collapsedPx,
      12,
    );
    expect(d.infoTop ?? 0, 'header stays put').to.be.closeTo(beforeTop, 4);
  });
  cy.get(SEL.detail).should('have.class', 'widgetbar-widget-detail--collapsed');
  cy.get(SEL.detailHeader).should('be.visible');
  cy.get(SEL.stats).should('not.exist');
}

/**
 * Collapsed Information chrome is at the maximum page-bottom position.
 */
export function assertInfoCollapsedAtPageBottom(): void {
  const collapsedPx = 2.5 * 16;
  otSidebarDump().then((d) => {
    expect(d.detailExpanded, 'still collapsed').to.eq(false);
    expect(d.infoHeight ?? 0, 'chrome-only height').to.be.closeTo(
      collapsedPx,
      12,
    );
  });
  cy.window().should((win) => {
    const page = win.document.querySelector(
      '.widgetbar-page--resizable',
    ) as HTMLElement | null;
    const detail = win.document.querySelector(SEL.detail) as HTMLElement | null;
    expect(page, 'widgetbar page').to.not.eq(null);
    expect(detail, 'detail widget').to.not.eq(null);
    const pr = page!.getBoundingClientRect();
    const dr = detail!.getBoundingClientRect();
    expect(pr.bottom - dr.bottom, 'collapsed at page bottom').to.be.lessThan(8);
  });
}

/**
 * After expand: Information is expanded and the section top matches the
 * pre-expand (e.g. post-drag) top — not a teleport to an older dock.
 */
export function assertInfoExpandedAtTop(expectedTop: number): void {
  otSidebarDump().then((d) => {
    expect(d.detailExpanded, 'expanded').to.eq(true);
    expect(d.infoTop ?? 0, 'header stays at dragged place').to.be.closeTo(
      expectedTop,
      4,
    );
  });
  cy.get(SEL.detail).should('have.class', 'widgetbar-widget-detail--expanded');
  cy.get(SEL.detailHeader).should('be.visible');
}

/**
 * OB section header Y stays put and remains visible (slot height may change
 * when Information reclaims space into a walls-only fold).
 */
export function assertOrderBookHeaderYStable(
  obTopPx: number,
  tolerancePx = 4,
): void {
  assertOrderBookHeaderVisible();
  otSidebarDump().then((d) => {
    expect(d.obTop ?? 0, 'OB header Y unchanged').to.be.closeTo(
      obTopPx,
      tolerancePx,
    );
  });
}

/**
 * After drag release: OB top + height stay unchanged for `minStableMs`
 * (retries until idle — catches normalize/restore creeping the book alone).
 */
export function assertOrderBookLayoutSettled(minStableMs = 900): void {
  let lastKey: string | null = null;
  let stableSince = 0;
  cy.window({ log: false }).should((win) => {
    const raw = (
      win as unknown as Window & { __otSidebar: { dump: () => string } }
    ).__otSidebar.dump();
    const d = JSON.parse(raw) as OtSidebarDump;
    const key = `${Math.round(d.obTop ?? 0)}|${Math.round(d.obHeight ?? 0)}`;
    const now = Date.now();
    if (key !== lastKey) {
      lastKey = key;
      stableSince = now;
    }
    expect(
      now - stableSince,
      `OB layout idle (obTop|obHeight=${key})`,
    ).to.be.gte(minStableMs);
  });
}

/**
 * Collapsed Info at bottom + open OB: drag Info up must climb chrome, keep OB
 * header Y mid-gesture and at end, keep walls visible, keep full list, and not
 * leave a chart-bg void.
 */
export function assertCollapsedInfoClimbOverOpenOb(opts: {
  infoTopBeforePx: number;
  obTopPx: number;
}): void {
  dragInfoHeaderSampled(-(16 * 16), 16).then(({ infoTops, obTops }) => {
    assertYSamplesStable(
      obTops,
      Math.round(opts.obTopPx),
      4,
      'OB top during collapsed Info climb',
    );
    expect(
      infoTops[infoTops.length - 1] ?? 0,
      'collapsed Info climbs mid-gesture',
    ).to.be.lessThan(opts.infoTopBeforePx - 48);
  });
  assertOrderBookLayoutSettled();
  otSidebarDump().then((d) => {
    expect(d.infoTop ?? 0, 'collapsed Info climbs over open OB').to.be.lessThan(
      opts.infoTopBeforePx - 48,
    );
    expect(d.obTop ?? 0, 'OB header Y stable after Info climb').to.be.closeTo(
      opts.obTopPx,
      4,
    );
    expect(d.obLeftoverRem ?? 0, 'no chart-bg void over OB').to.be.lessThan(1);
    expect(d.obHeight ?? 0, 'OB body still painted').to.be.greaterThan(80);
  });
  cy.get(SEL.orderbookWalls).should('be.visible');
  cy.contains(
    `${SEL.orderbookWalls} .order-book-panel__wall-label`,
    /\(Ask\)/,
  ).should('be.visible');
  cy.contains(
    `${SEL.orderbookWalls} .order-book-panel__wall-label`,
    /\(Bid\)/,
  ).should('be.visible');
  assertOrderBookHeaderVisible();
  assertWatchlistFiveAssetsVisible();
}

/**
 * Drag Information header up until expanded OB paints walls-only — one gesture
 * (no multi-stroke nudge loop). When `expectObTopPx` is set, samples OB Y every
 * frame so shove-then-snap-back cannot pass.
 */
export function dragInfoHeaderUntilObWallsOnly(options?: {
  expectObTopPx?: number;
  tolerancePx?: number;
  steps?: number;
}): void {
  const dy = -(100 * 16);
  const expectObTopPx = options?.expectObTopPx;
  if (expectObTopPx != null) {
    dragInfoHeaderSampled(dy, options?.steps ?? 24).then(({ obTops }) => {
      assertYSamplesStable(
        obTops,
        Math.round(expectObTopPx),
        options?.tolerancePx ?? 4,
        'OB top during Info walls fold',
      );
    });
    return;
  }
  dragInfoHeader(dy);
}

/** Dispatches one OB-header drag gesture on `win` (shared by drag helpers). */
function dispatchObHeaderDrag(
  win: Window,
  dy: number,
  steps: number,
  onStep?: (dump: OtSidebarDump) => void,
): void {
  dispatchObHeaderDragPolyline(win, [{ dy, steps }], onStep);
}

/**
 * One mousedown → multi-leg mousemove → mouseup on the OB header.
 * Each leg's `dy` is relative to gesture start (absolute clientY = y0 + cumulative).
 */
function dispatchObHeaderDragPolyline(
  win: Window,
  legs: { dy: number; steps?: number }[],
  onStep?: (dump: OtSidebarDump) => void,
): void {
  const header = win.document.querySelector(
    SEL.orderbookHeader,
  ) as HTMLElement | null;
  expect(header, 'order book header').to.not.eq(null);
  expect(legs.length, 'OB drag polyline legs').to.be.greaterThan(0);
  const box = header!.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y0 = box.top + box.height / 2;
  const opts = (clientY: number, buttons = 1) =>
    ({
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY,
      button: 0,
      buttons,
      view: win,
    }) as MouseEventInit;
  const dumpSidebar = () => {
    const raw = (
      win as Window & { __otSidebar: { dump: () => string } }
    ).__otSidebar.dump();
    return JSON.parse(raw) as OtSidebarDump;
  };

  const firstDy = legs[0]?.dy ?? 0;
  header!.dispatchEvent(new win.MouseEvent('mousedown', opts(y0)));
  win.dispatchEvent(
    new win.MouseEvent('mousemove', opts(y0 + Math.sign(firstDy || 1) * 8)),
  );

  let cursor = y0;
  let endY = y0;
  for (const leg of legs) {
    const steps = Math.max(1, leg.steps ?? 24);
    const from = cursor;
    const to = y0 + leg.dy;
    for (let i = 1; i <= steps; i += 1) {
      const y = from + ((to - from) * i) / steps;
      win.dispatchEvent(new win.MouseEvent('mousemove', opts(y)));
      if (onStep) {
        onStep(dumpSidebar());
      }
    }
    cursor = to;
    endY = to;
  }
  win.dispatchEvent(new win.MouseEvent('mouseup', opts(endY, 0)));
}

/** Paths that must not be delayed by {@link interceptSlowDetailTicker}. */
const SLOW_TICKER_RESERVED = new Set([
  'exchanges',
  'search',
  'browse',
  'popular',
  'ohlc',
  'performance',
  'orderbook',
  'trades',
]);

/**
 * Delays the detail ticker GET so loading chrome stays up through waitAppUiReady.
 * Alias: `@slowDetailTicker`.
 */
export function interceptSlowDetailTicker(delayMs = 12_000): void {
  Cypress.config('responseTimeout', 120_000);
  cy.intercept(
    { method: 'GET', url: /\/api\/markets\/[^/?]+(\?.*)?$/ },
    (req) => {
      const path = req.url.replace(/\?.*$/, '');
      const symbol = decodeURIComponent(path.split('/').pop() ?? '');
      if (SLOW_TICKER_RESERVED.has(symbol)) {
        req.continue();
        return;
      }
      req.reply({
        delay: delayMs,
        statusCode: 200,
        body: fakeTicker(symbol),
      });
    },
  ).as('slowDetailTicker');
}

/** Information body shows the loading block in DOM, not symbol/performance. */
export function assertInfoLoadingBlock(): void {
  cy.get(`${SEL.detail} .detail__loading-block`, { timeout: 5_000 }).should(
    'exist',
  );
  cy.get(`${SEL.detail} .detail__symbol`).should('not.exist');
  cy.get(SEL.performance).should('not.exist');
}
