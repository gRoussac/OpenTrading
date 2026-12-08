// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { randomUUID } from 'crypto';
import { firstValueFrom } from 'rxjs';
import { RestConfigService } from '../config/rest-config.service';
import type {
  AlertDefinition,
  AlertFiringPayload,
  AlertFiringRecord,
  AlertGroup,
  AlertGroupRow,
  AlertFiringRow,
  AlertPreferences,
  AlertPreferencesRow,
  AlertRow,
  AlertStoreData,
} from '../alerts/alert-types';
import {
  alertDefinitionToRow,
  preferencesToRow,
  rowToAlertDefinition,
  rowToAlertFiring,
  rowToAlertGroup,
  rowToAlertPreferences,
} from '../alerts/alert-db-mapper';
import { normalizeAlertDefinition } from '../alerts/alert-normalize';
import { JSON_HEADERS, RETURN_HEADERS } from './rest-headers';
import { COLOR_INDEX_MAX, COLOR_INDEX_MIN } from '../config/constants';

const MAX_GROUPS_PER_USER = 5;
const ALERT_HISTORY_MAX = 10;

function newId(): string {
  return randomUUID();
}

/** RestAlertsService — public API. */
@Injectable()
export class RestAlertsService {
  private readonly logger = new Logger(RestAlertsService.name);
  private readonly restBaseUrl = this.restConfigService.getBaseUrl();

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly http: HttpService,
    private readonly restConfigService: RestConfigService,
  ) {}

  /** Returns store. */
  async getStore(userId: string): Promise<AlertStoreData> {
    const [preferences, groups, alerts, history] = await Promise.all([
      this.fetchPreferences(userId),
      this.fetchGroups(userId),
      this.fetchAlerts(userId),
      this.fetchHistory(userId),
    ]);
    return {
      version: 1,
      preferences,
      groups,
      alerts,
      history,
    };
  }

  /** Updates preferences. */
  async updatePreferences(
    userId: string,
    patch: Partial<AlertPreferences>,
  ): Promise<AlertPreferences> {
    const current = await this.fetchPreferences(userId);
    const next: AlertPreferences = { ...current, ...patch };
    const row = preferencesToRow(userId, next);
    const params = new URLSearchParams({ user_id: `eq.${userId}` }).toString();
    const url = `${this.restBaseUrl}/alert_preferences?${params}`;
    const existing = await firstValueFrom(
      this.http.get<AlertPreferencesRow[]>(url, {
        headers: JSON_HEADERS,
        proxy: false,
      }),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));

    if (existing.length === 0) {
      await firstValueFrom(
        this.http.post(`${this.restBaseUrl}/alert_preferences`, row, {
          headers: RETURN_HEADERS,
          proxy: false,
        }),
      );
    } else {
      await firstValueFrom(
        this.http.patch(url, row, { headers: RETURN_HEADERS, proxy: false }),
      );
    }
    return next;
  }

  /** Creates group. */
  async createGroup(
    userId: string,
    name: string,
    colorIndex: number,
    id?: string,
  ): Promise<AlertGroup> {
    if (colorIndex < COLOR_INDEX_MIN || colorIndex > COLOR_INDEX_MAX) {
      throw new Error(
        `color_index must be between ${COLOR_INDEX_MIN} and ${COLOR_INDEX_MAX}`,
      );
    }
    const groups = await this.fetchGroupRows(userId);
    if (groups.length >= MAX_GROUPS_PER_USER) {
      throw new Error(`Maximum ${MAX_GROUPS_PER_USER} groups per user`);
    }
    if (groups.some((g) => g.color_index === colorIndex)) {
      throw new Error('Color index already in use');
    }
    const response = await firstValueFrom(
      this.http.post<AlertGroupRow[]>(
        `${this.restBaseUrl}/alert_groups`,
        {
          id: id ?? newId(),
          user_id: userId,
          name: name.trim() || 'Group',
          color_index: colorIndex,
        },
        { headers: RETURN_HEADERS, proxy: false },
      ),
    );
    const rows = Array.isArray(response.data) ? response.data : [];
    if (rows.length === 0) throw new Error('PostgREST returned no group');
    return rowToAlertGroup(rows[0]);
  }

  /** Rename group. */
  async renameGroup(
    userId: string,
    groupId: string,
    name: string,
  ): Promise<AlertGroup> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name is required');
    const params = new URLSearchParams({
      id: `eq.${groupId}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/alert_groups?${params}`;
    const response = await firstValueFrom(
      this.http.patch<AlertGroupRow[]>(
        url,
        { name: trimmed },
        { headers: RETURN_HEADERS, proxy: false },
      ),
    );
    const rows = Array.isArray(response.data) ? response.data : [];
    if (rows.length === 0) throw new Error('Group not found');
    return rowToAlertGroup(rows[0]);
  }

  /** Deletes group. */
  async deleteGroup(userId: string, groupId: string): Promise<void> {
    const alertParams = new URLSearchParams({
      user_id: `eq.${userId}`,
      group_id: `eq.${groupId}`,
    }).toString();
    await firstValueFrom(
      this.http.patch(
        `${this.restBaseUrl}/alerts?${alertParams}`,
        { group_id: null, updated_at: new Date().toISOString() },
        { headers: JSON_HEADERS, proxy: false },
      ),
    );
    const params = new URLSearchParams({
      id: `eq.${groupId}`,
      user_id: `eq.${userId}`,
    }).toString();
    await firstValueFrom(
      this.http.delete(`${this.restBaseUrl}/alert_groups?${params}`, {
        headers: JSON_HEADERS,
        proxy: false,
      }),
    );
  }

  /** Sets group enabled. */
  async setGroupEnabled(
    userId: string,
    groupId: string,
    enabled: boolean,
  ): Promise<void> {
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      group_id: `eq.${groupId}`,
    }).toString();
    await firstValueFrom(
      this.http.patch(
        `${this.restBaseUrl}/alerts?${params}`,
        { enabled, updated_at: new Date().toISOString() },
        { headers: JSON_HEADERS, proxy: false },
      ),
    );
  }

  /** Creates alert. */
  async createAlert(
    userId: string,
    alert: AlertDefinition,
  ): Promise<AlertDefinition> {
    const normalized = normalizeAlertDefinition(alert);
    if (!normalized) {
      throw new Error('Invalid alert definition');
    }
    const row = alertDefinitionToRow(normalized, userId);
    const response = await firstValueFrom(
      this.http.post<AlertRow[]>(`${this.restBaseUrl}/alerts`, row, {
        headers: RETURN_HEADERS,
        proxy: false,
      }),
    );
    const rows = Array.isArray(response.data) ? response.data : [];
    if (rows.length === 0) throw new Error('PostgREST returned no alert');
    const mapped = rowToAlertDefinition(rows[0]);
    if (!mapped) throw new Error('Stored alert failed normalization');
    return mapped;
  }

  /** Upserts alert. */
  async upsertAlert(
    userId: string,
    alert: AlertDefinition,
  ): Promise<AlertDefinition> {
    const normalized = normalizeAlertDefinition(alert);
    if (!normalized) {
      throw new Error('Invalid alert definition');
    }
    const row = alertDefinitionToRow(normalized, userId);
    const params = new URLSearchParams({
      id: `eq.${alert.id}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/alerts?${params}`;
    const existing = await firstValueFrom(
      this.http.get<AlertRow[]>(url, {
        headers: JSON_HEADERS,
        proxy: false,
      }),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));

    let responseRows: AlertRow[];
    if (existing.length === 0) {
      const response = await firstValueFrom(
        this.http.post<AlertRow[]>(`${this.restBaseUrl}/alerts`, row, {
          headers: RETURN_HEADERS,
          proxy: false,
        }),
      );
      responseRows = Array.isArray(response.data) ? response.data : [];
    } else {
      const response = await firstValueFrom(
        this.http.patch<AlertRow[]>(url, row, {
          headers: RETURN_HEADERS,
          proxy: false,
        }),
      );
      responseRows = Array.isArray(response.data) ? response.data : [];
    }
    if (responseRows.length === 0) {
      throw new Error('PostgREST returned no alert');
    }
    const mapped = rowToAlertDefinition(responseRows[0]);
    if (!mapped) throw new Error('Stored alert failed normalization');
    return mapped;
  }

  /** Patches alert. */
  async patchAlert(
    userId: string,
    alertId: string,
    patch: Partial<Pick<AlertDefinition, 'enabled' | 'groupId'>>,
  ): Promise<AlertDefinition> {
    const body: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.enabled !== undefined) body['enabled'] = patch.enabled;
    if (patch.groupId !== undefined) {
      body['group_id'] = patch.groupId ?? null;
    }
    const params = new URLSearchParams({
      id: `eq.${alertId}`,
      user_id: `eq.${userId}`,
    }).toString();
    const url = `${this.restBaseUrl}/alerts?${params}`;
    const response = await firstValueFrom(
      this.http.patch<AlertRow[]>(url, body, {
        headers: RETURN_HEADERS,
        proxy: false,
      }),
    );
    const rows = Array.isArray(response.data) ? response.data : [];
    if (rows.length === 0) throw new Error('Alert not found');
    const mapped = rowToAlertDefinition(rows[0]);
    if (!mapped) throw new Error('Stored alert failed normalization');
    return mapped;
  }

  /** Deletes alert. */
  async deleteAlert(userId: string, alertId: string): Promise<void> {
    const params = new URLSearchParams({
      id: `eq.${alertId}`,
      user_id: `eq.${userId}`,
    }).toString();
    await firstValueFrom(
      this.http.delete(`${this.restBaseUrl}/alerts?${params}`, {
        headers: JSON_HEADERS,
        proxy: false,
      }),
    );
  }

  /** Record firing. */
  async recordFiring(
    userId: string,
    alertId: string,
    symbol: string,
    summary: string,
    payload?: AlertFiringPayload,
  ): Promise<AlertFiringRecord> {
    const firedAt = new Date().toISOString();
    const record: AlertFiringRecord = {
      id: newId(),
      alertId,
      firedAt,
      symbol,
      summary,
      payload,
    };
    await firstValueFrom(
      this.http.post(
        `${this.restBaseUrl}/alert_firings`,
        {
          id: record.id,
          user_id: userId,
          alert_id: alertId,
          fired_at: firedAt,
          symbol,
          summary,
          payload: payload ?? null,
        },
        { headers: JSON_HEADERS, proxy: false },
      ),
    );
    const alertParams = new URLSearchParams({
      id: `eq.${alertId}`,
      user_id: `eq.${userId}`,
    }).toString();
    await firstValueFrom(
      this.http.patch(
        `${this.restBaseUrl}/alerts?${alertParams}`,
        { last_fired_at: firedAt, updated_at: firedAt },
        { headers: JSON_HEADERS, proxy: false },
      ),
    );
    await this.trimHistory(userId);
    return record;
  }

  /** Clears history. */
  async clearHistory(userId: string): Promise<void> {
    const params = new URLSearchParams({ user_id: `eq.${userId}` }).toString();
    await firstValueFrom(
      this.http.delete(`${this.restBaseUrl}/alert_firings?${params}`, {
        headers: JSON_HEADERS,
        proxy: false,
      }),
    );
  }

  /** Deletes firing. */
  async deleteFiring(userId: string, firingId: string): Promise<void> {
    const fetchParams = new URLSearchParams({
      id: `eq.${firingId}`,
      user_id: `eq.${userId}`,
      select: 'id,alert_id',
    }).toString();
    const rows = await firstValueFrom(
      this.http.get<Array<{ id: string; alert_id: string }>>(
        `${this.restBaseUrl}/alert_firings?${fetchParams}`,
        { headers: JSON_HEADERS, proxy: false },
      ),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
    if (rows.length === 0) {
      throw new Error('Firing not found');
    }
    const alertId = rows[0]?.alert_id;
    if (!alertId) {
      throw new Error('Firing not found');
    }

    const deleteParams = new URLSearchParams({
      id: `eq.${firingId}`,
      user_id: `eq.${userId}`,
    }).toString();
    await firstValueFrom(
      this.http.delete(`${this.restBaseUrl}/alert_firings?${deleteParams}`, {
        headers: JSON_HEADERS,
        proxy: false,
      }),
    );

    const historyParams = new URLSearchParams({
      alert_id: `eq.${alertId}`,
      user_id: `eq.${userId}`,
      order: 'fired_at.desc',
      limit: '1',
      select: 'fired_at',
    }).toString();
    const remaining = await firstValueFrom(
      this.http.get<Array<{ fired_at: string }>>(
        `${this.restBaseUrl}/alert_firings?${historyParams}`,
        { headers: JSON_HEADERS, proxy: false },
      ),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
    const lastFiredAt = remaining[0]?.fired_at ?? null;
    const alertParams = new URLSearchParams({
      id: `eq.${alertId}`,
      user_id: `eq.${userId}`,
    }).toString();
    await firstValueFrom(
      this.http.patch(
        `${this.restBaseUrl}/alerts?${alertParams}`,
        {
          last_fired_at: lastFiredAt,
          updated_at: new Date().toISOString(),
        },
        { headers: JSON_HEADERS, proxy: false },
      ),
    );
  }

  private async trimHistory(userId: string): Promise<void> {
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      order: 'fired_at.desc',
      select: 'id',
    }).toString();
    const rows = await firstValueFrom(
      this.http.get<Array<{ id: string }>>(
        `${this.restBaseUrl}/alert_firings?${params}`,
        { headers: JSON_HEADERS, proxy: false },
      ),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
    if (rows.length <= ALERT_HISTORY_MAX) return;
    const excess = rows.slice(ALERT_HISTORY_MAX);
    for (const row of excess) {
      const deleteParams = new URLSearchParams({
        id: `eq.${row.id}`,
        user_id: `eq.${userId}`,
      }).toString();
      await firstValueFrom(
        this.http.delete(`${this.restBaseUrl}/alert_firings?${deleteParams}`, {
          headers: JSON_HEADERS,
          proxy: false,
        }),
      );
    }
  }

  private async fetchPreferences(userId: string): Promise<AlertPreferences> {
    const params = new URLSearchParams({ user_id: `eq.${userId}` }).toString();
    const rows = await firstValueFrom(
      this.http.get<AlertPreferencesRow[]>(
        `${this.restBaseUrl}/alert_preferences?${params}`,
        { headers: JSON_HEADERS, proxy: false },
      ),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
    return rowToAlertPreferences(rows[0] ?? null);
  }

  private async fetchGroupRows(userId: string): Promise<AlertGroupRow[]> {
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      order: 'created_at.asc',
    }).toString();
    return firstValueFrom(
      this.http.get<AlertGroupRow[]>(
        `${this.restBaseUrl}/alert_groups?${params}`,
        { headers: JSON_HEADERS, proxy: false },
      ),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
  }

  private async fetchGroups(userId: string): Promise<AlertGroup[]> {
    const rows = await this.fetchGroupRows(userId);
    return rows.map(rowToAlertGroup);
  }

  private async fetchAlerts(userId: string): Promise<AlertDefinition[]> {
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      order: 'created_at.asc',
    }).toString();
    const rows = await firstValueFrom(
      this.http.get<AlertRow[]>(`${this.restBaseUrl}/alerts?${params}`, {
        headers: JSON_HEADERS,
        proxy: false,
      }),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
    return rows
      .map(rowToAlertDefinition)
      .filter((a): a is AlertDefinition => a !== null);
  }

  private async fetchHistory(userId: string): Promise<AlertFiringRecord[]> {
    const params = new URLSearchParams({
      user_id: `eq.${userId}`,
      order: 'fired_at.desc',
      limit: String(ALERT_HISTORY_MAX),
    }).toString();
    const rows = await firstValueFrom(
      this.http.get<AlertFiringRow[]>(
        `${this.restBaseUrl}/alert_firings?${params}`,
        { headers: JSON_HEADERS, proxy: false },
      ),
    ).then((r) => (Array.isArray(r.data) ? r.data : []));
    return rows.map(rowToAlertFiring);
  }
}
