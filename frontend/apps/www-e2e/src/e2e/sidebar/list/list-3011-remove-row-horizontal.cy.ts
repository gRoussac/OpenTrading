// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

/**
 * list-3011 — remove a row; restore via market picker popular pill.
 */

import {
  SEL,
  VIEWPORT_HORIZONTAL,
  assertWatchlistFiveAssetsVisible,
  visitSidebar,
  waitAppUiReady,
  waitInfoPaintSettled,
} from '../../../support/sidebar';

const SHOT_ID = '3011-list-1-remove-row-horizontal';

describe('sidebar / list / list-3011 remove row horizontal', () => {
  afterEach(() => {
    cy.screenshotUi('List', SHOT_ID);
  });

  it('list-3011-remove-row-horizontal: SOLUSDT drops then restored', () => {
    visitSidebar({
      clearLayout: true,
      viewport: VIEWPORT_HORIZONTAL,
    });
    waitAppUiReady();
    waitInfoPaintSettled();
    assertWatchlistFiveAssetsVisible();

    cy.contains(SEL.watchlistRow, 'SOLUSDT')
      .find('button[aria-label="Remove SOLUSDT from watchlist"]')
      .click({ force: true });
    cy.get(SEL.watchlistRow).should('have.length', 4);
    cy.get(SEL.watchlistRow).filter(':contains("SOLUSDT")').should('not.exist');

    cy.get('[data-name="add-symbol-button"]').should('be.visible').click();
    cy.get('.modal.modal--visible').should('exist');
    cy.get('button[aria-label="Add SOL to watchlist"]', { timeout: 20_000 })
      .should('exist')
      .click({ force: true });
    cy.get('.modal.modal--visible .btn-close').click({ force: true });
    cy.get('.modal.modal--visible').should('not.exist');

    cy.get(SEL.watchlistRow).should('have.length', 5);
    cy.get(SEL.watchlistRow)
      .filter(':contains("SOLUSDT")')
      .should('have.length.at.least', 1);

    cy.screenshotUi('List', SHOT_ID);
  });
});
