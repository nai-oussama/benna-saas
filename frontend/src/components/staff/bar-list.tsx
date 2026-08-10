import { cn } from "@/lib/utils";

export interface BarListDatum {
  id: string;
  label: string;
  value: number;
}

/**
 * Ranked horizontal bar chart for a single measure (e.g. units sold per
 * menu item).
 *
 * Deliberately one hue per chart, not a hue per bar: every bar encodes
 * the same measure, so magnitude is the job and colour carries no
 * identity — the item name does. Each row keeps its name and value as
 * real text, which is also what makes the lighter accent tone legible
 * without relying on the fill's contrast alone.
 */
export function BarList({
  data,
  accent = "primary",
  valueSuffix,
  emptyMessage,
}: {
  data: BarListDatum[];
  /** Which brand hue fills the bars — see chart tokens in globals.css. */
  accent?: "primary" | "amber";
  valueSuffix?: string;
  emptyMessage: string;
}) {
  if (data.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyMessage}</p>;
  }

  // Scale against the largest value in this chart so the top bar always
  // fills the track — these lists are read as a within-chart ranking,
  // not compared bar-for-bar against the neighbouring card.
  const max = Math.max(...data.map((datum) => datum.value), 1);

  return (
    <ol className="flex flex-col gap-3">
      {data.map((datum, index) => {
        const percent = Math.max((datum.value / max) * 100, 2);
        return (
          <li key={datum.id} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">
                <span className="mr-2 text-muted-foreground tabular-nums">
                  {index + 1}.
                </span>
                {datum.label}
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {datum.value.toLocaleString()}
                {valueSuffix ? (
                  <span className="ml-1 font-normal text-muted-foreground">
                    {valueSuffix}
                  </span>
                ) : null}
              </span>
            </div>
            {/* Track is one step off the surface; the fill is squared at
                the baseline and rounded only at the data end. */}
            <div className="h-2 w-full overflow-hidden rounded-l-[2px] bg-muted">
              <div
                className={cn(
                  "h-full rounded-r-[4px] transition-[width] duration-500 ease-out motion-reduce:transition-none",
                  accent === "primary" ? "bg-chart-1" : "bg-chart-2",
                )}
                style={{ width: `${percent}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
