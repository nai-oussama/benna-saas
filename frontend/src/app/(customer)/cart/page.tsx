"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/shared/empty-state";
import { SessionExpiredState } from "@/components/customer/session-expired";
import { cartApi } from "@/lib/api/cart";
import { ApiError } from "@/lib/api/client";
import { customerOrdersApi } from "@/lib/api/customer-orders";
import type { CartItemView } from "@/lib/api/types";
import { useCustomer } from "@/lib/customer/customer-provider";
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { DEFAULT_CURRENCY } from "@/lib/format";

export default function CartPage() {
  const router = useRouter();
  const { restaurant, cart, isCartLoading, isCartSessionExpired, refreshCart } =
    useCustomer();
  const t = useT();
  const format = useFormatters();
  const currency = restaurant?.currency ?? DEFAULT_CURRENCY;

  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);

  async function updateQuantity(item: CartItemView, quantity: number) {
    setBusyItemId(item.id);
    try {
      await cartApi.updateItem(item.id, { quantity });
      refreshCart();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : t.customer.cart.updateFailed,
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function updateNotes(item: CartItemView, notes: string) {
    if (notes === (item.notes ?? "")) return;
    try {
      await cartApi.updateItem(item.id, { notes });
      refreshCart();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : t.customer.cart.noteFailed,
      );
    }
  }

  async function removeItem(item: CartItemView) {
    setBusyItemId(item.id);
    try {
      await cartApi.removeItem(item.id);
      toast.success(t.customer.cart.removed(item.name));
      refreshCart();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : t.customer.cart.removeFailed,
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function handlePlaceOrder() {
    setIsPlacingOrder(true);
    try {
      const order = await customerOrdersApi.create();
      refreshCart();
      router.push(`/orders/${order.id}`);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : t.customer.cart.orderFailed,
      );
    } finally {
      setIsPlacingOrder(false);
    }
  }

  if (isCartSessionExpired) {
    return <SessionExpiredState />;
  }

  if (isCartLoading && !cart) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <EmptyState
          icon={ShoppingBag}
          title={t.customer.cart.empty}
          description={t.customer.cart.emptyDescription}
          className="w-full"
          action={
            <Button nativeButton={false} render={<Link href="/menu" />}>
              {t.customer.cart.browseMenu}
            </Button>
          }
        />
      </div>
    );
  }

  const hasUnavailableItems = cart.items.some((item) => !item.available);

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 pb-28">
      <div className="flex flex-col gap-3">
        {cart.items.map((item) => (
          <div key={item.id} className="rounded-xl border p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {item.name}
                  {!item.available ? (
                    <span className="ms-2 text-xs font-normal text-destructive">
                      {t.customer.cart.noLongerAvailable}
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.customer.cart.each(format.money(item.price, currency))}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={busyItemId === item.id}
                onClick={() => removeItem(item)}
              >
                <Trash2 />
              </Button>
            </div>

            <div className="mt-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon-xs"
                  disabled={busyItemId === item.id || item.quantity <= 1}
                  onClick={() => updateQuantity(item, item.quantity - 1)}
                >
                  <Minus />
                </Button>
                <span className="w-5 text-center text-sm">
                  {item.quantity}
                </span>
                <Button
                  variant="outline"
                  size="icon-xs"
                  disabled={busyItemId === item.id}
                  onClick={() => updateQuantity(item, item.quantity + 1)}
                >
                  <Plus />
                </Button>
              </div>
              <p className="text-sm font-medium">
                {format.money(item.lineTotal, currency)}
              </p>
            </div>

            <Textarea
              defaultValue={item.notes ?? ""}
              placeholder={t.customer.cart.notePlaceholder}
              rows={1}
              className="mt-2 min-h-8 text-xs"
              onBlur={(e) => updateNotes(item, e.target.value)}
            />
          </div>
        ))}
      </div>

      <div className="fixed inset-x-0 bottom-0 mx-auto w-full max-w-2xl border-t bg-background p-4">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {t.customer.cart.itemCount(cart.itemCount)}
          </span>
          <span className="font-heading text-base font-semibold">
            {format.money(cart.totalPrice, currency)}
          </span>
        </div>
        {hasUnavailableItems ? (
          <p className="mb-2 text-xs text-destructive">
            {t.customer.cart.removeUnavailable}
          </p>
        ) : null}
        <Button
          className="w-full"
          size="lg"
          disabled={isPlacingOrder || hasUnavailableItems}
          onClick={handlePlaceOrder}
        >
          {isPlacingOrder ? <Loader2 className="animate-spin" /> : null}
          {t.customer.cart.placeOrder}
        </Button>
      </div>
    </div>
  );
}
