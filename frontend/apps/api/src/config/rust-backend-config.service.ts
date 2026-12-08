// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_RUST_BACKEND_URL } from './constants';
import { resolveRequiredUrl } from './resolve-required-url';

/** Resolves RUST_BACKEND_URL (required in production; default otherwise). */
@Injectable()
export class RustBackendConfigService {
  private readonly logger = new Logger(RustBackendConfigService.name);
  readonly baseUrl: string;

  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly config: ConfigService) {
    this.baseUrl = resolveRequiredUrl(
      'RUST_BACKEND_URL',
      DEFAULT_RUST_BACKEND_URL,
      this.logger,
      this.config,
    );
  }

  /** Returns base url. */
  getBaseUrl(): string {
    return this.baseUrl;
  }
}
