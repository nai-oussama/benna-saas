"use client";

import { useCallback } from "react";
import { MessageSquare, Star } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { BarList } from "@/components/staff/bar-list";
import { PageHeader } from "@/components/staff/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/loading-skeletons";
import { StarRatingDisplay } from "@/components/shared/star-rating";
import { staffReviewsApi } from "@/lib/api/staff-reviews";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { formatDateTime } from "@/lib/format";

const RATING_VALUES = [5, 4, 3, 2, 1];

export default function StaffReviewsPage() {
  const { token } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchReviews = useCallback(
    () => staffReviewsApi.list(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: reviews, error, isLoading } = useAsync(fetchReviews);

  const count = reviews?.length ?? 0;
  const average =
    reviews && count > 0
      ? reviews.reduce((sum, review) => sum + review.rating, 0) / count
      : null;

  // Every rating bucket is listed even at zero — a missing "1 star" row
  // would otherwise read as "no data" rather than "nobody rated us 1".
  const distribution = RATING_VALUES.map((rating) => ({
    id: String(rating),
    label: `${rating} star${rating === 1 ? "" : "s"}`,
    value: (reviews ?? []).filter((review) => review.rating === rating).length,
  }));

  return (
    <div>
      <PageHeader
        title="Reviews"
        description="Customer feedback left after paid orders."
      />

      {isLoading ? (
        <ListSkeleton count={5} />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : count > 0 ? (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,18rem)_1fr]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Star className="size-4 text-brand-yellow" />
                  Overall rating
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <p className="font-heading text-4xl leading-none font-semibold tabular-nums">
                  {average?.toFixed(1)}
                  <span className="ml-1 text-lg font-normal text-muted-foreground">
                    / 5
                  </span>
                </p>
                <StarRatingDisplay rating={Math.round(average ?? 0)} />
                <p className="text-sm text-muted-foreground">
                  Across {count} review{count === 1 ? "" : "s"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Rating breakdown</CardTitle>
                <CardDescription>
                  How many reviews landed at each star rating.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <BarList
                  data={distribution}
                  valueSuffix="reviews"
                  emptyMessage="No reviews yet."
                />
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="font-heading text-base font-semibold">
              All feedback
            </h2>
            {reviews?.map((review) => (
              <Card key={review.id}>
                <CardContent className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StarRatingDisplay rating={review.rating} />
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(review.createdAt)}
                    </span>
                  </div>
                  {review.comment ? (
                    <p className="text-sm">{review.comment}</p>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">
                      No comment left.
                    </p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : (
        <EmptyState
          icon={MessageSquare}
          title="No reviews yet"
          description="Once customers pay for an order they can leave a rating, and it'll show up here."
        />
      )}
    </div>
  );
}
