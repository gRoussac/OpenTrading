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
  RestRecognizedPatternsService,
  type RecognizedPattern,
  type CreateRecognizedPatternPayload,
} from '../rest/rest-recognized-patterns.service';
import type { CreateRecognizedPatternDto } from './dto/recognized-patterns.dto';
import { UserContextService } from '../session/user-context.service';

/** RecognizedPatternsService — public API. */
@Injectable()
export class RecognizedPatternsService {
  private readonly logger = new Logger(RecognizedPatternsService.name);

  /** Wires Nest-injected collaborators for this provider. */
  constructor(
    private readonly rest: RestRecognizedPatternsService,
    private readonly userContext: UserContextService,
  ) {}

  private get userId(): string {
    return this.userContext.userId;
  }

  /** Lists . */
  async list(
    symbol?: string,
  ): Promise<{ recognized_patterns: RecognizedPattern[] }> {
    try {
      return await this.rest.list(this.userId, symbol);
    } catch (error) {
      this.logger.error(`List recognized patterns failed: ${error}`);
      throw error;
    }
  }

  /** Returns . */
  async get(id: number): Promise<RecognizedPattern> {
    try {
      const pattern = await this.rest.get(id, this.userId);
      if (!pattern) {
        throw new NotFoundException('Recognized pattern not found');
      }
      return pattern;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Get recognized pattern ${id} failed: ${error}`);
      throw error;
    }
  }

  /** Deletes . */
  async delete(id: number): Promise<void> {
    try {
      const pattern = await this.rest.get(id, this.userId);
      if (!pattern) {
        throw new NotFoundException('Recognized pattern not found');
      }
      await this.rest.delete(id, this.userId);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`Delete recognized pattern ${id} failed: ${error}`);
      throw error;
    }
  }

  /** Creates . */
  async create(dto: CreateRecognizedPatternDto): Promise<RecognizedPattern> {
    const symbol = dto.symbol?.trim();
    const pattern = dto.pattern;
    if (!symbol) {
      throw new BadRequestException('symbol is required');
    }
    if (
      !pattern ||
      typeof pattern !== 'object' ||
      !Array.isArray(pattern.patterns)
    ) {
      throw new BadRequestException('pattern with patterns array is required');
    }
    const first = pattern.patterns[0];
    const pattern_name = first?.name?.trim() || 'Pattern';
    const bias = first?.bias?.trim() || 'neutral';
    const normalizedScreenshot = normalizePatternScreenshot(dto.screenshot);
    const screenshot =
      normalizedScreenshot && normalizedScreenshot.dataUrl.trim()
        ? normalizedScreenshot
        : undefined;
    const payload: CreateRecognizedPatternPayload = {
      symbol,
      pattern_name,
      bias,
      patterns_json: pattern,
      screenshot_json: screenshot,
    };
    try {
      return await this.rest.create(this.userId, payload);
    } catch (error) {
      this.logger.error(`Create recognized pattern failed: ${error}`);
      throw error;
    }
  }
}
