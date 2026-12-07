"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Cpu,
  ExternalLink,
  HardDrive,
  Info,
  MemoryStick,
  Play,
  RefreshCw,
  RotateCw,
  Square,
} from "lucide-react";
import { toast } from "sonner";
import {
  getCustomerServerDetails,
  getCustomerServerResources,
  sendServerPowerAction,
  type CustomerServerDetailsPayload,
  type ServerResourcesPayload,
} from "@/services/panels.service";
import { ApiClientError } from "@/services/apiClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { CardsSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { ErrorBanner } from "@/components/shared/ErrorBanner";

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "Unavailable";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** idx).toFixed(2)} ${units[idx]}`;
}

export default function ServerDetailPage() {
  const params = useParams<{ id: string }>();
  const serverId = params.id;

  const [details, setDetails] = useState<CustomerServerDetailsPayload | null>(null);
  const [resources, setResources] = useState<ServerResourcesPayload["resources"] | null>(null);
  const [resourcesError, setResourcesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmSignal, setConfirmSignal] = useState<"start" | "stop" | "restart" | null>(null);
  const [powerLoading, setPowerLoading] = useState<string | null>(null);
  const [refreshingResources, setRefreshingResources] = useState(false);

  const loadServer = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResourcesError(null);
    try {
      const data = await getCustomerServerDetails(serverId);
      setDetails(data);

      if (data.capabilities?.getServerResources) {
        try {
          const resData = await getCustomerServerResources(serverId);
          setResources(resData.resources);
        } catch (resErr) {
          setResources(null);
          setResourcesError(
            resErr instanceof ApiClientError
              ? resErr.message
              : "Live resource metrics unavailable"
          );
        }
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load server details");
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    loadServer();
  }, [loadServer]);

  const handleRefreshResources = async () => {
    if (!details?.capabilities?.getServerResources || refreshingResources) return;
    setRefreshingResources(true);
    setResourcesError(null);
    try {
      const resData = await getCustomerServerResources(serverId);
      setResources(resData.resources);
      toast.success("Resource metrics refreshed");
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : "Failed to refresh resource metrics";
      setResourcesError(msg);
      toast.error(msg);
    } finally {
      setRefreshingResources(false);
    }
  };

  const handleConfirmPower = async () => {
    if (!confirmSignal || powerLoading) return;
    setPowerLoading(confirmSignal);
    try {
      const res = await sendServerPowerAction(serverId, confirmSignal);
      toast.success(
        res.accepted
          ? `Power "${confirmSignal}" command accepted by provider`
          : `Power "${confirmSignal}" submitted`
      );
      setConfirmSignal(null);
      await loadServer();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Power action failed");
      setConfirmSignal(null);
    } finally {
      setPowerLoading(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <CardsSkeleton count={3} />
        <TableSkeleton rows={4} />
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link href="/servers">
            <ArrowLeft className="h-4 w-4" />
            Back to My Servers
          </Link>
        </Button>
        <ErrorBanner message={error || "Server not found"} onRetry={loadServer} />
      </div>
    );
  }

  const { server, package: pkg, capabilities, live_status } = details;

  return (
    <div className="space-y-6">
      <PageHeader
        title={server.server_name}
        description={`Provider: ${server.provider_key} · Username: ${server.username}`}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/servers">
                <ArrowLeft className="h-4 w-4" />
                Back
              </Link>
            </Button>
            <StatusBadge status={resources?.current_state || server.status} />
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Server & Package Overview */}
        <Card>
          <CardHeader>
            <CardTitle>Server Information</CardTitle>
            <CardDescription>
              Live status: <span className="font-medium capitalize">{live_status}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Provider</p>
              <Badge variant="outline" className="mt-1 font-mono text-xs">
                {server.provider_key}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">External Server ID</p>
              <p className="mt-1 font-mono text-xs">{server.external_server_id || "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Package</p>
              <p className="mt-1 font-medium">{pkg?.name || server.plan_name || server.plan_id}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Panel Access</p>
              {server.panel_url ? (
                <a
                  href={server.panel_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  Open Panel <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">Not available</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Power Controls (Capability-Gated) */}
        <Card>
          <CardHeader>
            <CardTitle>Power Controls</CardTitle>
            <CardDescription>
              {capabilities.setPowerState
                ? "Send power commands to this server (confirmed by provider acceptance)"
                : "Power management capability status"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {capabilities.setPowerState ? (
              <div className="flex flex-wrap gap-2.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={powerLoading !== null}
                  onClick={() => setConfirmSignal("start")}
                >
                  <Play className="h-4 w-4" />
                  Start
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={powerLoading !== null}
                  onClick={() => setConfirmSignal("stop")}
                >
                  <Square className="h-4 w-4" />
                  Stop
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={powerLoading !== null}
                  onClick={() => setConfirmSignal("restart")}
                >
                  <RotateCw className="h-4 w-4" />
                  Restart
                </Button>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-3.5 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Power controls are not supported by the{" "}
                  <code className="font-mono">{server.provider_key}</code> provider.
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Live Resource Metrics (Capability-Gated) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" />
              Resource Metrics
            </CardTitle>
            <CardDescription>
              {capabilities.getServerResources
                ? "Live utilization from provider (Unavailable values are distinguished from 0)"
                : "Resource monitoring capability status"}
            </CardDescription>
          </div>
          {capabilities.getServerResources ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleRefreshResources}
              disabled={refreshingResources}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshingResources ? "animate-spin" : ""}`}
              />
              Refresh Metrics
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {!capabilities.getServerResources ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Live resource metrics are not supported by the{" "}
                <code className="font-mono">{server.provider_key}</code> provider.
              </span>
            </div>
          ) : resourcesError ? (
            <ErrorBanner message={resourcesError} onRetry={handleRefreshResources} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex items-center gap-3 rounded-lg border border-border p-3.5">
                <Cpu className="h-5 w-5 text-primary" />
                <div>
                  <p className="text-xs text-muted-foreground">CPU Usage</p>
                  <p className="text-sm font-semibold">
                    {resources?.resources?.cpu_absolute !== null &&
                    resources?.resources?.cpu_absolute !== undefined
                      ? `${resources.resources.cpu_absolute}%`
                      : "Unavailable"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-lg border border-border p-3.5">
                <MemoryStick className="h-5 w-5 text-primary" />
                <div>
                  <p className="text-xs text-muted-foreground">Memory Usage</p>
                  <p className="text-sm font-semibold">
                    {formatBytes(resources?.resources?.memory_bytes)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-lg border border-border p-3.5">
                <HardDrive className="h-5 w-5 text-primary" />
                <div>
                  <p className="text-xs text-muted-foreground">Disk Usage</p>
                  <p className="text-sm font-semibold">
                    {formatBytes(resources?.resources?.disk_bytes)}
                  </p>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmSignal !== null}
        onOpenChange={(open) => {
          if (!open && !powerLoading) setConfirmSignal(null);
        }}
        destructive={confirmSignal === "stop"}
        loading={powerLoading !== null}
        title={`Confirm Server ${confirmSignal ? confirmSignal.toUpperCase() : ""}`}
        description={`Send "${confirmSignal}" power signal to "${server.server_name}"?`}
        confirmLabel={`Send ${confirmSignal || ""}`}
        onConfirm={handleConfirmPower}
      />
    </div>
  );
}

