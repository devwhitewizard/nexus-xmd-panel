"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ExternalLink, HardDrive, RefreshCw } from "lucide-react";
import { listCustomerServers, type CustomerServer } from "@/services/panels.service";
import { ApiClientError } from "@/services/apiClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorBanner } from "@/components/shared/ErrorBanner";

const PAGE_SIZE = 10;

export default function ServersListPage() {
  const [servers, setServers] = useState<CustomerServer[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [providerFilter, setProviderFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadServers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listCustomerServers({
        limit: PAGE_SIZE,
        offset,
        ...(providerFilter !== "all" ? { provider_key: providerFilter } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      });
      setServers(res.servers || []);
      setTotal(res.total || 0);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load servers");
    } finally {
      setLoading(false);
    }
  }, [offset, providerFilter, statusFilter]);

  useEffect(() => {
    loadServers();
  }, [loadServers]);

  const handleProviderChange = (next: string) => {
    setOffset(0);
    setProviderFilter(next);
  };

  const handleStatusChange = (next: string) => {
    setOffset(0);
    setStatusFilter(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Servers"
        description="Manage your provisioned hosting servers across supported providers."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={loadServers} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button asChild size="sm">
              <Link href="/packages">Browse Packages</Link>
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: "all", label: "All Providers" },
            { key: "pterodactyl", label: "Pterodactyl" },
            { key: "bwm-xmd", label: "BWM XMD" },
          ].map((p) => (
            <Button
              key={p.key}
              type="button"
              size="sm"
              variant={providerFilter === p.key ? "default" : "outline"}
              onClick={() => handleProviderChange(p.key)}
            >
              {p.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {["all", "active", "installing", "stopped"].map((s) => (
            <Button
              key={s}
              type="button"
              size="sm"
              variant={statusFilter === s ? "default" : "outline"}
              className="capitalize"
              onClick={() => handleStatusChange(s)}
            >
              {s}
            </Button>
          ))}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={loadServers} /> : null}

      {loading ? (
        <TableSkeleton rows={5} />
      ) : servers.length === 0 ? (
        <EmptyState
          icon={HardDrive}
          title="No Servers Found"
          description="You do not have any provisioned servers matching the selected filters."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Server</th>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Package / Plan</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {servers.map((srv) => (
                    <tr key={srv.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{srv.server_name}</p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {srv.username}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="font-mono text-xs">
                          {srv.provider_key}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {srv.plan_name || srv.plan_id}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={srv.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(srv.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/servers/${srv.id}`}>
                            Manage <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {total > PAGE_SIZE ? (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <span>
                  Showing {offset + 1}–{Math.min(offset + servers.length, total)} of {total}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={offset === 0}
                    onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={offset + PAGE_SIZE >= total}
                    onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

