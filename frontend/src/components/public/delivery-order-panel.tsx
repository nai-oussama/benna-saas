"use client";

import { useCallback, useMemo, useState } from "react";
import { Bike, CheckCircle2, Loader2, Minus, Plus, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import { discoveryApi } from "@/lib/api/discovery";
import type { Order, PublicMenuItem } from "@/lib/api/types";
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";

export interface BasketLine {
  item: PublicMenuItem;
  quantity: number;
  notes: string;
}

const MAX_QUANTITY_PER_ITEM = 50;

/**
 * The delivery basket. Deliberately not the dine-in cart: that one lives
 * on the server, keyed to a QR-scan session, because a diner's order has
 * to survive a page reload and be visible to the kitchen before it's
 * placed. This one is a browser who may well never order — keeping it in
 * component state means no session, no cookie, and nothing written
 * server-side until they actually press Place order.
 */
export function useDeliveryBasket() {
  const [lines, setLines] = useState<BasketLine[]>([]);

  const add = useCallback((item: PublicMenuItem) => {
    setLines((previous) => {
      const existing = previous.find((line) => line.item.id === item.id);
      if (!existing) {
        return [...previous, { item, quantity: 1, notes: "" }];
      }
      return previous.map((line) =>
        line.item.id === item.id
          ? {
              ...line,
              quantity: Math.min(line.quantity + 1, MAX_QUANTITY_PER_ITEM),
            }
          : line,
      );
    });
  }, []);

  const setQuantity = useCallback((itemId: string, quantity: number) => {
    setLines((previous) =>
      // Dropping to zero removes the line — a "0 ×" row is a thing to
      // clean up later, not a state anyone means to be in.
      quantity <= 0
        ? previous.filter((line) => line.item.id !== itemId)
        : previous.map((line) =>
            line.item.id === itemId
              ? {
                  ...line,
                  quantity: Math.min(quantity, MAX_QUANTITY_PER_ITEM),
                }
              : line,
          ),
    );
  }, []);

  const setNotes = useCallback((itemId: string, notes: string) => {
    setLines((previous) =>
      previous.map((line) =>
        line.item.id === itemId ? { ...line, notes } : line,
      ),
    );
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const quantityOf = useCallback(
    (itemId: string) =>
      lines.find((line) => line.item.id === itemId)?.quantity ?? 0,
    [lines],
  );

  return { lines, add, setQuantity, setNotes, clear, quantityOf };
}

export type DeliveryBasket = ReturnType<typeof useDeliveryBasket>;

/**
 * Basket + checkout for a delivery order. The total shown here is a
 * courtesy figure computed from the same menu prices the visitor is
 * looking at — the order's real total is computed server-side from the
 * menu at creation time, and that one is authoritative.
 */
export function DeliveryOrderPanel({
  restaurantId,
  restaurantName,
  currency,
  basket,
}: {
  restaurantId: string;
  restaurantName: string;
  currency: string;
  basket: DeliveryBasket;
}) {
  const { lines, setQuantity, setNotes, clear } = basket;
  const t = useT();
  const format = useFormatters();

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPlacing, setIsPlacing] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);

  const estimatedTotal = useMemo(
    () =>
      lines
        .reduce((sum, line) => sum + Number(line.item.price) * line.quantity, 0)
        .toFixed(2),
    [lines],
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsPlacing(true);

    try {
      const order = await discoveryApi.placeDeliveryOrder(restaurantId, {
        items: lines.map((line) => ({
          menuItemId: line.item.id,
          quantity: line.quantity,
          notes: line.notes.trim() || undefined,
        })),
        customerName,
        customerPhone,
        deliveryAddress,
      });
      setPlacedOrder(order);
      clear();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t.public.delivery.failed,
      );
    } finally {
      setIsPlacing(false);
    }
  }

  if (placedOrder) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <CheckCircle2 aria-hidden className="size-4.5" />
        </div>
        <h2 className="font-heading text-base font-semibold">
          {t.public.delivery.placed}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t.public.delivery.willCall(restaurantName)}{" "}
          <span className="font-medium text-foreground" dir="ltr">
            {placedOrder.customerPhone}
          </span>{" "}
          {t.public.delivery.willCallSuffix}
        </p>
        <dl className="flex flex-col gap-1 rounded-lg bg-muted/60 p-3 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">
              {t.public.delivery.reference}
            </dt>
            {/* The first block of the UUID: enough for a human to read
                down the phone, and not a working id for anything. */}
            <dd className="font-mono text-xs" dir="ltr">
              {placedOrder.id.split("-")[0].toUpperCase()}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{t.common.total}</dt>
            <dd className="font-medium tabular-nums">
              {format.money(placedOrder.total, currency)}
            </dd>
          </div>
        </dl>
        <Button variant="outline" onClick={() => setPlacedOrder(null)}>
          {t.public.delivery.placeAnother}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
      <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Bike aria-hidden className="size-4.5" />
      </div>
      <h2 className="font-heading text-base font-semibold">
        {t.public.delivery.title}
      </h2>

      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t.public.delivery.emptyDescription}
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {lines.map((line) => (
              <li key={line.item.id} className="flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2 text-sm">
                  <span className="min-w-0 flex-1">{line.item.name}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {format.money(
                      (Number(line.item.price) * line.quantity).toFixed(2),
                      currency,
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    aria-label={t.public.delivery.removeOne(line.item.name)}
                    onClick={() =>
                      setQuantity(line.item.id, line.quantity - 1)
                    }
                  >
                    {line.quantity === 1 ? <Trash2 /> : <Minus />}
                  </Button>
                  <span
                    aria-label={t.public.delivery.quantityAria(
                      line.quantity,
                      line.item.name,
                    )}
                    className="min-w-6 text-center text-sm font-semibold tabular-nums"
                  >
                    {line.quantity}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    aria-label={t.public.delivery.addOne(line.item.name)}
                    disabled={line.quantity >= MAX_QUANTITY_PER_ITEM}
                    onClick={() =>
                      setQuantity(line.item.id, line.quantity + 1)
                    }
                  >
                    <Plus />
                  </Button>
                  <Input
                    value={line.notes}
                    onChange={(event) =>
                      setNotes(line.item.id, event.target.value)
                    }
                    maxLength={200}
                    aria-label={t.public.delivery.notesAria(line.item.name)}
                    placeholder={t.public.delivery.notesPlaceholder}
                    className="h-7 flex-1 text-xs"
                  />
                </div>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between border-t pt-3 text-sm font-medium">
            <span>{t.common.total}</span>
            <span className="tabular-nums">
              {format.money(estimatedTotal, currency)}
            </span>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="delivery-name">{t.public.delivery.yourName}</Label>
              <Input
                id="delivery-name"
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="delivery-phone">{t.public.delivery.phone}</Label>
              <Input
                id="delivery-phone"
                type="tel"
                required
                minLength={5}
                maxLength={30}
                autoComplete="tel"
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
                placeholder="+213 555 01 02 03"
                dir="ltr"
              />
              <p className="text-xs text-muted-foreground">
                {t.public.delivery.phoneHelp}
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="delivery-address">
                {t.public.delivery.address}
              </Label>
              <Input
                id="delivery-address"
                required
                minLength={5}
                maxLength={300}
                autoComplete="street-address"
                value={deliveryAddress}
                onChange={(event) => setDeliveryAddress(event.target.value)}
                placeholder={t.public.delivery.addressPlaceholder}
              />
            </div>

            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <Button type="submit" size="lg" disabled={isPlacing}>
              {isPlacing ? (
                <Loader2 className="animate-spin" />
              ) : (
                t.public.delivery.placeOrder(format.money(estimatedTotal, currency))
              )}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t.public.delivery.paymentNote}
            </p>
          </form>
        </>
      )}
    </div>
  );
}
