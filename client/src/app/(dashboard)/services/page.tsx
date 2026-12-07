"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Info,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import {
  getNyxTechsBoostCategories,
  getNyxTechsBoostServices,
  getNyxTechsBotTemplates,
  type NyxTechsBoostService,
  type NyxTechsTemplate,
} from "@/services/nyxtechs.service";
import {
  listResellerBoostServices,
  listResellerTemplates,
  type ResellerBoostProduct,
  type ResellerTemplateProduct,
} from "@/services/reseller.service";
import { ApiClientError } from "@/services/apiClient";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/PageHeader";
import { CardsSkeleton } from "@/components/shared/LoadingSkeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorBanner } from "@/components/shared/ErrorBanner";

export default function ServicesCataloguePage() {
  const [resellerTemplates, setResellerTemplates] = useState<ResellerTemplateProduct[]>([]);
  const [resellerBoosts, setResellerBoosts] = useState<ResellerBoostProduct[]>([]);
  const [nyxTemplates, setNyxTemplates] = useState<NyxTechsTemplate[]>([]);
  const [nyxBoostServices, setNyxBoostServices] = useState<NyxTechsBoostService[]>([]);
  const [nyxCategories, setNyxCategories] = useState<string[]>([]);
  const [nyxDisabledReason, setNyxDisabledReason] = useState<string | null>(null);
  const [resellerError, setResellerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");

  const loadCatalogues = useCallback(async () => {
    setLoading(true);
    setNyxDisabledReason(null);
    setResellerError(null);

    let hasResellerError = false;
    let hasNyxDisabled = false;

    const [resTplRes, resBoostRes, nyxTplRes, nyxCatRes, nyxBoostRes] =
      await Promise.allSettled([
        listResellerTemplates(),
        listResellerBoostServices(),
        getNyxTechsBotTemplates(),
        getNyxTechsBoostCategories(),
        getNyxTechsBoostServices(),
      ]);

    if (resTplRes.status === "fulfilled") {
      setResellerTemplates(resTplRes.value);
    } else {
      hasResellerError = true;
      setResellerError(
        resTplRes.reason instanceof ApiClientError
          ? resTplRes.reason.message
          : "Failed to load reseller templates"
      );
    }

    if (resBoostRes.status === "fulfilled") {
      setResellerBoosts(resBoostRes.value);
    } else if (!hasResellerError) {
      setResellerError(
        resBoostRes.reason instanceof ApiClientError
          ? resBoostRes.reason.message
          : "Failed to load reseller boost services"
      );
    }

    if (nyxTplRes.status === "fulfilled") {
      setNyxTemplates(nyxTplRes.value);
    } else if (
      nyxTplRes.reason instanceof ApiClientError &&
      (nyxTplRes.reason.code === "NYXTECHS_DISABLED" ||
        nyxTplRes.reason.statusCode === 503)
    ) {
      hasNyxDisabled = true;
      setNyxDisabledReason(
        "Direct NyxTechs upstream catalogues are currently disabled until the provider is configured."
      );
    }

    if (nyxCatRes.status === "fulfilled") {
      setNyxCategories(nyxCatRes.value.categories || []);
    }

    if (nyxBoostRes.status === "fulfilled") {
      setNyxBoostServices(nyxBoostRes.value.services || []);
    } else if (
      !hasNyxDisabled &&
      nyxBoostRes.reason instanceof ApiClientError &&
      (nyxBoostRes.reason.code === "NYXTECHS_DISABLED" ||
        nyxBoostRes.reason.statusCode === 503)
    ) {
      setNyxDisabledReason(
        "Direct NyxTechs upstream catalogues are currently disabled until the provider is configured."
      );
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCatalogues();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadCatalogues]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    resellerBoosts.forEach((s) => s.category && set.add(s.category));
    nyxCategories.forEach((c) => c && set.add(c));
    nyxBoostServices.forEach((s) => s.category && set.add(String(s.category)));
    return Array.from(set);
  }, [resellerBoosts, nyxCategories, nyxBoostServices]);

  const filteredResellerTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return resellerTemplates;
    return resellerTemplates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description || "").toLowerCase().includes(q)
    );
  }, [resellerTemplates, search]);

  const filteredResellerBoosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resellerBoosts.filter((s) => {
      const catMatch = selectedCategory === "all" || s.category === selectedCategory;
      const qMatch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        (s.description || "").toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [resellerBoosts, search, selectedCategory]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bot Templates & Boost Services"
        description="Browse reseller-priced bot templates and social boost catalogues."
        actions={
          <Button variant="outline" size="sm" onClick={loadCatalogues} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {/* Billing Policy Gate Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div>
          <p className="font-semibold text-foreground">
            Customer Purchases Currently Gated (NYXTECHS_BILLING_POLICY_REQUIRED)
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            You can browse available catalogues and customer-facing prices, while paid checkout remains disabled until TX conversion rates and billing policies are approved.
          </p>
        </div>
      </div>

      {nyxDisabledReason ? (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div>
            <p className="font-medium text-foreground">Direct NyxTechs Catalogue Unavailable</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{nyxDisabledReason}</p>
          </div>
        </div>
      ) : null}

      {resellerError ? <ErrorBanner message={resellerError} onRetry={loadCatalogues} /> : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates or boost services..."
            className="pl-9"
          />
        </div>

        {categories.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={selectedCategory === "all" ? "default" : "outline"}
              onClick={() => setSelectedCategory("all")}
            >
              All Categories
            </Button>
            {categories.map((cat) => (
              <Button
                key={cat}
                type="button"
                size="sm"
                variant={selectedCategory === cat ? "default" : "outline"}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Reseller Template Catalogue */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">
          Managed Bot Templates ({filteredResellerTemplates.length})
        </h2>
        {loading ? (
          <CardsSkeleton count={3} />
        ) : filteredResellerTemplates.length === 0 ? (
          <EmptyState
            icon={Bot}
            title="No Managed Templates Available"
            description="No enabled reseller template products are currently published."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredResellerTemplates.map((tpl) => (
              <Card key={tpl.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{tpl.name}</CardTitle>
                    <Badge variant="secondary">{tpl.category}</Badge>
                  </div>
                  {tpl.description ? (
                    <CardDescription>{tpl.description}</CardDescription>
                  ) : null}
                </CardHeader>
                <CardContent className="flex items-center justify-between">
                  <p className="text-lg font-bold text-foreground">
                    {Number(tpl.selling_price).toFixed(2)} {tpl.currency}
                    <span className="text-xs font-normal text-muted-foreground"> / month</span>
                  </p>
                  <Button type="button" size="sm" disabled>
                    Purchases Disabled
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Reseller Boost Catalogue */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">
          Social Boost Services ({filteredResellerBoosts.length})
        </h2>
        {loading ? (
          <CardsSkeleton count={3} />
        ) : filteredResellerBoosts.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="No Boost Services Available"
            description="No enabled reseller boost services match your filter."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredResellerBoosts.map((svc) => (
              <Card key={svc.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{svc.name}</CardTitle>
                    <Badge variant="secondary">{svc.category}</Badge>
                  </div>
                  {svc.description ? (
                    <CardDescription>{svc.description}</CardDescription>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Quantity Range</span>
                    <span className="font-medium text-foreground">
                      {svc.min_quantity} – {svc.max_quantity}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-foreground">
                      {svc.pricing_mode === "fixed" && svc.selling_price_per_1000 !== null
                        ? `${Number(svc.selling_price_per_1000).toFixed(2)} ${svc.currency} / 1k`
                        : "Dynamic markup pricing"}
                    </p>
                    <Button type="button" size="sm" disabled>
                      Purchases Disabled
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Direct NyxTechs Upstream Read-Only Catalogue (shown only when NYXTECHS_ENABLED=true) */}
      {!nyxDisabledReason && (nyxTemplates.length > 0 || nyxBoostServices.length > 0) ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">
            Upstream NyxTechs Catalogue ({nyxTemplates.length} templates · {nyxBoostServices.length} boost services)
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {nyxTemplates.map((tpl, idx) => (
              <Card key={String(tpl.id ?? tpl.botTemplateId ?? idx)}>
                <CardHeader>
                  <CardTitle className="text-base">{tpl.name || "Template"}</CardTitle>
                  {tpl.description ? <CardDescription>{tpl.description}</CardDescription> : null}
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

