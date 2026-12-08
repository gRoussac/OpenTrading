// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { RestAlertsService } from '../rest/rest-alerts.service';
import { UserContextService } from '../session/user-context.service';
import type {
  AlertDefinition,
  AlertFiringPayload,
  AlertFiringRecord,
  AlertGroup,
  AlertPreferences,
  AlertStoreData,
} from './alert-types';
import { normalizeAlertDefinition } from './alert-normalize';

/** AlertsService — public API. */
@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly rest: RestAlertsService,
    private readonly userContext: UserContextService,
  ) {}

  private get userId(): string {
    return this.userContext.userId;
  }

  /** Returns store. */
  async getStore(): Promise<AlertStoreData> {
    try {
      return await this.rest.getStore(this.userId);
    } catch (error) {
      this.logger.error(`Failed to fetch alerts: ${error}`);
      throw error;
    }
  }

  /** Updates preferences. */
  async updatePreferences(
    patch: Partial<AlertPreferences>,
  ): Promise<AlertPreferences> {
    return this.rest.updatePreferences(this.userId, patch);
  }

  /** Creates group. */
  async createGroup(
    name: string,
    colorIndex: number,
    id?: string,
  ): Promise<AlertGroup> {
    try {
      return await this.rest.createGroup(this.userId, name, colorIndex, id);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to create group';
      if (
        message.includes('Maximum') ||
        message.includes('Color index') ||
        message.includes('unique') ||
        message.includes('duplicate')
      ) {
        throw new ConflictException(message);
      }
      throw error;
    }
  }

  /** Rename group. */
  async renameGroup(groupId: string, name: string): Promise<AlertGroup> {
    return this.rest.renameGroup(this.userId, groupId, name);
  }

  /** Deletes group. */
  async deleteGroup(groupId: string): Promise<void> {
    await this.rest.deleteGroup(this.userId, groupId);
  }

  /** Sets group enabled. */
  async setGroupEnabled(groupId: string, enabled: boolean): Promise<void> {
    await this.rest.setGroupEnabled(this.userId, groupId, enabled);
  }

  /** Creates alert. */
  async createAlert(alert: AlertDefinition): Promise<AlertDefinition> {
    const normalized = normalizeAlertDefinition(alert);
    if (!normalized) {
      throw new BadRequestException('Invalid alert definition');
    }
    return this.rest.createAlert(this.userId, normalized);
  }

  /** Upserts alert. */
  async upsertAlert(alert: AlertDefinition): Promise<AlertDefinition> {
    const normalized = normalizeAlertDefinition(alert);
    if (!normalized) {
      throw new BadRequestException('Invalid alert definition');
    }
    return this.rest.upsertAlert(this.userId, normalized);
  }

  /** Patches alert. */
  async patchAlert(
    alertId: string,
    patch: Partial<Pick<AlertDefinition, 'enabled' | 'groupId'>>,
  ): Promise<AlertDefinition> {
    return this.rest.patchAlert(this.userId, alertId, patch);
  }

  /** Deletes alert. */
  async deleteAlert(alertId: string): Promise<void> {
    await this.rest.deleteAlert(this.userId, alertId);
  }

  /** Record firing. */
  async recordFiring(
    alertId: string,
    symbol: string,
    summary: string,
    payload?: AlertFiringPayload,
  ): Promise<AlertFiringRecord> {
    return this.rest.recordFiring(
      this.userId,
      alertId,
      symbol,
      summary,
      payload,
    );
  }

  /** Clears history. */
  async clearHistory(): Promise<void> {
    await this.rest.clearHistory(this.userId);
  }

  /** Deletes firing. */
  async deleteFiring(firingId: string): Promise<void> {
    await this.rest.deleteFiring(this.userId, firingId);
  }
}
