"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Compass, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/i18n-provider";

/**
 * The landing page's one job, as one control: type a place or a kind of
 * food and land on results. It's a real form, so Enter submits and the
 * query survives as a shareable /restaurants?search=... URL rather than
 * living in memory.
 */
export function HeroSearch() {
  const router = useRouter();
  const t = useT();
  const [search, setSearch] = useState("");

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = search.trim();
    router.push(
      trimmed ? `/restaurants?search=${encodeURIComponent(trimmed)}` : "/restaurants",
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-xl flex-col gap-2.5 sm:flex-row"
    >
      <div className="relative flex-1">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t.public.heroSearch.aria}
          placeholder={t.public.heroSearch.placeholder}
          className="h-11 rounded-xl ps-10 text-base sm:text-sm"
        />
      </div>
      <div className="flex gap-2.5">
        <Button type="submit" size="lg" className="h-11 flex-1 rounded-xl px-5">
          {t.public.heroSearch.search}
        </Button>
        <Button
          nativeButton={false}
          render={<Link href="/restaurants?sort=nearest" />}
          variant="outline"
          size="lg"
          className="h-11 flex-1 rounded-xl px-4 whitespace-nowrap sm:flex-none"
        >
          <Compass aria-hidden />
          {t.public.heroSearch.nearMe}
        </Button>
      </div>
    </form>
  );
}
