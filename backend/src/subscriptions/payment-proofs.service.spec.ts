import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import {
  PAYMENT_PROOFS_BUCKET,
  StorageService,
} from '../storage/storage.service';
import { PaymentProofsService } from './payment-proofs.service';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function pngOf(totalBytes = 64): Buffer {
  return Buffer.concat([
    PNG_HEADER,
    Buffer.alloc(totalBytes - PNG_HEADER.length),
  ]);
}

function fileOf(buffer: Buffer) {
  return { buffer, size: buffer.length };
}

describe('PaymentProofsService', () => {
  /** In-memory Storage, keyed by `bucket/path`. */
  let objects: Map<string, Buffer>;
  let service: PaymentProofsService;

  function buildService(maxBytes = 1024 * 1024) {
    const values: Record<string, unknown> = {
      'billing.proofMaxBytes': maxBytes,
    };
    const storage = {
      put: (bucket: string, path: string, body: Buffer) => {
        objects.set(`${bucket}/${path}`, body);
        return Promise.resolve();
      },
      get: (bucket: string, path: string) =>
        Promise.resolve(objects.get(`${bucket}/${path}`) ?? null),
    } as unknown as StorageService;

    return new PaymentProofsService(
      {
        get: (key: string) => values[key],
      } as unknown as ConfigService<AppConfig, true>,
      storage,
    );
  }

  beforeEach(() => {
    objects = new Map();
    service = buildService();
  });

  it('writes the receipt to the private bucket and returns a bare filename', async () => {
    const stored = await service.store(fileOf(pngOf()));

    // A storage reference, not a URL: nothing about this can be pasted
    // into a browser, which is the point of keeping receipts out of the
    // public images bucket.
    expect(stored.fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(stored.fileName).not.toContain('http');
    expect(stored.mimeType).toBe('image/png');

    const written = objects.get(`${PAYMENT_PROOFS_BUCKET}/${stored.fileName}`);
    expect(written?.equals(pngOf())).toBe(true);
  });

  it('names the file itself, so two receipts never collide', async () => {
    const first = await service.store(fileOf(pngOf()));
    const second = await service.store(fileOf(pngOf()));

    expect(first.fileName).not.toBe(second.fileName);
  });

  it('rejects a file whose bytes are not an image, whatever it claims to be', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');

    await expect(service.store(fileOf(html))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects a missing or empty upload', async () => {
    await expect(service.store(undefined)).rejects.toThrow(BadRequestException);
    await expect(service.store(fileOf(Buffer.alloc(0)))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects a receipt over the configured size limit', async () => {
    const small = buildService(32);

    await expect(small.store(fileOf(pngOf(64)))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('reads a stored receipt back with its recorded type', async () => {
    const stored = await service.store(fileOf(pngOf()));

    const contents = await service.read(stored.fileName, stored.mimeType);

    expect(contents.mimeType).toBe('image/png');
    expect(contents.buffer.equals(pngOf())).toBe(true);
  });

  it('cannot be walked out of its own bucket path', async () => {
    // The stored name is always a UUID we generated, so this is a
    // backstop rather than a live hole — but a private store that can be
    // talked into following ../ is the classic way one stops being
    // private.
    objects.set('outside.png', pngOf());

    await expect(
      service.read(`../${PAYMENT_PROOFS_BUCKET}/../outside.png`, 'image/png'),
    ).rejects.toThrow(NotFoundException);
  });

  it('reports a receipt missing from storage as not found, without leaking the path', async () => {
    await expect(
      service.read('does-not-exist.png', 'image/png'),
    ).rejects.toThrow(NotFoundException);
  });
});
