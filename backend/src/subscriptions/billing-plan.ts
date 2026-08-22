import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentMethod, SubscriptionPlan } from '@prisma/client';
import { AppConfig } from '../config/configuration';

/**
 * The plan as the API describes it to an Owner: what it costs, what it
 * buys, and exactly where to send the money.
 *
 * Amounts are numbers here rather than strings because this is a price
 * list, not a ledger entry — no arithmetic is done on it client-side,
 * and 5000 has no fractional part to lose. Money that has actually
 * changed hands is a Prisma Decimal and is serialized as a string
 * everywhere it appears (see PaymentView).
 */
export interface PlanView {
  code: SubscriptionPlan;
  price: number;
  currency: string;
  periodMonths: number;
  trialDays: number;
  method: PaymentMethod;
  /**
   * The official instructions, configured by the platform operator.
   * Shown verbatim — this is a manual transfer, so these strings are
   * the only thing standing between an Owner and paying the wrong
   * account.
   */
  instructions: {
    accountName: string;
    accountNumber: string;
    notes: string | null;
    supportContact: string | null;
  };
}

/**
 * One place that knows what PRO costs.
 *
 * Every price the system uses comes from here and from nowhere else —
 * in particular, never from a request body. A client submitting a
 * payment sends a receipt and (optionally) a reference number; the
 * amount recorded against it is read from this service on the server
 * (see PaymentsService.submit), so "pay 1 DZD for a month" is not a
 * request an attacker can express, let alone make us record.
 */
@Injectable()
export class BillingPlanService {
  readonly trialDays: number;
  readonly monthlyPrice: number;
  readonly currency: string;
  readonly periodMonths: number;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    this.trialDays = configService.get('billing.trialDays', { infer: true });
    this.monthlyPrice = configService.get('billing.monthlyPrice', {
      infer: true,
    });
    this.currency = configService.get('billing.currency', { infer: true });
    this.periodMonths = configService.get('billing.periodMonths', {
      infer: true,
    });
  }

  /** What one payment buys, priced now. */
  get amountDue(): number {
    return this.monthlyPrice * this.periodMonths;
  }

  view(): PlanView {
    const edahabia = this.configService.get('billing.edahabia', {
      infer: true,
    });

    return {
      code: SubscriptionPlan.PRO,
      price: this.monthlyPrice,
      currency: this.currency,
      periodMonths: this.periodMonths,
      trialDays: this.trialDays,
      method: PaymentMethod.EDAHABIA,
      instructions: {
        accountName: edahabia.accountName,
        accountNumber: edahabia.accountNumber,
        notes: edahabia.instructions ?? null,
        supportContact: edahabia.supportContact ?? null,
      },
    };
  }
}
