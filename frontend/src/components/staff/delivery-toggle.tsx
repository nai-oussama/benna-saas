"use client";

import { useState } from "react";
import { Bike, Loader2, Store } from "lucide-react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ApiError } from "@/lib/api/client";
import { restaurantsApi } from "@/lib/api/restaurants";
import type { StaffRole } from "@/lib/api/types";

/** Flipping delivery on or off is a shift-level operational call — the
 * kitchen is swamped, the driver went home — so a Manager can make it
 * even though the rest of the restaurant profile is Owner-only. The API
 * enforces the same split on its own narrow endpoint. */
const CAN_TOGGLE_DELIVERY: StaffRole[] = ["MANAGER", "OWNER", "SYSTEM_ADMIN"];

/**
 * Saves the moment it's switched, rather than waiting for the form's Save
 * button. Two reasons: it's the one control on the page a Manager can use
 * (the Save button submits Owner-only fields alongside it), and "we've
 * stopped taking delivery orders" is something you want to take effect
 * now, not after remembering to scroll down and save.
 */
export function DeliveryToggle({
  restaurantId,
  token,
  role,
  initialEnabled,
  onChanged,
}: {
  restaurantId: string;
  token: string;
  role: StaffRole | undefined;
  initialEnabled: boolean;
  onChanged?: (enabled: boolean) => void;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [isSaving, setIsSaving] = useState(false);

  const canToggle = role !== undefined && CAN_TOGGLE_DELIVERY.includes(role);

  async function handleChange(checked: boolean) {
    // Optimistic: the switch answers immediately, and rolls back below if
    // the request fails, so a slow network doesn't look like a dead
    // control the user then clicks again.
    setEnabled(checked);
    setIsSaving(true);
    try {
      await restaurantsApi.setDeliveryEnabled(restaurantId, checked, token);
      toast.success(
        checked
          ? "Delivery orders are now open"
          : "Delivery orders are now closed",
      );
      onChanged?.(checked);
    } catch (err) {
      setEnabled(!checked);
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Failed to change the delivery setting.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-4">
        <Label
          htmlFor="deliveryEnabled"
          className="cursor-pointer flex-col items-start gap-1"
        >
          <span className="flex items-center gap-2 font-medium">
            {enabled ? (
              <Bike aria-hidden className="size-4 text-primary" />
            ) : (
              <Store aria-hidden className="size-4 text-muted-foreground" />
            )}
            {enabled ? "Taking delivery orders" : "Showcase only"}
            {isSaving ? (
              <Loader2
                aria-hidden
                className="size-3.5 animate-spin text-muted-foreground"
              />
            ) : null}
          </span>
        </Label>
        <Switch
          id="deliveryEnabled"
          disabled={!canToggle || isSaving}
          checked={enabled}
          onCheckedChange={handleChange}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {enabled
          ? "Browsers can add items from your menu and place a delivery order with their name, phone and address. It arrives in Orders and the Kitchen board like any other."
          : "Your menu, photos and ratings stay browsable, but nobody can place a delivery order. Turn this on to start taking them."}
      </p>
      <p className="text-xs text-muted-foreground">
        Saved as soon as you switch it — no need to press Save.
        {canToggle ? "" : " Only a Manager or Owner can change this."}
      </p>
    </div>
  );
}
