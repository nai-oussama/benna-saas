import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from '@supabase/supabase-js';
import { AppConfig } from '../config/configuration';

/**
 * Menu photos, logos and cover images. Public by design — every customer
 * who opens a menu loads them — so the bucket is public and the URL is
 * stored in the database as-is.
 */
export const PUBLIC_IMAGES_BUCKET = 'images';

/**
 * Payment receipts. A PRIVATE bucket, never readable with the anon key:
 * a receipt can show somebody's card, so the only way out is
 * PaymentProofsService.read(), behind the Owner/SYSTEM_ADMIN check.
 */
export const PAYMENT_PROOFS_BUCKET = 'payment-proofs';

/**
 * Supabase Storage, used with the service-role key.
 *
 * Replaces writing to the local disk, which the API no longer has: it
 * runs as a serverless function, where the filesystem is per-instance and
 * thrown away, so a file written there would be gone by the next request.
 *
 * Every call here bypasses Storage policies, so callers must have
 * authorized the caller first — exactly the rule SupabaseAdminService
 * already follows for Auth.
 */
@Injectable()
export class StorageService {
  private readonly storage: ReturnType<typeof createClient>['storage'];
  private readonly projectUrl: string;

  constructor(configService: ConfigService<AppConfig, true>) {
    const supabase = configService.get('supabase', { infer: true });
    this.projectUrl = supabase.url;
    this.storage = createClient(supabase.url, supabase.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }).storage;
  }

  async put(
    bucket: string,
    path: string,
    body: Buffer,
    contentType: string,
  ): Promise<void> {
    const { error } = await this.storage.from(bucket).upload(path, body, {
      contentType,
      // Names are fresh UUIDs; an existing object means a bug, not an
      // update, and must not be silently replaced.
      upsert: false,
      cacheControl: '31536000',
    });

    if (error) {
      throw new Error(`Storage upload to ${bucket} failed: ${error.message}`);
    }
  }

  /** The object's bytes, or null when it doesn't exist. */
  async get(bucket: string, path: string): Promise<Buffer | null> {
    const { data, error } = await this.storage.from(bucket).download(path);

    if (error || !data) {
      return null;
    }

    return Buffer.from(await data.arrayBuffer());
  }

  /**
   * Built from the configured project URL, never from the request — so a
   * spoofed Host header has nothing to repoint (see UploadsService).
   */
  publicUrl(bucket: string, path: string): string {
    return `${this.projectUrl}/storage/v1/object/public/${bucket}/${path}`;
  }
}
