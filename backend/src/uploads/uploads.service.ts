import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import {
  PUBLIC_IMAGES_BUCKET,
  StorageService,
} from '../storage/storage.service';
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
 * Files go to the public Supabase Storage bucket and are served from
 * there. The returned URL is built from the configured project URL, never
 * from the request: it is written into MenuItem.imageUrl or
 * Restaurant.logoUrl and served to every customer, so deriving it from
 * the client-chosen Host header would let an upload repoint a
 * restaurant's images at somebody else's server.
 */
@Injectable()
export class UploadsService {
  private readonly maxBytes: number;

  constructor(
    configService: ConfigService<AppConfig, true>,
    private readonly storage: StorageService,
  ) {
    this.maxBytes = configService.get('uploads.maxBytes', { infer: true });
  }

  async store(
    file: { buffer: Buffer; size: number } | undefined,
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
    const fileName = `${randomUUID()}.${signature.extension}`;

    // Stored with the type we detected from the bytes, not the one the
    // client declared, so the bucket can never serve it as anything else.
    await this.storage.put(
      PUBLIC_IMAGES_BUCKET,
      fileName,
      file.buffer,
      signature.mimeType,
    );

    return {
      url: this.storage.publicUrl(PUBLIC_IMAGES_BUCKET, fileName),
      fileName,
      bytes: file.size,
    };
  }
}
