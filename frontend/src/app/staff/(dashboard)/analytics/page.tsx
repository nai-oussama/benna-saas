"use client";

import { useCallback, useEffect } from "react";
import {
  CalendarDays,
  DollarSign,
  Receipt,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { BarList } from "@/components/staff/bar-list";
import { PageHeader } from "@/components/staff/page-header";
import { StatCard } from "@/components/staff/stat-card";
import {
  ChartCardSkeleton,
  StatCardsSkeleton,
} from "@/components/shared/loading-skeletons";
import { RoleGate } from "@/lib/auth/require-auth";
import { analyticsApi } from "@/lib/api/analytics";
import { restaurantsApi } from "@/lib/api/restaurants";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { DEFAULT_CURRENCY, formatMoney } from "@/lib/format";

const POLL_INTERVAL_MS = 30_000;

function AnalyticsContent() {
  const { token } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchDashboard = useCallback(
    () => analyticsApi.getDashboard(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: dashboard, error, isLoading, refetch } =
    useAsync(fetchDashboard);

  const fetchRestaurant = useCallback(
    () => restaurantsApi.get(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: restaurant } = useAsync(fetchRestaurant);
  const currency = restaurant?.currency ?? DEFAULT_CURRENCY;

  // Manager Dashboard is polling-only, not a live socket feed — see
  // "Realtime Updates (Scope Clarified)" in PROJECT_REQUIREMENTS.md.
  useEffect(() => {
    const interval = setInterval(refetch, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [refetch]);

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Today's and this month's performance."
        action={
          <Button variant="outline" size="sm" onClick={refetch}>
            <RefreshCw />
            Refresh
          </Button>
        }
      />

      {isLoading && !dashboard ? (
        <div className="flex flex-col gap-6">
          <StatCardsSkeleton />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCardSkeleton />
            <ChartCardSkeleton />
          </div>
        </div>
      ) : error && !dashboard ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : dashboard ? (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Today's revenue"
              value={formatMoney(dashboard.todaysRevenue, currency)}
              icon={DollarSign}
            />
            <StatCard
              label="Today's orders"
              value={String(dashboard.todaysOrdersCount)}
              icon={Receipt}
            />
            <StatCard
              label="Average order value"
              value={formatMoney(dashboard.averageOrderValue, currency)}
              icon={CalendarDays}
            />
            <StatCard
              label="Monthly revenue"
              value={formatMoney(dashboard.monthlyRevenue, currency)}
              icon={TrendingUp}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="size-4 text-chart-1" />
                  Best sellers this month
                </CardTitle>
                <CardDescription>
                  Units sold across paid orders, highest first.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <BarList
                  accent="primary"
                  valueSuffix="sold"
                  emptyMessage="No paid orders yet this month."
                  data={dashboard.bestSellingItems.map((item) => ({
                    id: item.menuItemId,
                    label: item.name,
                    value: item.quantitySold,
                  }))}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingDown className="size-4 text-chart-2" />
                  Worst sellers this month
                </CardTitle>
                <CardDescription>
                  Units sold across paid orders, lowest first.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <BarList
                  accent="amber"
                  valueSuffix="sold"
                  emptyMessage="No paid orders yet this month."
                  data={dashboard.worstSellingItems.map((item) => ({
                    id: item.menuItemId,
                    label: item.name,
                    value: item.quantitySold,
                  }))}
                />
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function AnalyticsPage() {
  return (
    <RoleGate roles={["MANAGER", "OWNER"]}>
      <AnalyticsContent />
    </RoleGate>
  );
}
