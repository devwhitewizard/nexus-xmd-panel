"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Cpu,
  Database,
  HardDrive,
  MemoryStick,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { getCustomerPackages, type CustomerPackage } from "@/services/panels.service";
import { ApiClientError } from "@/services/apiClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/PageHeader";
import { CardsSkeleton } from "@/components/shared/LoadingSkeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorBanner } from "@/components/shared/ErrorBanner";

export default function PackagesPage() {
  const [packages, setPackages] = useState<CustomerPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const loadPackages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getCustomerPackages();
      setPackages(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load available packages"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPackages();
  }, [loadPackages]);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return packages;
    return packages.filter(
      (pkg) =>
        pkg.name.toLowerCase().includes(q) ||
        (pkg.description || "").toLowerCase().includes(q)
    );
  }, [packages, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Server Packages"
        description="Browse live hosting packages, resource allocations, and pricing."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={loadPackages} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button asChild size="sm">
              <Link href="/orders">My Orders & Provisioning</Link>
            </Button>
          </>
        }
      />

      <div className="relative w-full sm:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search packages..."
          className="pl-9"
        />
      </div>

      {error ? <ErrorBanner message={error} onRetry={loadPackages} /> : null}

      {loading ? (
        <CardsSkeleton count={3} />
      ) : filteredPackages.length === 0 ? (
        <EmptyState
          icon={Package}
          title={packages.length === 0 ? "No Packages Available" : "No Matching Packages"}
          description={
            packages.length === 0
              ? "There are currently no enabled hosting packages available for provisioning."
              : "Try adjusting your search query."
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredPackages.map((pkg) => (
            <Card key={pkg.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg">{pkg.name}</CardTitle>
                  <Badge variant={pkg.available ? "success" : "secondary"}>
                    {pkg.available ? "Available" : "Unavailable"}
                  </Badge>
                </div>
                {pkg.description ? (
                  <CardDescription>{pkg.description}</CardDescription>
                ) : null}
                <p className="pt-2 text-2xl font-bold text-foreground">
                  {Number(pkg.price).toFixed(2)}{" "}
                  <span className="text-sm font-medium text-muted-foreground">
                    {pkg.currency}
                  </span>
                </p>
              </CardHeader>

              <CardContent className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="flex items-center gap-2 rounded-lg border border-border p-2.5">
                  <MemoryStick className="h-4 w-4 text-primary" />
                  <div>
                    <p className="text-muted-foreground">Memory</p>
                    <p className="font-semibold text-foreground">{pkg.memory_mb} MB</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-border p-2.5">
                  <HardDrive className="h-4 w-4 text-primary" />
                  <div>
                    <p className="text-muted-foreground">Disk</p>
                    <p className="font-semibold text-foreground">{pkg.disk_mb} MB</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-border p-2.5">
                  <Cpu className="h-4 w-4 text-primary" />
                  <div>
                    <p className="text-muted-foreground">CPU</p>
                    <p className="font-semibold text-foreground">{pkg.cpu_percent}%</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-border p-2.5">
                  <Database className="h-4 w-4 text-primary" />
                  <div>
                    <p className="text-muted-foreground">Limits</p>
                    <p className="font-semibold text-foreground">
                      {pkg.database_limit} DB · {pkg.backup_limit} Bkp
                    </p>
                  </div>
                </div>
              </CardContent>

              <CardFooter className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                  {pkg.allocation_limit} Allocation{pkg.allocation_limit > 1 ? "s" : ""}
                </span>
                <Button asChild size="sm" variant="outline">
                  <Link href="/orders">Provision Eligible Order</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

