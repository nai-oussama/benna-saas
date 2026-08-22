/**
 * What counts as an image, decided by the file's actual leading bytes
 * rather than the Content-Type the client claimed — that header is
 * client-controlled and says nothing about what is really in the buffer.
 * A .png that is actually an HTML file with a <script> in it would be
 * served back from our own origin, so the check has to be on the content.
 *
 * Lives in its own module because two different upload paths need the
 * same answer to "is this really an image?": public menu/logo pictures
 * (UploadsService) and private payment receipts (PaymentProofsService).
 * Those two disagree about almost everything else — where the bytes are
 * written, who may read them back, what a URL for them even means — but
 * they must never disagree about this.
 */
export interface ImageSignature {
  extension: string;
  mimeType: string;
  matches: (buffer: Buffer) => boolean;
}

export const IMAGE_SIGNATURES: ImageSignature[] = [
  {
    extension: 'png',
    mimeType: 'image/png',
    // \x89PNG\r\n\x1a\n
    matches: (b) =>
      b.length > 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  {
    extension: 'jpg',
    mimeType: 'image/jpeg',
    // FF D8 FF
    matches: (b) =>
      b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    extension: 'webp',
    mimeType: 'image/webp',
    // "RIFF" .... "WEBP"
    matches: (b) =>
      b.length > 12 &&
      b.toString('ascii', 0, 4) === 'RIFF' &&
      b.toString('ascii', 8, 12) === 'WEBP',
  },
];

export const ACCEPTED_IMAGE_TYPES = IMAGE_SIGNATURES.map((s) => s.mimeType);

/** The matching signature, or undefined if these bytes are not an image
 * we accept. */
export function detectImageSignature(
  buffer: Buffer,
): ImageSignature | undefined {
  return IMAGE_SIGNATURES.find((candidate) => candidate.matches(buffer));
}
