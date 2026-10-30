import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import {
  PAYMENT_PROOFS_BUCKET,
  StorageService,
} from '../storage/storage.service';
import { detectImageSignature } from '../uploads/image-signature';

/** A stored receipt, as recorded on the Payment row. */
export interface StoredProof {
  fileName: string;
  mimeType: string;
  bytes: number;
}

export interface ProofContents {
  buffer: Buffer;
  mimeType: string;
}

export interface IncomingFile {
  buffer: Buffer;
  size: number;
}

/**
 * Where payment receipts live, and the only way back out of it.
 *
 * Deliberately *not* UploadsService, despite doing a similar-looking
 * job. Menu photos are public by design and go to a public Storage
 * bucket: anyone who knows the URL can fetch one, which is exactly right
 * for a picture of a pizza and exactly wrong for a screenshot of
 * somebody's bank app showing their card and their balance.
 *
 * So the differences are the point:
 *
 *   - a separate, private bucket, readable only with the service-role key;
 *   - no URL is ever produced or stored — the Payment row keeps a bare
 *     filename, and the file is streamed back only through the
 *     authorized endpoint that checks who is asking (see
 *     SubscriptionsController.proof and AdminPaymentsController.proof);
 *   - the filename is a fresh UUID, so nothing about it is guessable or
 *     derived from anything the client sent.
 *
 * The content check is shared with the public path (detectImageSignature)
 * because "is this really a PNG?" has one right answer, and a receipt
 * that is really an HTML file would be as dangerous here as anywhere.
 */
@Injectable()
export class PaymentProofsService {
  private readonly maxBytes: number;

  constructor(
    configService: ConfigService<AppConfig, true>,
    private readonly storage: StorageService,
  ) {
    this.maxBytes = configService.get('billing.proofMaxBytes', { infer: true });
  }

  async store(file: IncomingFile | undefined): Promise<StoredProof> {
    if (!file || file.size === 0) {
      throw new BadRequestException(
        'Attach a photo or screenshot of your EDahabia payment receipt.',
      );
    }

    // Multer's own limit rejects most oversized uploads before this, but
    // the service is re-checked so it is safe to call from anywhere and
    // not only from behind that interceptor — same reasoning as
    // UploadsService.
    if (file.size > this.maxBytes) {
      throw new BadRequestException(
        `Receipt must be ${Math.floor(this.maxBytes / 1024 / 1024)} MB or smaller`,
      );
    }

    const signature = detectImageSignature(file.buffer);

    if (!signature) {
      throw new BadRequestException(
        'The receipt must be a PNG, JPEG or WebP image',
      );
    }

    const fileName = `${randomUUID()}.${signature.extension}`;

    await this.storage.put(
      PAYMENT_PROOFS_BUCKET,
      fileName,
      file.buffer,
      signature.mimeType,
    );

    return {
      fileName,
      mimeType: signature.mimeType,
      bytes: file.size,
    };
  }

  /**
   * Reads a stored receipt back for an authorized caller.
   *
   * `basename()` is applied to the stored name before it is used as an
   * object path. That name comes from our own `randomUUID()` and can't
   * contain a path today — the guard is there so that a future path
   * which lets any part of a filename come from a request can't turn
   * this into a directory traversal into another object.
   */
  async read(fileName: string, mimeType: string): Promise<ProofContents> {
    const safeName = basename(fileName);

    const buffer = await this.storage.get(PAYMENT_PROOFS_BUCKET, safeName);

    if (!buffer) {
      // The database says this payment has a receipt and Storage
      // disagrees — a restored backup, a deleted object. Nothing the
      // caller can do about it, and nothing about our storage worth
      // telling them.
      throw new NotFoundException(
        'This payment receipt is no longer available.',
      );
    }

    return { buffer, mimeType };
  }
}
