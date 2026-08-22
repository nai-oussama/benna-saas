import { BusinessSignalType } from '@prisma/client';

/**
 * What a business is, for the purpose of "has this business already had
 * its one free trial?".
 *
 * The threat is mundane and entirely predictable: an owner whose 15 days
 * have run out registers again with a new email address and a slightly
 * different restaurant name, and expects another 15 days. Keying the
 * trial on the Owner account alone loses to that in about thirty
 * seconds, which is why TrialClaim records several independent signals
 * and a match on *any one* of them consumes the trial.
 *
 * None of this is fraud-proof, and it isn't trying to be. A determined
 * abuser with a second phone number and a second address will get a
 * second trial; catching that would need identity documents we have no
 * business collecting for a 5,000 DZD plan. What this does stop is the
 * ordinary case — the same restaurant, at the same number, signing up
 * again — at the cost of one phone field on the signup form.
 */
export interface BusinessSignal {
  type: BusinessSignalType;
  /** Normalized, comparable form. Never the raw user input. */
  value: string;
}

export interface BusinessIdentityInput {
  restaurantName: string;
  /** The restaurant's contact number, as typed. */
  phone?: string | null;
  address?: string | null;
  /** The Owner account's address, as typed. */
  ownerEmail?: string | null;
}

/**
 * Algerian mobile/landline numbers are written a dozen ways — "+213 555
 * 01 02 03", "00213555010203", "0555 01 02 03", "0555-010203" — and all
 * of them are the same number. Reducing to the trailing national digits
 * makes them collide, which is the entire point: a normalization an
 * abuser can defeat by adding a space is not a check.
 *
 * Nine digits because that is the Algerian national number length behind
 * the trunk '0' (five-five-five, then six). Numbers from elsewhere are
 * handled by the same rule rather than by a country-by-country table;
 * for a signal whose only job is equality it is enough that the same
 * input always reduces to the same output.
 *
 * Returns null for anything too short to be a real number, so a stray
 * "0" or "n/a" never becomes a claim that locks a digit out of the
 * trial for everyone else.
 */
export function normalizePhoneSignal(
  phone: string | null | undefined,
): string | null {
  if (!phone) {
    return null;
  }

  const digits = phone.replace(/\D/g, '');

  // Eight is the shortest plausible national number; below that this is
  // a typo or a placeholder, not a phone number.
  if (digits.length < 8) {
    return null;
  }

  return digits.slice(-9);
}

/**
 * The email, reduced so that the usual free variations of one mailbox
 * collide: case, dots in the local part, and everything after a '+'.
 * Gmail treats all three as the same address, and they are the cheapest
 * way to produce a "new" owner account.
 *
 * Applied to every provider, not only Gmail. Providers that genuinely
 * treat `a.b@` and `ab@` as different mailboxes exist, so this can in
 * principle merge two real strangers at the same domain — but the cost
 * of that (one legitimate business is asked to pay from day one, and can
 * be granted a trial by an admin) is far below the cost of the trial
 * being renewable with a dot.
 */
export function normalizeEmailSignal(
  email: string | null | undefined,
): string | null {
  if (!email) {
    return null;
  }

  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf('@');

  if (at <= 0 || at === trimmed.length - 1) {
    return null;
  }

  const local = trimmed.slice(0, at).split('+')[0].replace(/\./g, '');
  const domain = trimmed.slice(at + 1);

  return local && domain ? `${local}@${domain}` : null;
}

/**
 * "This restaurant, at this address" — the signal that catches a
 * re-registration where the phone number changed but the premises
 * didn't.
 *
 * Name alone is deliberately *not* a signal: "Le Gourmet" is a name
 * several unrelated restaurants in one city plausibly share, and
 * refusing the second one its trial because of the first would punish
 * an honest customer for someone else's choice of name. Paired with an
 * address it becomes specific enough to act on.
 *
 * Normalization folds accents, drops everything that isn't a letter or
 * digit, and collapses the rest — so "Café  L'Étoile, 12 Rue Didouche"
 * and "cafe letoile 12 rue didouche" are one business.
 */
export function normalizeNameAddressSignal(
  name: string | null | undefined,
  address: string | null | undefined,
): string | null {
  const normalizedName = normalizeText(name);
  const normalizedAddress = normalizeText(address);

  if (!normalizedName || !normalizedAddress) {
    return null;
  }

  return `${normalizedName}@${normalizedAddress}`;
}

function normalizeText(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  return (
    value
      .normalize('NFD')
      // Combining marks: é -> e, ç -> c. Arabic text is left as-is beyond
      // whitespace collapsing, which is correct — its letters carry no
      // Latin-style accents to fold.
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      // Apostrophes are dropped rather than turned into a separator:
      // they sit *inside* a word ("L'\u00c9toile"), and splitting there would
      // make the same restaurant fail to match itself depending on which
      // apostrophe character got typed. Everything else that isn't a
      // letter or a digit becomes one space, so "12, Rue" and "12 rue"
      // agree while "LeGourmet" and "Le Gourmet" stay distinct.
      .replace(/['\u2019]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  );
}

/**
 * Every signal a given business presents, skipping the ones it didn't
 * give us enough for. Order is stable so tests and audit rows read
 * consistently.
 */
export function businessSignalsOf(
  input: BusinessIdentityInput,
): BusinessSignal[] {
  const signals: BusinessSignal[] = [];

  const phone = normalizePhoneSignal(input.phone);
  if (phone) {
    signals.push({ type: BusinessSignalType.PHONE, value: phone });
  }

  const nameAddress = normalizeNameAddressSignal(
    input.restaurantName,
    input.address,
  );
  if (nameAddress) {
    signals.push({ type: BusinessSignalType.NAME_ADDRESS, value: nameAddress });
  }

  const email = normalizeEmailSignal(input.ownerEmail);
  if (email) {
    signals.push({ type: BusinessSignalType.OWNER_EMAIL, value: email });
  }

  return signals;
}
