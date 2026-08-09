import { StaffShell } from "@/components/staff/staff-shell";
import { RequireAuth } from "@/lib/auth/require-auth";

export default function StaffDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RequireAuth>
      <StaffShell>{children}</StaffShell>
    </RequireAuth>
  );
}
