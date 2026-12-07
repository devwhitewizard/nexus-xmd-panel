import { apiRequest } from "@/services/apiClient";

export interface ResellerTemplateProduct {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  icon_url: string | null;
  selling_price: string | number;
  currency: string;
  is_enabled: boolean;
  created_at: string;
}

export interface ResellerBoostProduct {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  pricing_mode: "fixed" | "markup_percent";
  selling_price_per_1000: string | number | null;
  markup_percent: string | number | null;
  currency: string;
  min_quantity: number;
  max_quantity: number;
  is_enabled: boolean;
}

/**
 * List enabled reseller-priced NyxTechs template products.
 * Available independently of direct NyxTechs upstream API status.
 */
export async function listResellerTemplates(): Promise<ResellerTemplateProduct[]> {
  const data = await apiRequest<{ templates: ResellerTemplateProduct[] }>({
    method: "GET",
    url: "/reseller/templates",
  });
  return data.templates || [];
}

/**
 * List enabled reseller-priced NyxTechs boost services.
 * Available independently of direct NyxTechs upstream API status.
 */
export async function listResellerBoostServices(): Promise<ResellerBoostProduct[]> {
  const data = await apiRequest<{ services: ResellerBoostProduct[] }>({
    method: "GET",
    url: "/reseller/boost-services",
  });
  return data.services || [];
}

/**
 * Attempt to purchase a reseller template product.
 * Backend returns 503 NYXTECHS_BILLING_POLICY_REQUIRED while NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false.
 */
export async function purchaseResellerTemplate(
  entryId: string,
  payload: {
    botName: string;
    sessionVar: string;
    months: number;
    idempotencyKey?: string;
  }
): Promise<unknown> {
  return apiRequest({
    method: "POST",
    url: `/reseller/templates/${encodeURIComponent(entryId)}/purchase`,
    data: payload,
  });
}

/**
 * Attempt to purchase a reseller boost service.
 * Backend returns 503 NYXTECHS_BILLING_POLICY_REQUIRED while NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false.
 */
export async function purchaseResellerBoostService(
  entryId: string,
  payload: {
    link: string;
    quantity: number;
    idempotencyKey?: string;
  }
): Promise<unknown> {
  return apiRequest({
    method: "POST",
    url: `/reseller/boost-services/${encodeURIComponent(entryId)}/purchase`,
    data: payload,
  });
}

