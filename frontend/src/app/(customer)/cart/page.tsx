"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SessionExpiredState } from "@/components/customer/session-expired";
import { cartApi } from "@/lib/api/cart";
import { ApiError } from "@/lib/api/client";
import { customerOrdersApi } from "@/lib/api/customer-orders";
import type { CartItemView } from "@/lib/api/types";
import { useCustomer } from "@/lib/customer/customer-provider";
import { formatMoney } from "@/lib/format";

export default function CartPage() {
  const router = useRouter();
  const { restaurant, cart, isCartLoading, isCartSessionExpired, refreshCart } =
    useCustomer();
  const currency = restaurant?.currency ?? "USD";

  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);

  async function updateQuantity(item: CartItemView, quantity: number) {
    setBusyItemId(item.id);
    try {
      await cartApi.updateItem(item.id, { quantity });
      refreshCart();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Couldn't update that item.",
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
        err instanceof ApiError ? err.message : "Couldn't save that note.",
      );
    }
  }

  async function removeItem(item: CartItemView) {
    setBusyItemId(item.id);
    try {
      await cartApi.removeItem(item.id);
      toast.success(`Removed ${item.name}`);
      refreshCart();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Couldn't remove that item.",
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
        err instanceof ApiError ? err.message : "Couldn't place your order.",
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
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
        <ShoppingBag className="size-10 text-muted-foreground" />
        <div>
          <p className="font-medium">Your cart is empty</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add something from the menu to get started.
          </p>
        </div>
        <Button render={<Link href="/menu" />} className="mt-2">
          Browse menu
        </Button>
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
                    <span className="ml-2 text-xs font-normal text-destructive">
                      No longer available
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatMoney(item.price, currency)} each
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
                {formatMoney(item.lineTotal, currency)}
              </p>
            </div>

            <Textarea
              defaultValue={item.notes ?? ""}
              placeholder="Add a note (e.g. no onions)"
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
            {cart.itemCount} item{cart.itemCount === 1 ? "" : "s"}
          </span>
          <span className="font-heading text-base font-semibold">
            {formatMoney(cart.totalPrice, currency)}
          </span>
        </div>
        {hasUnavailableItems ? (
          <p className="mb-2 text-xs text-destructive">
            Remove unavailable items before placing your order.
          </p>
        ) : null}
        <Button
          className="w-full"
          size="lg"
          disabled={isPlacingOrder || hasUnavailableItems}
          onClick={handlePlaceOrder}
        >
          {isPlacingOrder ? <Loader2 className="animate-spin" /> : null}
          Place order
        </Button>
      </div>
    </div>
  );
}
