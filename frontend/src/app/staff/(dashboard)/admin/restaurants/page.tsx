"use client";

import { useCallback, useState } from "react";
import { Loader2, Plus, Search, Store, Trash2 } from "lucide-react";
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
import { ApiError } from "@/lib/api/client";
import { restaurantsApi } from "@/lib/api/restaurants";
import { useAuth } from "@/lib/auth/auth-context";
import { RoleGate } from "@/lib/auth/require-auth";
import { useAsync } from "@/lib/hooks/use-async";

function AdminRestaurantsContent() {
  const { token } = useAuth();
  const fetchRestaurants = useCallback(
    () => restaurantsApi.list(token as string),
    [token],
  );
  const { data: restaurants, error, isLoading, refetch } =
    useAsync(fetchRestaurants);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  // Name, address and currency — what an administrator has to hand when
  // somebody says "the place on Didouche". Filtered client-side over the
  // list already loaded: no new endpoint, no round trip per keystroke,
  // and the right trade until this list runs to thousands.
  const search = query.trim().toLowerCase();
  const visible = (restaurants ?? []).filter((restaurant) =>
    search
      ? restaurant.name.toLowerCase().includes(search) ||
        (restaurant.address ?? "").toLowerCase().includes(search) ||
        restaurant.currency.toLowerCase().includes(search)
      : true,
  );

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setFormError(null);
    setIsSaving(true);
    try {
      await restaurantsApi.create({ name, currency }, token);
      toast.success("Restaurant created");
      setIsCreateOpen(false);
      setName("");
      setCurrency("USD");
      refetch();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Failed to create restaurant.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    setDeletingId(id);
    try {
      await restaurantsApi.remove(id, token);
      toast.success("Restaurant deleted");
      refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to delete restaurant.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="All Restaurants"
        description="Platform-wide restaurant provisioning."
        action={
          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
            <DialogTrigger render={<Button />}>
              <Plus />
              New restaurant
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New restaurant</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="new-name">Name</Label>
                  <Input
                    id="new-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="new-currency">Currency (ISO 4217)</Label>
                  <Input
                    id="new-currency"
                    required
                    maxLength={3}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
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
                    Create
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      {!isLoading && !error && (restaurants ?? []).length > 0 ? (
        <div className="mb-4 flex flex-col gap-1.5">
          <Label htmlFor="restaurant-search" className="sr-only">
            Search restaurants
          </Label>
          <div className="relative max-w-sm">
            <Search
              aria-hidden
              className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground"
            />
            <Input
              id="restaurant-search"
              type="search"
              className="ps-9"
              placeholder="Search by name, address or currency…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <TableSkeleton columns={4} />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : restaurants && restaurants.length > 0 ? (
        visible.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No restaurant matches that search"
            description={`Nothing matches “${query.trim()}”. Clear the search to see all ${restaurants.length} restaurants.`}
          />
        ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Currency</TableHead>
                <TableHead>Address</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((restaurant) => (
                <TableRow key={restaurant.id}>
                  <TableCell className="font-medium">
                    {restaurant.name}
                  </TableCell>
                  <TableCell>{restaurant.currency}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {restaurant.address ?? "—"}
                  </TableCell>
                  <TableCell>
                    <ConfirmActionDialog
                      triggerContent={
                        deletingId === restaurant.id ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Trash2 />
                        )
                      }
                      title="Delete this restaurant?"
                      description={`This permanently removes "${restaurant.name}" and all of its tables, menu, and orders. This can't be undone.`}
                      confirmLabel="Delete"
                      onConfirm={() => handleDelete(restaurant.id)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        )
      ) : (
        <EmptyState
          icon={Store}
          title="No restaurants yet"
          description="Create the first tenant — its Owner can then set up tables, menu, and staff."
          action={
            <Button onClick={() => setIsCreateOpen(true)}>
              <Plus />
              New restaurant
            </Button>
          }
        />
      )}
    </div>
  );
}

export default function AdminRestaurantsPage() {
  return (
    <RoleGate roles={["SYSTEM_ADMIN"]}>
      <AdminRestaurantsContent />
    </RoleGate>
  );
}
