import { UtensilsCrossed } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { BrowseRestaurantsLink } from "@/components/staff/browse-restaurants-link";

/**
 * The centred, single-card frame the unauthenticated staff pages share —
 * forgot password, reset password, email verification. Sign-in and
 * sign-up still inline their own copy of this markup; they're the two
 * that predate it and have enough going on inside the card that the
 * refactor isn't worth the churn.
 */
export function AuthPageShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 items-center justify-center bg-muted/30 px-4 py-16">
      <div className="flex w-full max-w-sm flex-col items-center">
        <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
          <UtensilsCrossed className="size-6" />
        </div>
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="text-lg">{title}</CardTitle>
            {description ? (
              <CardDescription>{description}</CardDescription>
            ) : null}
          </CardHeader>
          <CardContent>{children}</CardContent>
        </Card>
        <BrowseRestaurantsLink />
      </div>
    </div>
  );
}
