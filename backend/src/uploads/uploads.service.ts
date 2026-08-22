import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { detectImageSignature } from './image-signature';

// Re-exported so the controller and the frontend's accept list keep
// importing it from here; the list itself now lives beside the byte
// checks it is derived from (see image-signature.ts).
export { ACCEPTED_IMAGE_TYPES } from './image-signature';

export interface UploadedImage {
  /** Absolute URL an <img src> can load directly. */
  url: string;
  fileName: string;
  bytes: number;
}

/**
 * Image uploads for logos, cover photos and menu-item pictures, so staff
 * can pick a file instead of having to host it somewhere and paste a URL.
 *
 * Files land on the local disk and are served straight back as static
 * assets. That is the right size of solution for a single-instance
 * deployment and nothing more: it does not survive a container rebuild,
 * and two app instances would each see only their own uploads. Swapping
 * in S3/R2/GCS means reimplementing exactly one method — `store()` — and
 * changing nothing else in the app.
 */
@Injectable()
export class UploadsService {
  private readonly directory: string;
  private readonly maxBytes: number;
  private readonly publicBaseUrl: string | undefined;
  private readonly isProduction: boolean;

  constructor(configService: ConfigService<AppConfig, true>) {
    this.directory = configService.get('uploads.directory', { infer: true });
    this.maxBytes = configService.get('uploads.maxBytes', { infer: true });
    this.publicBaseUrl = configService.get('uploads.publicBaseUrl', {
      infer: true,
    });
    this.isProduction =
      configService.get('env', { infer: true }) === 'production';
  }

  /**
   * Where the stored file will be publicly reachable.
   *
   * `requestOrigin` is built from the request's `Host` header, which the
   * client chooses. That is fine in development — it is what lets a
   * laptop on localhost and a phone on the LAN both get a working URL
   * back — and unacceptable once deployed, because the returned string
   * does not stay in the response: the dashboard writes it into
   * MenuItem.imageUrl or Restaurant.logoUrl, from where it is served to
   * every customer who opens that menu. An upload sent with
   * `Host: evil.example` yields `http://evil.example/uploads/<uuid>.png`
   * and quietly repoints a restaurant's own images at somebody else's
   * server, under a path that looks exactly like ours.
   *
   * So in production the configured origin is the only answer, and its
   * absence is a misconfiguration rather than something to paper over
   * with a guess. env.validation.ts already refuses to boot without it;
   * this is the backstop that holds even if that check is ever relaxed
   * or bypassed.
   */
  private resolveBaseUrl(requestOrigin: string): string {
    if (this.publicBaseUrl) {
      return this.publicBaseUrl;
    }

    if (this.isProduction) {
      throw new InternalServerErrorException(
        'Uploads are not configured: PUBLIC_BASE_URL must be set.',
      );
    }

    return requestOrigin;
  }

  async store(
    file: { buffer: Buffer; size: number } | undefined,
    requestOrigin: string,
  ): Promise<UploadedImage> {
    if (!file || file.size === 0) {
      throw new BadRequestException('No file was uploaded');
    }

    // Multer's own limit already rejects oversized uploads before this,
    // but the check is repeated here so the service is safe to call from
    // anywhere, not only from behind that interceptor.
    if (file.size > this.maxBytes) {
      throw new BadRequestException(
        `Image must be ${Math.floor(this.maxBytes / 1024 / 1024)} MB or smaller`,
      );
    }

    const signature = detectImageSignature(file.buffer);

    if (!signature) {
      throw new BadRequestException(
        'Only PNG, JPEG and WebP images are accepted',
      );
    }

    // The name is generated, never derived from the client's filename:
    // that string is attacker-controlled and is the usual way a path
    // traversal ("../../etc/passwd") or a double extension gets in.
    // Resolved before anything is written: a misconfigured origin is a
    // refusal, and refusing after the write would leave an orphaned file
    // on disk that nothing references.
    const baseUrl = this.resolveBaseUrl(requestOrigin);

    const fileName = `${randomUUID()}.${signature.extension}`;

    await mkdir(this.directory, { recursive: true });
    await writeFile(join(this.directory, fileName), file.buffer);

    return {
      url: `${baseUrl}/uploads/${fileName}`,
      fileName,
      bytes: file.size,
    };
  }
}
