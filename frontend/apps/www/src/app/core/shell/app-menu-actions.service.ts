// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, inject } from '@angular/core';
import { buildAppRouteUrl, isTauriShell } from '../constants/api.constants';
import type { ElectronMenuActionId } from '../types/electron-desktop.types';
import { isAiChatElectronRoute } from './electron-route.util';
import { AboutOpenTradingService } from './about-opentrading.service';
import { SupportDevelopmentService } from './support-development.service';
import { CenterSectionsLayoutService } from './center-sections-layout.service';
import { ElectronAiChatMenuActionsService } from '../ai/electron-ai-chat-menu-actions.service';
import { ElectronMainMenuActionsService } from './electron-main-menu-actions.service';
import { LegalAcceptanceService } from './legal-acceptance.service';
import { FeedbackModalService } from './feedback-modal.service';
import { LlmSettingsModalService } from '../ai/llm-settings-modal.service';
import { AlertSoundsModalService } from '../alerts/alert-sounds-modal.service';
import { AppSettingsModalService } from './app-settings-modal.service';
import { PrecomputeConfigModalService } from './precompute-config-modal.service';
import { ScreenshotCrossWindowService } from './screenshot-cross-window.service';

export type AppMenuActionId =
  ElectronMenuActionId | 'openAiChat' | 'appSettings' | 'alertSounds';

/** Builds `window.open` features so the AI chat popup fills the available screen. */
function aiChatPopupFeatures(): string {
  const width = Math.max(1, window.screen?.availWidth ?? 1280);
  const height = Math.max(1, window.screen?.availHeight ?? 800);
  return `left=0,top=0,width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`;
}

/** Best-effort maximize for browsers that honor scripted move/resize. */
function maximizeAiChatPopup(popup: Window | null): void {
  if (!popup || popup.closed) {
    return;
  }
  const width = Math.max(1, window.screen?.availWidth ?? popup.outerWidth);
  const height = Math.max(1, window.screen?.availHeight ?? popup.outerHeight);
  try {
    popup.moveTo(0, 0);
    popup.resizeTo(width, height);
  } catch {
    // Some browsers block move/resize; features string still requested full screen.
  }
}

/** Routes app-menu action requests via signals. */
@Injectable({
  providedIn: 'root',
})
export class AppMenuActionsService {
  private readonly legal = inject(LegalAcceptanceService);
  private readonly about = inject(AboutOpenTradingService);
  private readonly supportDevelopment = inject(SupportDevelopmentService);
  private readonly feedbackModal = inject(FeedbackModalService);
  private readonly centerSectionsLayout = inject(CenterSectionsLayoutService);
  private readonly mainMenuActions = inject(ElectronMainMenuActionsService);
  private readonly aiChatMenuActions = inject(ElectronAiChatMenuActionsService);
  private readonly llmSettingsModal = inject(LlmSettingsModalService);
  private readonly alertSoundsModal = inject(AlertSoundsModalService);
  private readonly appSettingsModal = inject(AppSettingsModalService);
  private readonly precomputeConfigModal = inject(PrecomputeConfigModalService);
  private readonly screenshotCrossWindow = inject(ScreenshotCrossWindowService);

  /** Whether is main window context. */
  isMainWindowContext(): boolean {
    return !isAiChatElectronRoute();
  }

  /** Dispatches a native or in-app menu action in the current renderer window. */
  dispatch(action: AppMenuActionId): void {
    if (action === 'openAiChat') {
      if (this.isMainWindowContext()) {
        this.openAiChat();
      }
      return;
    }

    if (action === 'legal') {
      this.legal.openReadOnly();
      return;
    }
    if (action === 'feedback') {
      this.feedbackModal.open();
      return;
    }
    if (action === 'about') {
      this.about.open();
      return;
    }
    if (action === 'supportDevelopment') {
      this.supportDevelopment.open();
      return;
    }
    if (action === 'llmSettings') {
      this.llmSettingsModal.open();
      return;
    }
    if (action === 'appSettings') {
      this.appSettingsModal.open();
      return;
    }
    if (action === 'alertSounds') {
      this.alertSoundsModal.open();
      return;
    }
    if (action === 'precomputeConfig') {
      this.precomputeConfigModal.open();
      return;
    }
    if (action === 'addSection') {
      if (this.isMainWindowContext()) {
        this.centerSectionsLayout.addSection();
      }
      return;
    }
    if (action === 'addSymbol') {
      if (this.isMainWindowContext()) {
        this.mainMenuActions.requestAddSymbol();
      }
      return;
    }
    if (action === 'screenshot') {
      if (isAiChatElectronRoute()) {
        this.aiChatMenuActions.requestScreenshot();
      } else {
        this.mainMenuActions.requestScreenshot();
      }
    }
  }

  private openAiChat(): void {
    if (isTauriShell()) {
      const invoke = (
        globalThis as {
          __TAURI__?: { core?: { invoke?: (cmd: string) => Promise<unknown> } };
        }
      ).__TAURI__?.core?.invoke;
      if (typeof invoke === 'function') {
        void invoke('open_ai_chat_window_cmd');
      }
      return;
    }
    const url = buildAppRouteUrl('ai-chat');
    const popup = window.open(url, 'ai-chat-window', aiChatPopupFeatures());
    maximizeAiChatPopup(popup);
    this.screenshotCrossWindow.setPopupRef(popup);
  }
}
