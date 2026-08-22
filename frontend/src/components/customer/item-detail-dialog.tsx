"use client";

import { useState } from "react";
import { Loader2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cartApi } from "@/lib/api/cart";
import { ApiError } from "@/lib/api/client";
import type { PublicMenuItem } from "@/lib/api/types";
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";

/**
 * Inner form, deliberately split out so the parent can remount it with
 * `key={item.id}`: quantity/notes then reset to their initial values for
 * free whenever a different item is opened, with no reset-on-prop-change
 * effect (which would cascade an extra render).
 */
function ItemDetailForm({
  item,
  currency,
  onAdded,
  onClose,
}: {
  item: PublicMenuItem;
  currency: string;
  onAdded: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [isAdding, setIsAdding] = useState(false);

  const lineTotal = (Number(item.price) * quantity).toFixed(2);

  async function handleAdd() {
    setIsAdding(true);
    try {
      await cartApi.addItem(item.id, quantity, notes || undefined);
      toast.success(t.customer.itemDetail.added(quantity, item.name));
      onAdded();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : t.customer.menu.addFailed,
      );
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <>
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- external, unpredictable-origin URLs; next/image would require configuring every possible remote host.
        <img
          src={item.imageUrl}
          alt=""
          className="-mx-4 -mt-4 h-44 w-[calc(100%+2rem)] rounded-t-xl object-cover"
        />
      ) : null}

      <DialogHeader className={item.imageUrl ? "mt-1" : undefined}>
        <DialogTitle className="text-lg">{item.name}</DialogTitle>
      </DialogHeader>

      <p className="font-heading text-base font-semibold text-primary">
        {format.money(item.price, currency)}
      </p>

      {item.description ? (
        <p className="text-sm text-muted-foreground">{item.description}</p>
      ) : null}

      <div className="flex items-center gap-3">
        <span className="text-sm font-medium">
          {t.customer.itemDetail.quantity}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t.customer.itemDetail.decrease}
            disabled={quantity <= 1}
            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
          >
            <Minus />
          </Button>
          <span aria-live="polite" className="w-6 text-center text-sm">
            {quantity}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t.customer.itemDetail.increase}
            disabled={quantity >= 99}
            onClick={() => setQuantity((q) => Math.min(99, q + 1))}
          >
            <Plus />
          </Button>
        </div>
      </div>

      <Textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder={t.customer.itemDetail.notePlaceholder}
        rows={2}
      />

      <DialogFooter>
        <Button
          className="w-full"
          size="lg"
          disabled={isAdding}
          onClick={handleAdd}
        >
          {isAdding ? (
            <Loader2 className="animate-spin" />
          ) : (
            t.customer.itemDetail.addToCart(format.money(lineTotal, currency))
          )}
        </Button>
      </DialogFooter>
    </>
  );
}

export function ItemDetailDialog({
  item,
  currency,
  open,
  onOpenChange,
  onAdded,
}: {
  item: PublicMenuItem | null;
  currency: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {item ? (
          <ItemDetailForm
            key={item.id}
            item={item}
            currency={currency}
            onAdded={onAdded}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
