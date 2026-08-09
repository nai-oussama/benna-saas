"use client";

import { useCallback, useState } from "react";
import { Loader2, Plus, QrCode, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
  Table as TableEl,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmActionDialog } from "@/components/staff/confirm-action-dialog";
import { PageHeader } from "@/components/staff/page-header";
import { TableQrDialog } from "@/components/staff/table-qr-dialog";
import { ApiError } from "@/lib/api/client";
import { tablesApi } from "@/lib/api/tables";
import type { Table } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { cn } from "@/lib/utils";

export default function TablesPage() {
  const { token } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchTables = useCallback(
    () => tablesApi.list(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: tables, error, isLoading, refetch } = useAsync(fetchTables);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [tableNumber, setTableNumber] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [qrTable, setQrTable] = useState<Table | null>(null);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;
    setFormError(null);
    setIsSaving(true);
    try {
      await tablesApi.create(restaurantId, tableNumber, token);
      toast.success("Table added");
      setIsCreateOpen(false);
      setTableNumber("");
      refetch();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Failed to add table.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    try {
      await tablesApi.remove(restaurantId, id, token);
      toast.success("Table deleted");
      refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to delete table.",
      );
    }
  }

  return (
    <div>
      <PageHeader
        title="Tables & QR codes"
        description="Each table gets its own QR code. Scanning it opens the menu for that table."
        action={
          <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
            <DialogTrigger render={<Button />}>
              <Plus />
              Add table
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add table</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="table-number">Table number / label</Label>
                  <Input
                    id="table-number"
                    required
                    placeholder="e.g. 12 or Patio 3"
                    value={tableNumber}
                    onChange={(e) => setTableNumber(e.target.value)}
                  />
                </div>
                {formError ? (
                  <Alert variant="destructive">
                    <AlertDescription>{formError}</AlertDescription>
                  </Alert>
                ) : null}
                <DialogFooter>
                  <Button type="submit" disabled={isSaving}>
                    {isSaving ? <Loader2 className="animate-spin" /> : null}
                    Add table
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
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
      ) : tables && tables.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border">
          <TableEl>
            <TableHeader>
              <TableRow>
                <TableHead>Table</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-32" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tables.map((table) => (
                <TableRow key={table.id}>
                  <TableCell className="font-medium">
                    {table.tableNumber}
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={cn(
                        "border-transparent",
                        table.status === "OCCUPIED"
                          ? "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-400"
                          : "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-400",
                      )}
                    >
                      {table.status === "OCCUPIED" ? "Occupied" : "Free"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setQrTable(table)}
                      >
                        <QrCode />
                      </Button>
                      <ConfirmActionDialog
                        triggerContent={<Trash2 />}
                        title={`Delete table ${table.tableNumber}?`}
                        description="This can't be undone. Tables with existing order history can't be deleted."
                        confirmLabel="Delete"
                        onConfirm={() => handleDelete(table.id)}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableEl>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No tables yet. Add one to generate its QR code.
        </p>
      )}

      {qrTable ? (
        <TableQrDialog
          table={qrTable}
          restaurantId={restaurantId}
          open={!!qrTable}
          onOpenChange={(open) => {
            if (!open) setQrTable(null);
          }}
          onRegenerated={(updated) => {
            setQrTable(updated);
            refetch();
          }}
        />
      ) : null}
    </div>
  );
}
