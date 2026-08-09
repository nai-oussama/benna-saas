import { AuthProvider } from "@/lib/auth/auth-context";

export default function StaffRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AuthProvider>{children}</AuthProvider>;
}
