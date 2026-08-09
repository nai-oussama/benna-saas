import { CustomerHeader } from "@/components/customer/customer-header";
import { CustomerProvider } from "@/lib/customer/customer-provider";

export default function CustomerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CustomerProvider>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col">
        <CustomerHeader />
        <div className="flex flex-1 flex-col">{children}</div>
      </div>
    </CustomerProvider>
  );
}
