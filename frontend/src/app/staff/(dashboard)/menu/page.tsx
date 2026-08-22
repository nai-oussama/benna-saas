"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Loader2, Pencil, Plus, Tags, Trash2, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmActionDialog } from "@/components/staff/confirm-action-dialog";
import { ImageUploadField } from "@/components/staff/image-upload-field";
import { PageHeader } from "@/components/staff/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { TableSkeleton } from "@/components/shared/loading-skeletons";
import { categoriesApi } from "@/lib/api/categories";
import { ApiError } from "@/lib/api/client";
import { menuItemsApi } from "@/lib/api/menu-items";
import { restaurantsApi } from "@/lib/api/restaurants";
import type { MenuItem } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { DEFAULT_CURRENCY, formatMoney } from "@/lib/format";

interface ItemFormState {
  name: string;
  description: string;
  price: string;
  imageUrl: string;
  available: boolean;
  categoryId: string;
}

function emptyForm(defaultCategoryId: string): ItemFormState {
  return {
    name: "",
    description: "",
    price: "",
    imageUrl: "",
    available: true,
    categoryId: defaultCategoryId,
  };
}

function toForm(item: MenuItem): ItemFormState {
  return {
    name: item.name,
    description: item.description ?? "",
    price: item.price,
    imageUrl: item.imageUrl ?? "",
    available: item.available,
    categoryId: item.categoryId,
  };
}

export default function MenuItemsPage() {
  const { token } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchItems = useCallback(
    () => menuItemsApi.list(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: items, error, isLoading, refetch } = useAsync(fetchItems);

  const fetchCategories = useCallback(
    () => categoriesApi.list(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: categories } = useAsync(fetchCategories);

  const fetchRestaurant = useCallback(
    () => restaurantsApi.get(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: restaurant } = useAsync(fetchRestaurant);
  const currency = restaurant?.currency ?? DEFAULT_CURRENCY;

  const categoryName = new Map((categories ?? []).map((c) => [c.id, c.name]));

  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [form, setForm] = useState<ItemFormState>(emptyForm(""));
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm(categories?.[0]?.id ?? ""));
    setFormError(null);
    setIsDialogOpen(true);
  }

  function openEdit(item: MenuItem) {
    setEditing(item);
    setForm(toForm(item));
    setFormError(null);
    setIsDialogOpen(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setFormError(null);

    const price = Number(form.price);
    if (!form.categoryId) {
      setFormError("Choose a category.");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setFormError("Enter a valid price.");
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        name: form.name,
        description: form.description || undefined,
        price,
        imageUrl: form.imageUrl || undefined,
        available: form.available,
        categoryId: form.categoryId,
      };

      if (editing) {
        await menuItemsApi.update(restaurantId, editing.id, payload, token);
        toast.success("Menu item updated");
      } else {
        await menuItemsApi.create(restaurantId, payload, token);
        toast.success("Menu item created");
      }
      setIsDialogOpen(false);
      refetch();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Failed to save menu item.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    try {
      await menuItemsApi.remove(restaurantId, id, token);
      toast.success("Menu item removed");
      refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to remove menu item.",
      );
    }
  }

  async function handleToggleAvailable(item: MenuItem) {
    if (!token) return;
    setTogglingId(item.id);
    try {
      await menuItemsApi.update(
        restaurantId,
        item.id,
        { available: !item.available },
        token,
      );
      refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to update item.",
      );
    } finally {
      setTogglingId(null);
    }
  }

  const hasCategories = (categories?.length ?? 0) > 0;

  return (
    <div>
      <PageHeader
        title="Menu Items"
        description="Manage what customers see on the menu, including price and availability."
        action={
          <Dialog
            open={isDialogOpen}
            onOpenChange={(open) => {
              setIsDialogOpen(open);
              if (!open) setEditing(null);
            }}
          >
            <DialogTrigger
              render={<Button onClick={openCreate} disabled={!hasCategories} />}
            >
              <Plus />
              Add item
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {editing ? "Edit menu item" : "Add menu item"}
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="item-name">Name</Label>
                  <Input
                    id="item-name"
                    required
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="item-description">Description</Label>
                  <Textarea
                    id="item-description"
                    rows={2}
                    value={form.description}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        description: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="item-price">Price ({currency})</Label>
                    <Input
                      id="item-price"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={form.price}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          price: e.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="item-category">Category</Label>
                    <Select
                      value={form.categoryId}
                      onValueChange={(value) =>
                        setForm((prev) => ({
                          ...prev,
                          categoryId: value as string,
                        }))
                      }
                    >
                      <SelectTrigger id="item-category" className="w-full">
                        <SelectValue placeholder="Choose category" />
                      </SelectTrigger>
                      <SelectContent>
                        {(categories ?? []).map((category) => (
                          <SelectItem key={category.id} value={category.id}>
                            {category.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <ImageUploadField
                  label="Photo"
                  value={form.imageUrl}
                  onChange={(url) =>
                    setForm((prev) => ({ ...prev, imageUrl: url }))
                  }
                  helpText="Shown on the customer menu and your public listing."
                />
                <div className="flex items-center justify-between rounded-lg border px-3 py-2">
                  <Label htmlFor="item-available" className="cursor-pointer">
                    Available for order
                  </Label>
                  <Switch
                    id="item-available"
                    checked={form.available}
                    onCheckedChange={(checked) =>
                      setForm((prev) => ({
                        ...prev,
                        available: checked,
                      }))
                    }
                  />
                </div>
                {formError ? (
                  <Alert variant="destructive">
                    <AlertDescription>{formError}</AlertDescription>
                  </Alert>
                ) : null}
                <DialogFooter>
                  <Button type="submit" disabled={isSaving}>
                    {isSaving ? <Loader2 className="animate-spin" /> : null}
                    {editing ? "Save changes" : "Add item"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      {!hasCategories && !isLoading ? (
        <Alert className="mb-4">
          <AlertDescription className="flex flex-wrap items-center gap-x-1.5">
            <span>Create a category first — menu items must belong to one.</span>
            <Link
              href="/staff/categories"
              className="font-medium underline underline-offset-3"
            >
              Go to Categories
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      {isLoading ? (
        <TableSkeleton columns={5} />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : items && items.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Available</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {categoryName.get(item.categoryId) ?? "—"}
                  </TableCell>
                  <TableCell>{formatMoney(item.price, currency)}</TableCell>
                  <TableCell>
                    <Switch
                      checked={item.available}
                      disabled={togglingId === item.id}
                      onCheckedChange={() => handleToggleAvailable(item)}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => openEdit(item)}
                      >
                        <Pencil />
                      </Button>
                      <ConfirmActionDialog
                        triggerContent={<Trash2 />}
                        title={`Remove "${item.name}"?`}
                        description="This removes it from the menu. Past orders that included it are unaffected."
                        confirmLabel="Remove"
                        onConfirm={() => handleDelete(item.id)}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={UtensilsCrossed}
          title="No menu items yet"
          description={
            hasCategories
              ? "Add your first dish — it'll show up on the customer menu straight away."
              : "Create a category first, then add the dishes that belong to it."
          }
          action={
            hasCategories ? (
              <Button onClick={openCreate}>
                <Plus />
                Add item
              </Button>
            ) : (
              <Button render={<Link href="/staff/categories" />}>
                <Tags />
                Create a category
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
