"use client";

import { useCallback, useState } from "react";
import { Eye, Loader2, Plus, Search, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/staff/page-header";
import { StaffAccountActions } from "@/components/staff/staff-account-actions";
import { EmptyState } from "@/components/shared/empty-state";
import { TableSkeleton } from "@/components/shared/loading-skeletons";
import { ApiError } from "@/lib/api/client";
import { restaurantsApi } from "@/lib/api/restaurants";
import { staffUsersApi } from "@/lib/api/staff-users";
import {
  MULTI_SEAT_ROLES,
  type AssignableStaffRole,
  type SafeUser,
} from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { RoleGate } from "@/lib/auth/require-auth";
import { formatDateTime, formatRole } from "@/lib/format";
import { useAsync } from "@/lib/hooks/use-async";
import { cn } from "@/lib/utils";

const MIN_PASSWORD_LENGTH = 8;

const EMPTY_FORM = {
  name: "",
  email: "",
  password: "",
  // Servers are the role a restaurant adds over and over, so the form
  // opens on the one that's almost always being filled in.
  role: "SERVER" as AssignableStaffRole,
};

/** Accounts a Manager may create — Owners may also create Managers. The
 * API enforces the same rule; this only keeps the form honest. */
const MANAGER_ASSIGNABLE: AssignableStaffRole[] = ["SERVER", "KITCHEN_STAFF"];
const OWNER_ASSIGNABLE: AssignableStaffRole[] = [
  "SERVER",
  "KITCHEN_STAFF",
  "MANAGER",
];

/**
 * The admin's way into a restaurant: a search box, not a dropdown.
 *
 * SYSTEM_ADMIN has no restaurantId of its own, so unlike every other
 * restaurant-scoped page it can't resolve "my restaurant" — it picks one
 * explicitly. A <Select> was fine while a dev database held four
 * restaurants and stops being fine at fifty: the one thing an
 * administrator actually does here is answer "show me *that* restaurant",
 * usually from a name or a phone number somebody has just read out.
 *
 * Filtering is client-side over the list the admin can already see. That
 * is the right trade at this size — the list is one request, already
 * loaded, and searching it needs no new endpoint, no pagination and no
 * round trip per keystroke. It becomes the wrong trade at a few thousand
 * restaurants, at which point this wants a server-side query.
 */
function RestaurantSearch({
  token,
  value,
  onChange,
}: {
  token: string;
  value: string | null;
  onChange: (id: string) => void;
}) {
  const fetchRestaurants = useCallback(
    () => restaurantsApi.list(token),
    [token],
  );
  const { data: restaurants, error, isLoading } = useAsync(fetchRestaurants);
  const [query, setQuery] = useState("");

  const trimmed = query.trim().toLowerCase();
  const matches = (restaurants ?? []).filter((restaurant) => {
    if (!trimmed) return true;
    // Name and phone, because those are what somebody reading off a
    // support ticket has in front of them.
    return (
      restaurant.name.toLowerCase().includes(trimmed) ||
      (restaurant.phone ?? "").toLowerCase().includes(trimmed)
    );
  });

  const selected = (restaurants ?? []).find(
    (restaurant) => restaurant.id === value,
  );

  if (isLoading) {
    return (
      <div className="mb-6 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading restaurants…
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive" className="mb-6">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="mb-6 rounded-xl border bg-card p-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="restaurant-search">Find a restaurant</Label>
        <div className="relative max-w-sm">
          <Search
            aria-hidden
            className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground"
          />
          <Input
            id="restaurant-search"
            type="search"
            className="ps-9"
            placeholder="Search by name or phone…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {selected
            ? `Viewing ${selected.name}.`
            : "Pick a restaurant to see its staff accounts."}
        </p>
      </div>

      {matches.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No restaurant matches “{query.trim()}”.
        </p>
      ) : (
        <div className="mt-3 flex max-h-56 flex-col gap-1 overflow-y-auto">
          {matches.map((restaurant) => {
            const isSelected = restaurant.id === value;
            return (
              <button
                key={restaurant.id}
                type="button"
                onClick={() => onChange(restaurant.id)}
                aria-pressed={isSelected}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-sm transition-colors",
                  isSelected
                    ? "bg-primary/10 text-foreground ring-1 ring-primary/30"
                    : "hover:bg-muted",
                )}
              >
                <span className="min-w-0 truncate font-medium">
                  {restaurant.name}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {restaurant.phone ?? "—"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StaffAccountsTable({
  restaurantId,
  token,
  currentUser,
  assignableRoles,
  readOnly = false,
}: {
  restaurantId: string;
  token: string;
  currentUser: SafeUser;
  assignableRoles: AssignableStaffRole[];
  /** View without acting — the platform admin's whole relationship with
   * these accounts. Enforced by the API regardless. */
  readOnly?: boolean;
}) {
  const fetchStaff = useCallback(
    () => staffUsersApi.list(restaurantId, token),
    [restaurantId, token],
  );
  const { data: staff, error, isLoading, refetch } = useAsync(fetchStaff);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Only an Owner may sign in as another account. A Manager can restore
  // a Server's access but not act as one, and a platform admin can do
  // neither — "sign in as" would hand back every power the read-only
  // rule takes away. The API enforces it too
  // (StaffCredentialsController); this just decides what to render.
  const canImpersonate = currentUser.role === "OWNER";

  // A restaurant holds one account per single-seat role, so a role that
  // is already filled isn't offered — the API returns 409 for it either
  // way, this just keeps the form from proposing a create that can't
  // succeed. Servers are exempt and always stay on the list: a restaurant
  // hires as many as it has floor to cover.
  // Name, email and role, matched case-insensitively — the three things
  // somebody looking for one account among forty servers actually knows.
  const staffQuery = query.trim().toLowerCase();
  const visibleStaff = (staff ?? []).filter((member) =>
    staffQuery
      ? member.name.toLowerCase().includes(staffQuery) ||
        member.email.toLowerCase().includes(staffQuery) ||
        formatRole(member.role).toLowerCase().includes(staffQuery)
      : true,
  );

  const filledRoles = new Set((staff ?? []).map((member) => member.role));
  const availableRoles = assignableRoles.filter(
    (role) => MULTI_SEAT_ROLES.has(role) || !filledRoles.has(role),
  );
  const allRolesFilled = !isLoading && !error && availableRoles.length === 0;

  function openCreate(open: boolean) {
    setIsCreateOpen(open);
    if (open) {
      setForm({ ...EMPTY_FORM, role: availableRoles[0] ?? assignableRoles[0] });
      setFormError(null);
    }
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setIsSaving(true);
    try {
      await staffUsersApi.create(restaurantId, form, token);
      toast.success(`${formatRole(form.role)} account created`);
      setIsCreateOpen(false);
      setForm(EMPTY_FORM);
      refetch();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Failed to create the account.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  const createButton = (
    <Dialog open={isCreateOpen} onOpenChange={openCreate}>
      <DialogTrigger
        render={<Button disabled={isLoading || allRolesFilled} />}
        title={
          allRolesFilled
            ? "Every role already has an account — remove one first."
            : undefined
        }
      >
        <Plus />
        New staff account
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New staff account</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleCreate} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="staff-name">Full name</Label>
            <Input
              id="staff-name"
              required
              maxLength={120}
              value={form.name}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, name: e.target.value }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="staff-email">Email</Label>
            <Input
              id="staff-email"
              type="email"
              required
              autoComplete="off"
              value={form.email}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, email: e.target.value }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="staff-role">Role</Label>
            <Select
              value={form.role}
              onValueChange={(value) =>
                setForm((prev) => ({
                  ...prev,
                  role: value as AssignableStaffRole,
                }))
              }
            >
              <SelectTrigger id="staff-role" className="w-full">
                <SelectValue placeholder="Choose a role" />
              </SelectTrigger>
              <SelectContent>
                {availableRoles.map((role) => (
                  <SelectItem key={role} value={role}>
                    {formatRole(role)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Add a Server account for each of your waiting staff — they
              sign in individually, which is how the app knows who served
              which table. Manager and Kitchen Staff are one shared account
              each, so they drop off this list once filled.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="staff-password">Temporary password</Label>
            <Input
              id="staff-password"
              type="password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, password: e.target.value }))
              }
            />
            <p className="text-xs text-muted-foreground">
              At least {MIN_PASSWORD_LENGTH} characters. Share it with the
              employee — they sign in with their email and this password.
            </p>
          </div>
          {formError ? (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? <Loader2 className="animate-spin" /> : null}
              Create account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  return (
    <>
      <PageHeader
        title="Staff Accounts"
        description={
          readOnly
            ? "Read-only. Staff accounts belong to the restaurant — only its Owner (or a Manager they've delegated to) can create, remove or reset them."
            : allRolesFilled
              ? "Every role already has an account. Remove one to create a replacement."
              : "Create sign-in accounts for your hall staff — one Manager and one Kitchen Staff login, plus a Server account per waiter."
        }
        action={readOnly ? null : createButton}
      />

      {readOnly ? (
        <Alert className="mb-5">
          <Eye />
          <AlertTitle>Viewing as a platform administrator</AlertTitle>
          <AlertDescription>
            You can see which accounts exist and whether their addresses are
            confirmed. Password resets and removals are the owner&apos;s to
            make — the API refuses them here.
          </AlertDescription>
        </Alert>
      ) : null}

      {!isLoading && !error && (staff ?? []).length > 0 ? (
        <div className="mb-4 flex flex-col gap-1.5">
          <Label htmlFor="staff-search" className="sr-only">
            Search staff accounts
          </Label>
          <div className="relative max-w-sm">
            <Search
              aria-hidden
              className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground"
            />
            <Input
              id="staff-search"
              type="search"
              className="ps-9"
              placeholder="Search by name, email or role…"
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
      ) : staff && staff.length > 0 ? (
        visibleStaff.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No account matches that search"
            description={`Nothing here matches “${query.trim()}”. Clear the search to see all ${staff.length} accounts.`}
          />
        ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Added</TableHead>
                {/* Sign in as / email a reset / set a password / remove.
                    Dropped entirely in read-only mode rather than left as
                    an empty column nobody can act in. */}
                {readOnly ? null : (
                  <TableHead className="w-36 text-end">Access</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleStaff.map((member) => {
                // Owners aren't managed here (they come from sign-up), and
                // nobody resets or deletes the account they're signed in
                // with — an Owner who has lost their own password uses
                // the forgot-password link on the sign-in page.
                const isManageable =
                  member.id !== currentUser.id &&
                  (assignableRoles as string[]).includes(member.role);

                return (
                  <TableRow key={member.id}>
                    <TableCell className="font-medium">
                      {member.name}
                      {member.id === currentUser.id ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          you
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {member.email}
                      {member.emailVerifiedAt ? null : (
                        <span
                          className="ml-2 text-xs text-amber-600 dark:text-amber-500"
                          title="This address hasn't been confirmed, so a reset link sent to it may never be read."
                        >
                          unconfirmed
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {formatRole(member.role)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDateTime(member.createdAt)}
                    </TableCell>
                    {readOnly ? null : (
                      <TableCell>
                        <StaffAccountActions
                          restaurantId={restaurantId}
                          token={token}
                          member={member}
                          canManage={isManageable}
                          canImpersonate={canImpersonate}
                          onRemoved={refetch}
                        />
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        )
      ) : (
        <EmptyState
          icon={UserPlus}
          title="No staff accounts yet"
          description={
            readOnly
              ? "This restaurant hasn't created any staff logins yet."
              : "Add your servers, managers and kitchen staff so they can sign in and work orders."
          }
          action={
            readOnly ? undefined : (
              <Button onClick={() => openCreate(true)}>
                <Plus />
                New staff account
              </Button>
            )
          }
        />
      )}
    </>
  );
}

function StaffTeamContent() {
  const { user, token } = useAuth();
  const [adminRestaurantId, setAdminRestaurantId] = useState<string | null>(
    null,
  );

  // RoleGate below guarantees both are set by the time this renders.
  const currentUser = user as SafeUser;
  const isAdmin = currentUser.role === "SYSTEM_ADMIN";
  const restaurantId = isAdmin ? adminRestaurantId : currentUser.restaurantId;

  const assignableRoles =
    currentUser.role === "MANAGER" ? MANAGER_ASSIGNABLE : OWNER_ASSIGNABLE;

  return (
    <div>
      {isAdmin ? (
        <RestaurantSearch
          token={token as string}
          value={adminRestaurantId}
          onChange={setAdminRestaurantId}
        />
      ) : null}

      {restaurantId ? (
        <StaffAccountsTable
          // Remounts on restaurant change so the admin's search starts
          // each restaurant from a clean list/form rather than briefly
          // showing the previous one's staff.
          key={restaurantId}
          restaurantId={restaurantId}
          token={token as string}
          currentUser={currentUser}
          assignableRoles={assignableRoles}
          // Platform administration is oversight, not authority over an
          // employer's accounts. The API refuses these writes outright
          // (UsersController, StaffCredentialsController); this keeps the
          // page from offering buttons that would only 403.
          readOnly={isAdmin}
        />
      ) : (
        <EmptyState
          icon={Users}
          title="Choose a restaurant"
          description="Pick a restaurant above to view and manage its staff accounts."
        />
      )}
    </div>
  );
}

export default function StaffTeamPage() {
  return (
    <RoleGate roles={["OWNER", "MANAGER", "SYSTEM_ADMIN"]}>
      <StaffTeamContent />
    </RoleGate>
  );
}
