"use client";

import { useCallback, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StarRatingDisplay, StarRatingInput } from "@/components/shared/star-rating";
import { ApiError } from "@/lib/api/client";
import { customerReviewsApi } from "@/lib/api/customer-reviews";
import { useAsync } from "@/lib/hooks/use-async";

export function OrderReviewSection({ orderId }: { orderId: string }) {
  const fetchReview = useCallback(
    () => customerReviewsApi.findMine(orderId),
    [orderId],
  );
  const { data: review, isLoading, refetch } = useAsync(fetchReview);

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (rating === 0) {
      setError("Choose a star rating.");
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      await customerReviewsApi.create(orderId, rating, comment || undefined);
      toast.success("Thanks for your feedback!");
      refetch();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Couldn't submit your review.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="flex justify-center rounded-xl border py-8"
      >
        <span className="sr-only">Loading your review</span>
        <Loader2 aria-hidden className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (review) {
    return (
      <div className="rounded-xl border bg-muted/30 p-4">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="size-4 text-primary" />
          <p className="text-sm font-medium">Thanks for your review</p>
        </div>
        <div className="mt-2">
          <StarRatingDisplay rating={review.rating} />
        </div>
        {review.comment ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {review.comment}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <div>
        <p className="font-heading text-sm font-semibold">
          How was everything?
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Your feedback goes straight to the restaurant.
        </p>
      </div>
      <StarRatingInput value={rating} onChange={setRating} />
      <Textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder="Add a comment (optional)"
        aria-label="Review comment"
        rows={2}
      />
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" size="lg" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="animate-spin" /> : null}
        Submit review
      </Button>
    </form>
  );
}
