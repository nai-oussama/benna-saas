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
import { DeliveryToggle } from "@/components/staff/delivery-toggle";
import { ImageUploadField } from "@/components/staff/image-upload-field";
import { PageHeader } from "@/components/staff/page-header";
import { FormSkeleton } from "@/components/shared/loading-skeletons";
import { restaurantsApi, type UpdateRestaurantInput } from "@/lib/api/restaurants";
import { ApiError } from "@/lib/api/client";
import type { Restaurant, StaffRole } from "@/lib/api/types";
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
  description: string;
  cuisine: string;
  coverImageUrl: string;
  latitude: string;
  longitude: string;
};

function toFormState(restaurant: Restaurant): FormState {
  return {
    name: restaurant.name,
    logoUrl: restaurant.logoUrl ?? "",
    address: restaurant.address ?? "",
    phone: restaurant.phone ?? "",
    themeColor: restaurant.themeColor ?? "",
    currency: restaurant.currency,
    description: restaurant.description ?? "",
    cuisine: restaurant.cuisine ?? "",
    coverImageUrl: restaurant.coverImageUrl ?? "",
    // Coordinates are held as strings while editing so a half-typed
    // "36." isn't coerced to a number (or to NaN) on every keystroke.
    latitude: restaurant.latitude?.toString() ?? "",
    longitude: restaurant.longitude?.toString() ?? "",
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
        <FormSkeleton />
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
          role={user?.role}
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
  role,
  onSaved,
}: {
  restaurant: Restaurant;
  restaurantId: string;
  token: string;
  canEdit: boolean;
  role: StaffRole | undefined;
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

    // A lone coordinate can't place the restaurant on the listing, and the
    // API rejects the pair as incomplete — so say that here rather than
    // letting it come back as a validation error.
    const latitude = form.latitude.trim();
    const longitude = form.longitude.trim();
    if (Boolean(latitude) !== Boolean(longitude)) {
      setFormError(
        "Enter both latitude and longitude, or leave both empty. Customers can only sort by distance when both are set.",
      );
      return;
    }
    if ((latitude && !Number.isFinite(Number(latitude))) ||
        (longitude && !Number.isFinite(Number(longitude)))) {
      setFormError("Latitude and longitude must be numbers, e.g. 36.7538 and 3.0588.");
      return;
    }

    const payload: UpdateRestaurantInput = {
      name: form.name,
      logoUrl: form.logoUrl || undefined,
      address: form.address || undefined,
      phone: form.phone || undefined,
      themeColor: form.themeColor || undefined,
      currency: form.currency,
      openingHours,
      description: form.description || undefined,
      cuisine: form.cuisine || undefined,
      coverImageUrl: form.coverImageUrl || undefined,
      latitude: latitude ? Number(latitude) : undefined,
      longitude: longitude ? Number(longitude) : undefined,
      // deliveryEnabled is deliberately absent: it has its own endpoint
      // and its own permission (see DeliveryToggle). Including it here
      // would make this Owner-only form a second writer of a field a
      // Manager is allowed to change.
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
                placeholder="DZD"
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
            <ImageUploadField
              label="Logo"
              value={form.logoUrl}
              onChange={(url) => updateField("logoUrl", url)}
              disabled={!canEdit}
              previewClassName="rounded-xl"
            />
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

          {/* Everything below drives the public, no-sign-in listing at
              /restaurants — separated so it's clear these are read by
              people who haven't walked in yet. */}
          <div className="flex flex-col gap-4 border-t pt-4">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-heading text-sm font-semibold">
                Public listing
              </h2>
              <p className="text-xs text-muted-foreground">
                How your restaurant appears to customers browsing the site
                before they scan a table.
              </p>
            </div>

            {/* The one control on this page a Manager can use, and the only
                one that changes what the listing *promises* rather than how
                it looks — so it leads the section and saves on its own.
                See DeliveryToggle. */}
            <DeliveryToggle
              restaurantId={restaurantId}
              token={token}
              role={role}
              initialEnabled={restaurant.deliveryEnabled}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cuisine">Cuisine</Label>
                <Input
                  id="cuisine"
                  maxLength={60}
                  placeholder="Neapolitan Pizza"
                  disabled={!canEdit}
                  value={form.cuisine}
                  onChange={(e) => updateField("cuisine", e.target.value)}
                />
              </div>
              <ImageUploadField
                label="Cover photo"
                value={form.coverImageUrl}
                onChange={(url) => updateField("coverImageUrl", url)}
                disabled={!canEdit}
                helpText="Wide shot of the room or a signature dish — it's the banner on your listing."
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="description">Short description</Label>
              <Textarea
                id="description"
                rows={3}
                maxLength={500}
                placeholder="Wood-fired pizza and a very short wine list."
                disabled={!canEdit}
                value={form.description}
                onChange={(e) => updateField("description", e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                One or two lines, shown on your listing card.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="latitude">Latitude</Label>
                <Input
                  id="latitude"
                  inputMode="decimal"
                  placeholder="36.7538"
                  disabled={!canEdit}
                  value={form.latitude}
                  onChange={(e) => updateField("latitude", e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="longitude">Longitude</Label>
                <Input
                  id="longitude"
                  inputMode="decimal"
                  placeholder="3.0588"
                  disabled={!canEdit}
                  value={form.longitude}
                  onChange={(e) => updateField("longitude", e.target.value)}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Set both to appear when customers sort restaurants by distance.
              Right-click your restaurant in any map app to copy them.
            </p>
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
