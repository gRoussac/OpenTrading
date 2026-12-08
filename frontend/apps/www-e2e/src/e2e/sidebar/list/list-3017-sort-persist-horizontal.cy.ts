// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

/**
 * list-3017 — Symbol column sort flips order and persists across reload.
 */

import {
  SEL,
  VIEWPORT_HORIZONTAL,
  assertWatchlistFiveAssetsVisible,
  visitSidebar,
  waitAppUiReady,
  waitInfoPaintSettled,
} from '../../../support/sidebar';

const SHOT_ID = '3017-list-1-sort-persist-horizontal';
const SORT_KEY = 'open-trading.widgetbar.watchlist-sort';

describe('sidebar / list / list-3017 sort persist horizontal', () => {
  afterEach(() => {
    cy.screenshotUi('List', SHOT_ID);
  });

  it('list-3017-sort-persist-horizontal: symbol desc persists', () => {
    visitSidebar({
      clearLayout: true,
      viewport: VIEWPORT_HORIZONTAL,
    });
    waitAppUiReady();
    waitInfoPaintSettled();
    assertWatchlistFiveAssetsVisible();

    // Default is symbol asc; one click → desc.
    cy.contains(
      '.watchlist__header-col--symbol .watchlist__header-label',
      'Symbol',
    )
      .should('be.visible')
      .click();

    cy.window().should((win) => {
      const raw = win.localStorage.getItem(SORT_KEY);
      expect(raw, 'sort key').to.be.a('string');
      const parsed = JSON.parse(raw as string) as {
        column: string;
        direction: string;
      };
      expect(parsed.column).to.eq('symbol');
      expect(parsed.direction).to.eq('desc');
    });

    cy.get(SEL.watchlistRow)
      .first()
      .should(($row) => {
        expect($row.text()).to.include('SOLUSDT');
      });

    cy.reload();
    cy.closeDisclaimer();
    waitAppUiReady();

    cy.window().should((win) => {
      const raw = win.localStorage.getItem(SORT_KEY);
      const parsed = JSON.parse(raw as string) as {
        column: string;
        direction: string;
      };
      expect(parsed.column).to.eq('symbol');
      expect(parsed.direction).to.eq('desc');
    });
    cy.get(SEL.watchlistRow)
      .first()
      .should(($row) => {
        expect($row.text()).to.include('SOLUSDT');
      });

    // Restore default asc for later specs sharing DB/session state.
    cy.contains(
      '.watchlist__header-col--symbol .watchlist__header-label',
      'Symbol',
    ).click();
    cy.window().should((win) => {
      const parsed = JSON.parse(
        win.localStorage.getItem(SORT_KEY) as string,
      ) as { direction: string };
      expect(parsed.direction).to.eq('asc');
    });

    cy.screenshotUi('List', SHOT_ID);
  });
});
