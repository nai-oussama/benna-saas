"use client";

import { useCallback } from "react";
import { Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/staff/page-header";
import { StarRatingDisplay } from "@/components/shared/star-rating";
import { staffReviewsApi } from "@/lib/api/staff-reviews";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { formatDateTime } from "@/lib/format";

export default function StaffReviewsPage() {
  const { token } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchReviews = useCallback(
    () => staffReviewsApi.list(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: reviews, error, isLoading } = useAsync(fetchReviews);

  const average =
    reviews && reviews.length > 0
      ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
      : null;

  return (
    <div>
      <PageHeader
        title="Reviews"
        description={
          average !== null
            ? `Average rating: ${average.toFixed(1)} / 5 across ${reviews?.length} review${reviews?.length === 1 ? "" : "s"}`
            : "Customer feedback left after paid orders."
        }
      />

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : reviews && reviews.length > 0 ? (
        <div className="flex flex-col gap-3">
          {reviews.map((review) => (
            <Card key={review.id}>
              <CardContent className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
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
      ) : (
        <p className="text-sm text-muted-foreground">No reviews yet.</p>
      )}
    </div>
  );
}
