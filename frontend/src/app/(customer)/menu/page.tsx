"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { SessionExpiredState } from "@/components/customer/session-expired";
import { cartApi } from "@/lib/api/cart";
import { ApiError } from "@/lib/api/client";
import { menuApi } from "@/lib/api/menu";
import { useAsync } from "@/lib/hooks/use-async";
import { useCustomer } from "@/lib/customer/customer-provider";
import { formatMoney } from "@/lib/format";

const SEARCH_DEBOUNCE_MS = 300;

export default function MenuPage() {
  const { restaurant, refreshCart } = useCustomer();
  const currency = restaurant?.currency ?? "USD";

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const id = setTimeout(
      () => setDebouncedSearch(searchInput),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [searchInput]);

  const fetchMenu = useCallback(
    () => menuApi.getMenu(debouncedSearch),
    [debouncedSearch],
  );
  const { data: categories, error, errorStatusCode, isLoading } =
    useAsync(fetchMenu);

  const [addingId, setAddingId] = useState<string | null>(null);

  async function handleAdd(menuItemId: string, name: string) {
    setAddingId(menuItemId);
    try {
      await cartApi.addItem(menuItemId);
      toast.success(`Added ${name} to cart`);
      refreshCart();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Couldn't add that item.",
      );
    } finally {
      setAddingId(null);
    }
  }

  if (errorStatusCode === 401) {
    return <SessionExpiredState />;
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Search the menu"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="py-16 text-center text-sm text-destructive">{error}</p>
      ) : categories && categories.length > 0 ? (
        <div className="flex flex-col gap-6">
          {categories.map((category) => (
            <section key={category.id} className="flex flex-col gap-3">
              <h2 className="font-heading text-base font-semibold">
                {category.name}
              </h2>
              <div className="flex flex-col gap-3">
                {category.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex gap-3 rounded-xl border p-3"
                  >
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- external, unpredictable-origin URLs; next/image would require configuring every possible remote host.
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="size-16 shrink-0 rounded-lg object-cover"
                      />
                    ) : null}
                    <div className="flex flex-1 flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium">{item.name}</p>
                        <p className="shrink-0 text-sm font-medium">
                          {formatMoney(item.price, currency)}
                        </p>
                      </div>
                      {item.description ? (
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {item.description}
                        </p>
                      ) : null}
                      <button
                        onClick={() => handleAdd(item.id, item.name)}
                        disabled={addingId === item.id}
                        className="mt-1 flex w-fit items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {addingId === item.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Plus className="size-3" />
                        )}
                        Add
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <p className="py-16 text-center text-sm text-muted-foreground">
          {debouncedSearch
            ? "No items match your search."
            : "The menu is empty right now."}
        </p>
      )}
    </div>
  );
}
