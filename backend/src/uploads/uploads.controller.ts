import {
  Controller,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { StaffRole } from '@prisma/client';
import { memoryStorage } from 'multer';
import type { Request } from 'express';
import { Roles } from '../common/decorators/roles.decorator';
import { AppConfig } from '../config/configuration';
import { UploadedImage, UploadsService } from './uploads.service';

// Uploads are authenticated staff traffic, not public, so this is a
// guard against a runaway client or a misclick on a folder of images —
// not against an anonymous flood. Generous enough to add a photo to
// every item on a menu in one sitting.
const UPLOAD_THROTTLE_TTL_MS = 60_000;
const UPLOAD_THROTTLE_LIMIT = 30;

/**
 * Staff image uploads for logos, cover photos and menu-item pictures.
 *
 * Held in memory rather than streamed to disk by multer: the file is
 * rejected unless its leading bytes are a real PNG/JPEG/WebP, and it's
 * much harder to leave a rejected file lying around on disk if it was
 * never written there. These are menu photos — megabytes, not gigabytes.
 *
 * Same roles as the things they're attached to: editing the menu or the
 * restaurant profile is Manager/Owner/Admin work, and Kitchen Staff have
 * no reason to be able to put a file on our origin.
 */
@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly uploadsService: UploadsService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  @Roles(StaffRole.MANAGER, StaffRole.OWNER, StaffRole.SYSTEM_ADMIN)
  @Throttle({
    default: { ttl: UPLOAD_THROTTLE_TTL_MS, limit: UPLOAD_THROTTLE_LIMIT },
  })
  @Post('image')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      // Reads UPLOAD_MAX_BYTES via process.env rather than ConfigService:
      // interceptor options are evaluated when the decorator runs, at
      // class-definition time, before any DI container exists. The
      // service re-checks the same limit through ConfigService, which is
      // the authoritative one.
      limits: {
        fileSize: parseInt(process.env.UPLOAD_MAX_BYTES ?? '5242880', 10),
        files: 1,
      },
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: Request,
  ): Promise<UploadedImage> {
    return this.uploadsService.store(file, requestOrigin(request));
  }
}

/**
 * The origin the client actually used, so an upload made from a phone on
 * the LAN comes back as a LAN URL and one made from the dev machine
 * comes back as localhost. Both have to work at once — see CORS_ORIGIN's
 * comment about the same dual-access setup. Set PUBLIC_BASE_URL to pin
 * this to a fixed value in production, where the reverse proxy's host is
 * the only correct answer.
 */
function requestOrigin(request: Request): string {
  return `${request.protocol}://${request.get('host') ?? 'localhost'}`;
}
