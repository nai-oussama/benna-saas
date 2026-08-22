"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Search, SearchX, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { MenuSkeleton } from "@/components/shared/loading-skeletons";
import { ItemDetailDialog } from "@/components/customer/item-detail-dialog";
import { SessionExpiredState } from "@/components/customer/session-expired";
import { cartApi } from "@/lib/api/cart";
import { ApiError } from "@/lib/api/client";
import { menuApi } from "@/lib/api/menu";
import type { PublicMenuItem } from "@/lib/api/types";
import { useAsync } from "@/lib/hooks/use-async";
import { useCustomer } from "@/lib/customer/customer-provider";
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { DEFAULT_CURRENCY } from "@/lib/format";

const SEARCH_DEBOUNCE_MS = 300;

export default function MenuPage() {
  const { restaurant, refreshCart } = useCustomer();
  const t = useT();
  const format = useFormatters();
  const currency = restaurant?.currency ?? DEFAULT_CURRENCY;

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
  const [detailItem, setDetailItem] = useState<PublicMenuItem | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  async function handleQuickAdd(
    event: React.MouseEvent,
    menuItemId: string,
    name: string,
  ) {
    event.stopPropagation();
    setAddingId(menuItemId);
    try {
      await cartApi.addItem(menuItemId);
      toast.success(t.customer.menu.added(name));
      refreshCart();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : t.customer.menu.addFailed,
      );
    } finally {
      setAddingId(null);
    }
  }

  function openDetail(item: PublicMenuItem) {
    setDetailItem(item);
    setIsDetailOpen(true);
  }

  if (errorStatusCode === 401) {
    return <SessionExpiredState />;
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="ps-9"
          placeholder={t.customer.menu.searchPlaceholder}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </div>

      {isLoading ? (
        <MenuSkeleton />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : categories && categories.length > 0 ? (
        <>
          {!debouncedSearch && categories.length > 1 ? (
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {categories.map((category) => (
                <a
                  key={category.id}
                  href={`#category-${category.id}`}
                  className="shrink-0 rounded-full border bg-card px-3 py-1.5 text-xs font-medium whitespace-nowrap hover:bg-muted"
                >
                  {category.name}
                </a>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-6">
            {categories.map((category) => (
              <section
                key={category.id}
                id={`category-${category.id}`}
                className="flex flex-col gap-3 scroll-mt-16"
              >
                <h2 className="font-heading text-base font-semibold">
                  {category.name}
                </h2>
                <div className="flex flex-col gap-3">
                  {category.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex gap-3 rounded-xl border bg-card p-3"
                    >
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- external, unpredictable-origin URLs; next/image would require configuring every possible remote host.
                        <img
                          src={item.imageUrl}
                          alt=""
                          className="size-16 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">
                          {t.customer.menu.noPhoto}
                        </div>
                      )}
                      <div className="flex flex-1 flex-col gap-1">
                        <button
                          type="button"
                          onClick={() => openDetail(item)}
                          className="rounded-md text-start transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-sm font-medium">
                              {item.name}
                            </span>
                            <span className="shrink-0 text-sm font-medium">
                              {format.money(item.price, currency)}
                            </span>
                          </span>
                          {item.description ? (
                            <span className="line-clamp-2 block text-xs text-muted-foreground">
                              {item.description}
                            </span>
                          ) : null}
                        </button>
                        <button
                          type="button"
                          aria-label={t.customer.menu.addAria(item.name)}
                          disabled={addingId === item.id}
                          onClick={(e) => handleQuickAdd(e, item.id, item.name)}
                          className="mt-1 flex w-fit items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-50"
                        >
                          {addingId === item.id ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Plus className="size-3" />
                          )}
                          {t.customer.menu.add}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      ) : (
        <EmptyState
          icon={debouncedSearch ? SearchX : UtensilsCrossed}
          title={
            debouncedSearch
              ? t.customer.menu.noMatches
              : t.customer.menu.comingSoon
          }
          description={
            debouncedSearch
              ? t.customer.menu.noMatchesDescription(debouncedSearch)
              : t.customer.menu.comingSoonDescription
          }
          action={
            debouncedSearch ? (
              <Button variant="outline" onClick={() => setSearchInput("")}>
                {t.customer.menu.clearSearch}
              </Button>
            ) : null
          }
        />
      )}

      <ItemDetailDialog
        item={detailItem}
        currency={currency}
        open={isDetailOpen}
        onOpenChange={setIsDetailOpen}
        onAdded={refreshCart}
      />
    </div>
  );
}
