"use client";

import { useCallback, useState } from "react";
import { FolderTree, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmActionDialog } from "@/components/staff/confirm-action-dialog";
import { PageHeader } from "@/components/staff/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { TableSkeleton } from "@/components/shared/loading-skeletons";
import { categoriesApi } from "@/lib/api/categories";
import { ApiError } from "@/lib/api/client";
import type { Category } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";

interface CategoryFormState {
  name: string;
  displayOrder: string;
}

const EMPTY_FORM: CategoryFormState = { name: "", displayOrder: "" };

export default function CategoriesPage() {
  const { token } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchCategories = useCallback(
    () => categoriesApi.list(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: categories, error, isLoading, refetch } =
    useAsync(fetchCategories);

  const [editing, setEditing] = useState<Category | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [form, setForm] = useState<CategoryFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsDialogOpen(true);
  }

  function openEdit(category: Category) {
    setEditing(category);
    setForm({
      name: category.name,
      displayOrder: String(category.displayOrder),
    });
    setFormError(null);
    setIsDialogOpen(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setFormError(null);

    const displayOrder = form.displayOrder.trim()
      ? Number(form.displayOrder)
      : undefined;
    if (displayOrder !== undefined && !Number.isInteger(displayOrder)) {
      setFormError("Display order must be a whole number.");
      return;
    }

    setIsSaving(true);
    try {
      if (editing) {
        await categoriesApi.update(
          restaurantId,
          editing.id,
          { name: form.name, displayOrder },
          token,
        );
        toast.success("Category updated");
      } else {
        await categoriesApi.create(
          restaurantId,
          { name: form.name, displayOrder },
          token,
        );
        toast.success("Category created");
      }
      setIsDialogOpen(false);
      refetch();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Failed to save category.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    try {
      await categoriesApi.remove(restaurantId, id, token);
      toast.success("Category deleted");
      refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to delete category.",
      );
    }
  }

  return (
    <div>
      <PageHeader
        title="Categories"
        description="Group menu items and control the order they appear in for customers."
        action={
          <Dialog
            open={isDialogOpen}
            onOpenChange={(open) => {
              setIsDialogOpen(open);
              if (!open) setEditing(null);
            }}
          >
            <DialogTrigger render={<Button onClick={openCreate} />}>
              <Plus />
              Add category
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>
                  {editing ? "Edit category" : "Add category"}
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cat-name">Name</Label>
                  <Input
                    id="cat-name"
                    required
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cat-order">Display order</Label>
                  <Input
                    id="cat-order"
                    type="number"
                    placeholder="Defaults to the end of the list"
                    value={form.displayOrder}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        displayOrder: e.target.value,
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
                    {editing ? "Save changes" : "Add category"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      {isLoading ? (
        <TableSkeleton columns={3} />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : categories && categories.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Order</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...categories]
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map((category) => (
                  <TableRow key={category.id}>
                    <TableCell className="font-medium">
                      {category.name}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {category.displayOrder}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openEdit(category)}
                        >
                          <Pencil />
                        </Button>
                        <ConfirmActionDialog
                          triggerContent={<Trash2 />}
                          title={`Delete "${category.name}"?`}
                          description="Categories with menu items can't be deleted — move or delete the items first."
                          confirmLabel="Delete"
                          onConfirm={() => handleDelete(category.id)}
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
          icon={FolderTree}
          title="No categories yet"
          description="Categories group your menu items and set the order customers see them in."
          action={
            <Button onClick={openCreate}>
              <Plus />
              Add category
            </Button>
          }
        />
      )}
    </div>
  );
}
