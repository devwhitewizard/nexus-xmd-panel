"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  Cpu,
  HardDrive,
  Info,
  MemoryStick,
  RefreshCw,
  RotateCw,
  Search,
  Square,
} from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import {
  controlMyCustomBotDeployment,
  deployCustomBot,
  getPublicCustomBot,
  listMyCustomBotDeployments,
  listPublicCustomBots,
  type CustomBotDeployment,
  type CustomBotPublic,
} from "@/services/customBots.service";
import { ApiClientError } from "@/services/apiClient";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { CardsSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorBanner } from "@/components/shared/ErrorBanner";

export default function CustomBotsPage() {
  const [bots, setBots] = useState<CustomBotPublic[]>([]);
  const [deployments, setDeployments] = useState<CustomBotDeployment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedBot, setSelectedBot] = useState<CustomBotPublic | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deployingId, setDeployingId] = useState<string | null>(null);
  const [actioningDeploymentId, setActioningDeploymentId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [botsData, deploymentsData] = await Promise.all([
        listPublicCustomBots(),
        listMyCustomBotDeployments().catch(() => []),
      ]);
      setBots(botsData);
      setDeployments(deploymentsData);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load custom bot catalogue"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const filteredBots = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bots;
    return bots.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        (b.description || "").toLowerCase().includes(q)
    );
  }, [bots, search]);

  const runtimeUnavailable = useMemo(
    () => bots.length > 0 && bots.every((b) => !b.deployment_available),
    [bots]
  );

  const openBotDetails = async (bot: CustomBotPublic) => {
    setSelectedBot(bot);
    setDetailLoading(true);
    try {
      const fresh = await getPublicCustomBot(bot.id);
      setSelectedBot(fresh);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Unable to refresh bot details"
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRequestDeploy = async (bot: CustomBotPublic) => {
    if (!bot.deployment_available) {
      toast.error(
        "Custom bot deployment is currently unavailable because no isolated runtime is configured."
      );
      return;
    }
    if (deployingId) return;
    setDeployingId(bot.id);
    try {
      await deployCustomBot(bot.id, {
        versionId: bot.current_version_id || undefined,
      });
      toast.success(`Deployment requested for ${bot.name}`);
      await loadData();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "CUSTOM_BOT_RUNTIME_UNAVAILABLE") {
        toast.error(
          "Custom bot deployment is currently unavailable. No isolated runtime is configured on the server."
        );
      } else {
        toast.error(err instanceof ApiClientError ? err.message : "Deployment failed");
      }
    } finally {
      setDeployingId(null);
    }
  };

  const handleDeploymentControl = async (
    deployment: CustomBotDeployment,
    action: "stop" | "restart"
  ) => {
    if (actioningDeploymentId) return;
    setActioningDeploymentId(deployment.id);
    try {
      await controlMyCustomBotDeployment(deployment.id, action);
      toast.success(`Deployment ${action} accepted`);
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : `Failed to ${action} deployment`
      );
    } finally {
      setActioningDeploymentId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Custom Bots"
        description="Browse published custom bot applications, runtime specs, and your deployment records."
        actions={
          <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {runtimeUnavailable ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-semibold text-foreground">
              Custom Bot Runtime Currently Unavailable
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              You can browse published custom bot specifications and pricing, but new deployments are disabled until an isolated execution runtime is configured by the platform administrator.
            </p>
          </div>
        </div>
      ) : null}

      <div className="relative w-full sm:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search custom bots..."
          className="pl-9"
        />
      </div>

      {error ? <ErrorBanner message={error} onRetry={loadData} /> : null}

      {loading ? (
        <CardsSkeleton count={3} />
      ) : filteredBots.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title={bots.length === 0 ? "No Published Custom Bots" : "No Matching Custom Bots"}
          description={
            bots.length === 0
              ? "There are currently no published custom bots available in the catalogue."
              : "Try adjusting your search query."
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredBots.map((bot) => (
            <Card key={bot.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg">{bot.name}</CardTitle>
                    <p className="mt-0.5 text-xs text-muted-foreground capitalize">
                      {bot.category} · {bot.runtime_type} {bot.runtime_version}
                    </p>
                  </div>
                  <Badge variant={bot.deployment_available ? "success" : "secondary"}>
                    {bot.deployment_available ? "Deployable" : "Runtime Disabled"}
                  </Badge>
                </div>
                {bot.description ? (
                  <CardDescription className="line-clamp-2">{bot.description}</CardDescription>
                ) : null}
                <p className="pt-2 text-2xl font-bold text-foreground">
                  {Number(bot.selling_price).toFixed(2)}{" "}
                  <span className="text-sm font-medium text-muted-foreground">
                    {bot.currency}
                  </span>
                </p>
              </CardHeader>

              <CardContent className="space-y-2 text-sm">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5" /> CPU
                  </span>
                  <span className="font-medium text-foreground">
                    {bot.min_resources.cpu_millicores} mCPU
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <MemoryStick className="h-3.5 w-3.5" /> Memory
                  </span>
                  <span className="font-medium text-foreground">
                    {bot.min_resources.memory_mb} MB
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <HardDrive className="h-3.5 w-3.5" /> Storage
                  </span>
                  <span className="font-medium text-foreground">
                    {bot.min_resources.storage_mb} MB
                  </span>
                </div>
                {bot.current_version_label ? (
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Published Version</span>
                    <span className="font-mono text-foreground">
                      v{bot.current_version_label}
                    </span>
                  </div>
                ) : null}
              </CardContent>

              <CardFooter className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={() => openBotDetails(bot)}
                >
                  <Info className="h-4 w-4" />
                  Details
                </Button>
                <Button
                  type="button"
                  className="flex-1"
                  disabled={!bot.deployment_available || deployingId === bot.id}
                  onClick={() => handleRequestDeploy(bot)}
                >
                  {bot.deployment_available ? "Deploy" : "Unavailable"}
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {/* Customer Deployments Section */}
      <Card>
        <CardHeader>
          <CardTitle>My Custom Bot Deployments ({deployments.length})</CardTitle>
          <CardDescription>
            Your custom bot deployment records and lifecycle statuses.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <TableSkeleton rows={3} cols={5} />
          ) : deployments.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title="No Custom Bot Deployments"
              description="Your custom bot deployment records will appear here once deployed."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="pb-2.5 pr-4">Bot</th>
                    <th className="pb-2.5 pr-4">Version</th>
                    <th className="pb-2.5 pr-4">Status</th>
                    <th className="pb-2.5 pr-4">Price Snapshot</th>
                    <th className="pb-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {deployments.map((dep) => {
                    const price = dep.pricing_snapshot?.customer_selling_price;
                    const currency = dep.pricing_snapshot?.customer_currency || "";
                    const runtimeActive = dep.runtime_key !== "disabled";
                    return (
                      <tr key={dep.id}>
                        <td className="py-3 pr-4 font-medium">
                          {dep.bot_name || dep.bot_id}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs">
                          {dep.version_label ? `v${dep.version_label}` : "—"}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={dep.status} />
                        </td>
                        <td className="py-3 pr-4 text-xs">
                          {price !== undefined ? `${Number(price).toFixed(2)} ${currency}` : "—"}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!runtimeActive || actioningDeploymentId === dep.id}
                              onClick={() => handleDeploymentControl(dep, "stop")}
                              title={runtimeActive ? "Stop deployment" : "Runtime disabled"}
                            >
                              <Square className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!runtimeActive || actioningDeploymentId === dep.id}
                              onClick={() => handleDeploymentControl(dep, "restart")}
                              title={runtimeActive ? "Restart deployment" : "Runtime disabled"}
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Bot Details Dialog */}
      <Dialog.Root
        open={Boolean(selectedBot)}
        onOpenChange={(open) => {
          if (!open) setSelectedBot(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-6 shadow-xl">
            <Dialog.Title className="text-lg font-semibold text-foreground">
              {selectedBot?.name}
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-xs text-muted-foreground">
              {selectedBot?.category} · {selectedBot?.runtime_type} {selectedBot?.runtime_version}
            </Dialog.Description>

            {detailLoading ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Loading details...</p>
            ) : selectedBot ? (
              <div className="mt-4 space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {selectedBot.description || "No description provided."}
                </p>
                <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Price</span>
                    <span className="font-semibold text-foreground">
                      {Number(selectedBot.selling_price).toFixed(2)} {selectedBot.currency}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Entry Point</span>
                    <span className="font-mono text-foreground">{selectedBot.entry_point}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Published Version</span>
                    <span className="font-mono text-foreground">
                      {selectedBot.current_version_label
                        ? `v${selectedBot.current_version_label}`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Deployment Status</span>
                    <span className="font-medium text-foreground">
                      {selectedBot.deployment_available ? "Available" : "Runtime Disabled"}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSelectedBot(null)}>
                Close
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

