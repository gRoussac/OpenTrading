// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../session/public.decorator';
import { AssetIconsService } from './asset-icons.service';

/** Serves asset icons via Nest so the browser uses a first-party URL. */
@ApiTags('Asset icons')
@Controller('asset-icons')
@Public()
export class AssetIconsController {
  /** Wires Nest-injected collaborators for this provider. */
  constructor(private readonly assetIcons: AssetIconsService) {}

  /**
   * Proxies the CoinGecko icon for a base asset symbol (e.g. XMR).
   * Path is `img/:base` so browsers that cached old `/asset-icons/:base` 404s
   * (from a prior Cache-Control-on-error bug) do not keep serving those.
   */
  @Get('img/:base')
  @ApiOperation({
    summary: 'Asset icon by base symbol',
    description:
      'Resolves and fetches the icon server-side; browser URL has no third-party host.',
  })
  @ApiParam({ name: 'base', description: 'Base asset symbol (e.g. XMR)' })
  @ApiResponse({
    status: 200,
    description: 'Image bytes (PNG/SVG; placeholder SVG when remote missing)',
  })
  @ApiResponse({ status: 400, description: 'Invalid base' })
  async byBase(
    @Param('base') base: string,
    @Res() res: Response,
  ): Promise<void> {
    const { body, contentType, cacheable } =
      await this.assetIcons.fetchByBase(base);
    // Real icons: long cache. Placeholders: no-store so a later resolve can recover.
    res.setHeader(
      'Cache-Control',
      cacheable ? 'public, max-age=86400' : 'no-store',
    );
    res.type(contentType);
    res.send(body);
  }

  /** Legacy path — same handler (still no cached-404 poison on new misses). */
  @Get(':base')
  @ApiOperation({ summary: 'Asset icon by base symbol (legacy path)' })
  @ApiParam({ name: 'base', description: 'Base asset symbol (e.g. XMR)' })
  @ApiResponse({ status: 200, description: 'Image bytes' })
  @ApiResponse({ status: 400, description: 'Invalid base' })
  async byBaseLegacy(
    @Param('base') base: string,
    @Res() res: Response,
  ): Promise<void> {
    return this.byBase(base, res);
  }
}
