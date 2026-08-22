import { BusinessSignalType } from '@prisma/client';
import {
  businessSignalsOf,
  normalizeEmailSignal,
  normalizeNameAddressSignal,
  normalizePhoneSignal,
} from './business-identity.util';

describe('normalizePhoneSignal', () => {
  it('collapses every way one Algerian number gets written', () => {
    const written = [
      '+213 555 01 02 03',
      '00213555010203',
      '0555 01 02 03',
      '0555-01-02-03',
      '(0555) 010203',
    ];

    const normalized = written.map(normalizePhoneSignal);

    // The whole point: a check an abuser defeats by adding a space is
    // not a check.
    expect(new Set(normalized).size).toBe(1);
    expect(normalized[0]).toBe('555010203');
  });

  it('ignores input with no phone number in it', () => {
    expect(normalizePhoneSignal(null)).toBeNull();
    expect(normalizePhoneSignal('')).toBeNull();
    expect(normalizePhoneSignal('n/a')).toBeNull();
    // Too short to be real — must not become a claim that locks these
    // digits out of the trial for everyone else.
    expect(normalizePhoneSignal('0555')).toBeNull();
  });

  it('keeps genuinely different numbers apart', () => {
    expect(normalizePhoneSignal('0555010203')).not.toBe(
      normalizePhoneSignal('0555010204'),
    );
  });
});

describe('normalizeEmailSignal', () => {
  it('collapses the free variations of one mailbox', () => {
    const variations = [
      'Owner@Gmail.com',
      'owner@gmail.com',
      'o.w.n.e.r@gmail.com',
      'owner+trial2@gmail.com',
      '  owner@gmail.com  ',
    ];

    expect(new Set(variations.map(normalizeEmailSignal)).size).toBe(1);
  });

  it('keeps different mailboxes apart, including across domains', () => {
    expect(normalizeEmailSignal('owner@gmail.com')).not.toBe(
      normalizeEmailSignal('owner@outlook.com'),
    );
    expect(normalizeEmailSignal('owner@gmail.com')).not.toBe(
      normalizeEmailSignal('owner2@gmail.com'),
    );
  });

  it('rejects anything that is not an address', () => {
    expect(normalizeEmailSignal('not-an-email')).toBeNull();
    expect(normalizeEmailSignal('@gmail.com')).toBeNull();
    expect(normalizeEmailSignal('owner@')).toBeNull();
    expect(normalizeEmailSignal(null)).toBeNull();
  });
});

describe('normalizeNameAddressSignal', () => {
  it('folds accents, case and punctuation into one comparable value', () => {
    expect(
      normalizeNameAddressSignal("Café  L'Étoile", '12, Rue Didouche Mourad'),
    ).toBe(
      normalizeNameAddressSignal('cafe letoile', '12 rue didouche mourad'),
    );
  });

  it('needs both halves — a name alone is never a signal', () => {
    // Deliberate: several unrelated restaurants share a name, and
    // refusing the second one its trial would punish it for the first
    // one's choice.
    expect(normalizeNameAddressSignal('Le Gourmet', null)).toBeNull();
    expect(normalizeNameAddressSignal(null, '12 rue x')).toBeNull();
    expect(normalizeNameAddressSignal('Le Gourmet', '   ')).toBeNull();
  });

  it('keeps two restaurants of the same name at different addresses apart', () => {
    expect(normalizeNameAddressSignal('Le Gourmet', '12 rue A')).not.toBe(
      normalizeNameAddressSignal('Le Gourmet', '90 rue B'),
    );
  });
});

describe('businessSignalsOf', () => {
  it('returns every signal the business gave us', () => {
    const signals = businessSignalsOf({
      restaurantName: 'Chez Amine',
      phone: '+213 555 01 02 03',
      address: '12 Rue Didouche',
      ownerEmail: 'Amine@Gmail.com',
    });

    expect(signals.map((signal) => signal.type)).toEqual([
      BusinessSignalType.PHONE,
      BusinessSignalType.NAME_ADDRESS,
      BusinessSignalType.OWNER_EMAIL,
    ]);
  });

  it('skips the ones it does not have enough for', () => {
    const signals = businessSignalsOf({
      restaurantName: 'Chez Amine',
      phone: '0555010203',
      // No address, so no name+address signal; no owner email either
      // (the admin-provisioned path — see RestaurantsService.create).
    });

    expect(signals.map((signal) => signal.type)).toEqual([
      BusinessSignalType.PHONE,
    ]);
  });

  it('produces no signals at all when nothing identifying was given', () => {
    expect(businessSignalsOf({ restaurantName: 'Anonymous' })).toEqual([]);
  });
});
