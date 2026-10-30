import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import {
  PUBLIC_IMAGES_BUCKET,
  StorageService,
} from '../storage/storage.service';
import { UploadsService } from './uploads.service';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

function bufferOf(header: Buffer, totalBytes = 64): Buffer {
  return Buffer.concat([header, Buffer.alloc(totalBytes - header.length)]);
}

function fileOf(buffer: Buffer) {
  return { buffer, size: buffer.length };
}

describe('UploadsService', () => {
  let put: jest.Mock;
  let service: UploadsService;

  function buildService(maxBytes = 1024 * 1024) {
    const configService = {
      get: (key: string) => ({ 'uploads.maxBytes': maxBytes })[key],
    } as unknown as ConfigService<AppConfig, true>;
    const storage = {
      put,
      publicUrl: (bucket: string, path: string) =>
        `https://ref.supabase.co/storage/v1/object/public/${bucket}/${path}`,
    } as unknown as StorageService;

    return new UploadsService(configService, storage);
  }

  beforeEach(() => {
    put = jest.fn().mockResolvedValue(undefined);
    service = buildService();
  });

  it('stores a PNG in the public bucket and returns its public URL', async () => {
    const result = await service.store(fileOf(bufferOf(PNG_HEADER)));

    expect(result.url).toMatch(
      /^https:\/\/ref\.supabase\.co\/storage\/v1\/object\/public\/images\/[0-9a-f-]{36}\.png$/,
    );
    expect(put).toHaveBeenCalledWith(
      PUBLIC_IMAGES_BUCKET,
      result.fileName,
      expect.any(Buffer),
      'image/png',
    );
  });

  it('names the file itself rather than trusting anything from the client', async () => {
    const first = await service.store(fileOf(bufferOf(PNG_HEADER)));
    const second = await service.store(fileOf(bufferOf(PNG_HEADER)));

    expect(first.fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(first.fileName).not.toBe(second.fileName);
  });

  it('stores the type detected from the bytes', async () => {
    const result = await service.store(fileOf(bufferOf(JPEG_HEADER)));

    expect(result.fileName).toMatch(/\.jpg$/);
    expect(put).toHaveBeenCalledWith(
      PUBLIC_IMAGES_BUCKET,
      result.fileName,
      expect.any(Buffer),
      'image/jpeg',
    );
  });

  it('rejects a file whose bytes are not an image, whatever it claims to be', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');

    await expect(service.store(fileOf(html))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects an empty upload and a missing one', async () => {
    await expect(service.store(undefined)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.store(fileOf(Buffer.alloc(0)))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(put).not.toHaveBeenCalled();
  });

  it('rejects a file over the configured size limit', async () => {
    service = buildService(32);

    await expect(
      service.store(fileOf(bufferOf(PNG_HEADER, 64))),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(put).not.toHaveBeenCalled();
  });
});
