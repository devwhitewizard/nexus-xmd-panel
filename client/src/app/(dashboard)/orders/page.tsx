"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Rocket,
  ShoppingCart,
} from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import { getMyOrders, type CustomerOrder } from "@/services/orders.service";
import {
  getOrderProvisioningStatus,
  provisionOrder,
  type CustomerServer,
  type ProvisioningLogRecord,
} from "@/services/panels.service";
import { ApiClientError } from "@/services/apiClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorBanner } from "@/components/shared/ErrorBanner";

const ELIGIBLE_STATUSES = new Set(["completed", "paid", "accepted"]);

export default function OrdersPage() {
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<CustomerOrder | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [provisioningState, setProvisioningState] = useState<{
    provisioning: ProvisioningLogRecord | null;
    server: CustomerServer | null;
  } | null>(null);

  const [serverName, setServerName] = useState("");
  const [panelPassword, setPanelPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getMyOrders();
      setOrders(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load orders");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const openOrderProvisionModal = async (order: CustomerOrder) => {
    setSelectedOrder(order);
    setProvisioningState(null);
    setServerName("");
    setPanelPassword("");
    setStatusLoading(true);
    try {
      const res = await getOrderProvisioningStatus(order.id);
      setProvisioningState({
        provisioning: res.provisioning,
        server: res.server,
      });
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Unable to load provisioning status"
      );
    } finally {
      setStatusLoading(false);
    }
  };

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || submitting) return;

    if (serverName.trim() && (serverName.trim().length < 2 || serverName.trim().length > 100)) {
      toast.error("Server name must be 2-100 characters");
      return;
    }
    if (panelPassword && panelPassword.length < 6) {
      toast.error("Password must be at least 6 characters when provided");
      return;
    }

    setSubmitting(true);
    try {
      const res = await provisionOrder(selectedOrder.id, {
        ...(serverName.trim() ? { server_name: serverName.trim() } : {}),
        ...(panelPassword ? { password: panelPassword } : {}),
      });
      setProvisioningState({
        provisioning: res.provisioning,
        server: res.server,
      });
      toast.success(
        res.idempotent_replay
          ? "Order already provisioned"
          : "Server provisioned successfully!"
      );
      await loadOrders();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "UNCERTAIN_PAID_OPERATION") {
        toast.warning(
          "Provisioning outcome is uncertain. Do not retry — wait for admin reconciliation."
        );
      } else {
        toast.error(err instanceof ApiClientError ? err.message : "Provisioning failed");
      }
      // Refresh provisioning status so UI reflects uncertain/failed state accurately
      try {
        const refreshed = await getOrderProvisioningStatus(selectedOrder.id);
        setProvisioningState({
          provisioning: refreshed.provisioning,
          server: refreshed.server,
        });
      } catch {
        // ignore secondary refresh error
      }
    } finally {
      setSubmitting(false);
    }
  };

  const canTriggerProvision =
    selectedOrder &&
    ELIGIBLE_STATUSES.has(selectedOrder.status) &&
    !provisioningState?.server &&
    (!provisioningState?.provisioning || provisioningState.provisioning.status === "failed");

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Orders & Provisioning"
        description="Track your service orders and provision eligible server packages."
        actions={
          <Button variant="outline" size="sm" onClick={loadOrders} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={loadOrders} /> : null}

      {loading ? (
        <TableSkeleton rows={5} />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="No Orders Found"
          description="Your bot deployments, extensions, and server package orders will appear here."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Order History ({orders.length})</CardTitle>
            <CardDescription>
              Click &quot;Provisioning&quot; on any order to view status or launch server provisioning.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Order ID</th>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {orders.map((order) => (
                    <tr key={order.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                        {order.id.slice(0, 8)}...
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{order.service_type}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">
                        {order.charged_xd !== null ? `${order.charged_xd} XD` : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(order.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openOrderProvisionModal(order)}
                        >
                          <Rocket className="h-3.5 w-3.5" />
                          Provisioning
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Order Provisioning & Status Tracking Modal */}
      <Dialog.Root
        open={Boolean(selectedOrder)}
        onOpenChange={(open) => {
          if (!open && !submitting) setSelectedOrder(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-6 shadow-xl">
            <Dialog.Title className="text-lg font-semibold text-foreground">
              Order Provisioning Status
            </Dialog.Title>
            <Dialog.Description className="mt-1 font-mono text-xs text-muted-foreground">
              Order: {selectedOrder?.id}
            </Dialog.Description>

            {statusLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {provisioningState?.provisioning ? (
                  <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Provisioning State</span>
                      <StatusBadge status={provisioningState.provisioning.status} />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Attempts</span>
                      <span className="font-medium">
                        {provisioningState.provisioning.attempt_count}
                      </span>
                    </div>
                    {provisioningState.provisioning.error_message ? (
                      <p className="text-xs text-destructive">
                        {provisioningState.provisioning.error_message}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No server provisioning attempt has been started for this order yet.
                  </p>
                )}

                {provisioningState?.server ? (
                  <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {provisioningState.server.server_name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Status: {provisioningState.server.status}
                        </p>
                      </div>
                    </div>
                    <Button asChild size="sm">
                      <Link href={`/servers/${provisioningState.server.id}`}>
                        Manage Server <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                ) : null}

                {canTriggerProvision ? (
                  <form onSubmit={handleProvision} className="space-y-3 border-t border-border pt-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="srv_name">Server Name (Optional)</Label>
                      <Input
                        id="srv_name"
                        placeholder="my-production-server"
                        value={serverName}
                        onChange={(e) => setServerName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="srv_pass">Panel Password (Only if BWM XMD package)</Label>
                      <Input
                        id="srv_pass"
                        type="password"
                        placeholder="Optional for Pterodactyl"
                        value={panelPassword}
                        onChange={(e) => setPanelPassword(e.target.value)}
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => setSelectedOrder(null)}
                      >
                        Close
                      </Button>
                      <Button type="submit" disabled={submitting}>
                        {submitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Provisioning...
                          </>
                        ) : (
                          <>
                            <Rocket className="h-4 w-4" />
                            Start Provisioning
                          </>
                        )}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex justify-end pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setSelectedOrder(null)}
                    >
                      Close
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

