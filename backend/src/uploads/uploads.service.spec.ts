import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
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
  let directory: string;
  let service: UploadsService;

  function buildService(
    maxBytes = 1024 * 1024,
    publicBaseUrl?: string,
    env = 'test',
  ) {
    const values: Record<string, unknown> = {
      'uploads.directory': directory,
      'uploads.maxBytes': maxBytes,
      'uploads.publicBaseUrl': publicBaseUrl,
      env,
    };
    const configService = {
      get: (key: string) => values[key],
    } as unknown as ConfigService<AppConfig, true>;

    return new UploadsService(configService);
  }

  beforeEach(() => {
    directory = join(tmpdir(), `uploads-spec-${randomUUID()}`);
    service = buildService();
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('writes a PNG and returns a URL on the requesting origin', async () => {
    const result = await service.store(
      fileOf(bufferOf(PNG_HEADER)),
      'http://192.168.1.6:3000',
    );

    expect(result.url).toMatch(
      /^http:\/\/192\.168\.1\.6:3000\/uploads\/[0-9a-f-]{36}\.png$/,
    );
    // Actually on disk, byte-for-byte.
    const written = await readFile(join(directory, result.fileName));
    expect(written.equals(bufferOf(PNG_HEADER))).toBe(true);
  });

  it('names the file itself rather than trusting anything from the client', async () => {
    const first = await service.store(fileOf(bufferOf(PNG_HEADER)), 'http://x');
    const second = await service.store(
      fileOf(bufferOf(PNG_HEADER)),
      'http://x',
    );

    // Two identical uploads never collide, and neither name contains
    // anything a caller supplied.
    expect(first.fileName).not.toBe(second.fileName);
    expect(first.fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
  });

  it('pins the origin to PUBLIC_BASE_URL when one is configured', async () => {
    const pinned = buildService(1024 * 1024, 'https://api.example.com');

    const result = await pinned.store(
      fileOf(bufferOf(PNG_HEADER)),
      'http://attacker.test',
    );

    // The Host header is client-controlled; a configured base URL must win.
    expect(result.url.startsWith('https://api.example.com/uploads/')).toBe(
      true,
    );
  });

  it('accepts JPEG as well as PNG', async () => {
    const result = await service.store(
      fileOf(bufferOf(JPEG_HEADER)),
      'http://x',
    );

    expect(result.fileName.endsWith('.jpg')).toBe(true);
  });

  it('rejects a file whose bytes are not an image, whatever it claims to be', async () => {
    // The exact payload the mimetype check alone would let through: an
    // HTML/script file uploaded as "photo.png".
    const html = Buffer.from('<html><script>alert(1)</script></html>');

    await expect(service.store(fileOf(html), 'http://x')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects an empty upload and a missing one', async () => {
    await expect(service.store(undefined, 'http://x')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.store(fileOf(Buffer.alloc(0)), 'http://x'),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects a file over the configured size limit', async () => {
    const small = buildService(32);

    await expect(
      small.store(fileOf(bufferOf(PNG_HEADER, 64)), 'http://x'),
    ).rejects.toThrow(/32|MB|smaller/);
  });

  /**
   * `requestOrigin` is built from the request's Host header, which the
   * caller chooses — and the URL returned here does not stay in the
   * response. The dashboard writes it into MenuItem.imageUrl and
   * Restaurant.logoUrl, from where it is served to every customer. So a
   * spoofed Host must not be able to decide where a restaurant's images
   * load from once deployed.
   */
  describe('origin integrity', () => {
    const PNG_HEADER = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
    ]);

    it('ignores the request origin entirely when PUBLIC_BASE_URL is set', async () => {
      const configured = buildService(
        1024 * 1024,
        'https://cdn.real-restaurant.test',
        'production',
      );

      const result = await configured.store(
        { buffer: PNG_HEADER, size: PNG_HEADER.length },
        'http://evil.example',
      );

      expect(result.url.startsWith('https://cdn.real-restaurant.test/')).toBe(
        true,
      );
      expect(result.url).not.toContain('evil.example');
    });

    it('refuses to invent an origin from the request in production', async () => {
      const unconfigured = buildService(1024 * 1024, undefined, 'production');

      await expect(
        unconfigured.store(
          { buffer: PNG_HEADER, size: PNG_HEADER.length },
          'http://evil.example',
        ),
      ).rejects.toThrow(/PUBLIC_BASE_URL/);
    });

    it('writes nothing to disk when it refuses', async () => {
      const unconfigured = buildService(1024 * 1024, undefined, 'production');

      await expect(
        unconfigured.store(
          { buffer: PNG_HEADER, size: PNG_HEADER.length },
          'http://evil.example',
        ),
      ).rejects.toThrow();

      // The refusal happens before the write, so no orphan is left behind.
      await expect(readdir(directory)).rejects.toThrow();
    });

    it('still derives the origin from the request outside production', async () => {
      const dev = buildService(1024 * 1024, undefined, 'development');

      const result = await dev.store(
        { buffer: PNG_HEADER, size: PNG_HEADER.length },
        'http://192.168.1.50:3000',
      );

      expect(result.url.startsWith('http://192.168.1.50:3000/uploads/')).toBe(
        true,
      );
    });
  });
});
