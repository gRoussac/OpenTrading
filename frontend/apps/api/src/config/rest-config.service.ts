// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_PGRST_URL } from './constants';
import { resolveRequiredUrl } from './resolve-required-url';

/** RestConfigService — public API. */
@Injectable()
export class RestConfigService {
  private readonly logger = new Logger(RestConfigService.name);
  readonly baseUrl: string;

  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly config: ConfigService) {
    this.baseUrl = resolveRequiredUrl(
      'PGRST_URL',
      DEFAULT_PGRST_URL,
      this.logger,
      this.config,
    );
  }

  /** Returns base url. */
  getBaseUrl(): string {
    return this.baseUrl;
  }
}
