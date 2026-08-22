import type { Response } from 'express';
import { ProofContents } from './payment-proofs.service';

/**
 * Writes a payment receipt to the response, with the headers a private
 * document needs.
 *
 * Shared by the Owner's route and the admin's, which authorize
 * differently but must serve identically — a receipt that is cacheable
 * for one caller and not the other is a receipt that ends up in the
 * wrong browser's disk cache.
 *
 * The headers are the point:
 *   - `no-store` keeps it out of every shared and private cache. Menu
 *     photos get `immutable, max-age=1y`; a document showing somebody's
 *     card number gets the opposite.
 *   - `inline` so the viewer renders in the page rather than landing in
 *     the Downloads folder, with a generic filename that reveals nothing
 *     about the payer.
 *   - `nosniff`, because a browser that decides for itself what an
 *     uploaded file is undoes the byte-signature check the file passed
 *     on the way in.
 */
export function sendProof(response: Response, proof: ProofContents): void {
  response
    .set({
      'Content-Type': proof.mimeType,
      'Content-Length': String(proof.buffer.length),
      'Content-Disposition': 'inline; filename="payment-receipt"',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
    })
    .send(proof.buffer);
}
