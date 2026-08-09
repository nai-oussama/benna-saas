"use client";

import { useCallback, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/staff/page-header";
import { restaurantsApi, type UpdateRestaurantInput } from "@/lib/api/restaurants";
import { ApiError } from "@/lib/api/client";
import type { Restaurant } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";

type FormState = {
  name: string;
  logoUrl: string;
  address: string;
  phone: string;
  themeColor: string;
  currency: string;
};

function toFormState(restaurant: Restaurant): FormState {
  return {
    name: restaurant.name,
    logoUrl: restaurant.logoUrl ?? "",
    address: restaurant.address ?? "",
    phone: restaurant.phone ?? "",
    themeColor: restaurant.themeColor ?? "",
    currency: restaurant.currency,
  };
}

export default function RestaurantSettingsPage() {
  const { user, token } = useAuth();
  const restaurantId = useStaffRestaurantId();
  const canEdit = user?.role === "OWNER" || user?.role === "SYSTEM_ADMIN";

  const fetchRestaurant = useCallback(
    () => restaurantsApi.get(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: restaurant, error, isLoading, refetch } = useAsync(fetchRestaurant);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Restaurant"
        description={
          canEdit
            ? "Edit your restaurant's public profile."
            : "Your restaurant's profile. Only an Owner can make changes."
        }
      />

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : restaurant ? (
        // Keyed by updatedAt: a fresh save/refetch intentionally remounts
        // the form so its local editable state re-syncs to the just-saved
        // server values, without needing an effect to copy props into state.
        <RestaurantForm
          key={restaurant.updatedAt}
          restaurant={restaurant}
          restaurantId={restaurantId}
          token={token as string}
          canEdit={canEdit}
          onSaved={refetch}
        />
      ) : null}
    </div>
  );
}

function RestaurantForm({
  restaurant,
  restaurantId,
  token,
  canEdit,
  onSaved,
}: {
  restaurant: Restaurant;
  restaurantId: string;
  token: string;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<FormState>(() => toFormState(restaurant));
  const [openingHoursText, setOpeningHoursText] = useState(() =>
    restaurant.openingHours
      ? JSON.stringify(restaurant.openingHours, null, 2)
      : "",
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    let openingHours: Record<string, unknown> | undefined;
    if (openingHoursText.trim()) {
      try {
        openingHours = JSON.parse(openingHoursText) as Record<string, unknown>;
      } catch {
        setFormError("Opening hours must be valid JSON.");
        return;
      }
    }

    const payload: UpdateRestaurantInput = {
      name: form.name,
      logoUrl: form.logoUrl || undefined,
      address: form.address || undefined,
      phone: form.phone || undefined,
      themeColor: form.themeColor || undefined,
      currency: form.currency,
      openingHours,
    };

    setIsSaving(true);
    try {
      await restaurantsApi.update(restaurantId, payload, token);
      toast.success("Restaurant profile updated");
      onSaved();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Failed to save changes.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Card>
      <CardContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">Name</Label>
            <Input
              id="name"
              required
              disabled={!canEdit}
              value={form.name}
              onChange={(e) => updateField("name", e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="phone">Phone</Label>
              <Input
                id="phone"
                disabled={!canEdit}
                value={form.phone}
                onChange={(e) => updateField("phone", e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="currency">Currency (ISO 4217)</Label>
              <Input
                id="currency"
                required
                maxLength={3}
                placeholder="USD"
                disabled={!canEdit}
                value={form.currency}
                onChange={(e) =>
                  updateField("currency", e.target.value.toUpperCase())
                }
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="address">Address</Label>
            <Input
              id="address"
              disabled={!canEdit}
              value={form.address}
              onChange={(e) => updateField("address", e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="logoUrl">Logo URL</Label>
              <Input
                id="logoUrl"
                type="url"
                disabled={!canEdit}
                value={form.logoUrl}
                onChange={(e) => updateField("logoUrl", e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="themeColor">Theme color</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="themeColor"
                  placeholder="#1A2B3C"
                  disabled={!canEdit}
                  value={form.themeColor}
                  onChange={(e) => updateField("themeColor", e.target.value)}
                />
                {/^#[0-9A-Fa-f]{6}$/.test(form.themeColor) ? (
                  <span
                    className="size-7 shrink-0 rounded-md border"
                    style={{ backgroundColor: form.themeColor }}
                  />
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="openingHours">Opening hours (JSON)</Label>
            <Textarea
              id="openingHours"
              rows={6}
              disabled={!canEdit}
              className="font-mono text-xs"
              placeholder={'{\n  "mon": "09:00-22:00"\n}'}
              value={openingHoursText}
              onChange={(e) => setOpeningHoursText(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Free-form JSON — displayed to customers as-is.
            </p>
          </div>

          {formError ? (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}

          {canEdit ? (
            <Button type="submit" disabled={isSaving} className="self-start">
              {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
              Save changes
            </Button>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
