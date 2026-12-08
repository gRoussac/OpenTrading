// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { normalizePatternScreenshot } from '../rest/pattern-screenshot';
import {
  RestTradingPlansService,
  type TradingPlan,
  type CreateTradingPlanPayload,
} from '../rest/rest-trading-plans.service';
import type { CreateTradingPlanDto } from './dto/trading-plans.dto';
import { UserContextService } from '../session/user-context.service';

/** TradingPlansService — public API. */
@Injectable()
export class TradingPlansService {
  private readonly logger = new Logger(TradingPlansService.name);

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly rest: RestTradingPlansService,
    private readonly userContext: UserContextService,
  ) {}

  private get userId(): string {
    return this.userContext.userId;
  }

  /** Lists . */
  async list(symbol?: string): Promise<{ trading_plans: TradingPlan[] }> {
    try {
      return await this.rest.list(this.userId, symbol);
    } catch (error) {
      this.logger.error(`List trading plans failed: ${error}`);
      throw error;
    }
  }

  /** Returns . */
  async get(id: number): Promise<TradingPlan> {
    try {
      const plan = await this.rest.get(id, this.userId);
      if (!plan) {
        throw new NotFoundException('Trading plan not found');
      }
      return plan;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Get trading plan ${id} failed: ${error}`);
      throw error;
    }
  }

  /** Deletes . */
  async delete(id: number): Promise<void> {
    try {
      const plan = await this.rest.get(id, this.userId);
      if (!plan) {
        throw new NotFoundException('Trading plan not found');
      }
      await this.rest.delete(id, this.userId);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Delete trading plan ${id} failed: ${error}`);
      throw error;
    }
  }

  /** Creates . */
  async create(dto: CreateTradingPlanDto): Promise<TradingPlan> {
    const symbol = dto.symbol?.trim();
    const plan = dto.plan;
    if (!symbol) {
      throw new BadRequestException('symbol is required');
    }
    if (!plan || typeof plan !== 'object') {
      throw new BadRequestException('plan is required');
    }
    const direction = plan.direction?.trim();
    const entry = plan.entry?.trim();
    const invalidation = plan.invalidation?.trim();
    const timing = plan.timing?.trim();
    if (!direction || !entry || !invalidation || !timing) {
      throw new BadRequestException(
        'plan.direction, plan.entry, plan.invalidation, and plan.timing are required',
      );
    }
    if (!Array.isArray(plan.targets) || plan.targets.length === 0) {
      throw new BadRequestException('plan.targets must be a non-empty array');
    }
    const targets = plan.targets.map((t) =>
      typeof t === 'number' ? String(t) : String(t ?? ''),
    );
    const normalizedScreenshot = normalizePatternScreenshot(dto.screenshot);
    const screenshot =
      normalizedScreenshot && normalizedScreenshot.dataUrl.trim()
        ? normalizedScreenshot
        : undefined;
    const payload: CreateTradingPlanPayload = {
      symbol,
      direction,
      entry,
      targets,
      invalidation,
      timing,
      screenshot_json: screenshot,
    };
    try {
      return await this.rest.create(this.userId, payload);
    } catch (error) {
      this.logger.error(`Create trading plan failed: ${error}`);
      throw error;
    }
  }
}
