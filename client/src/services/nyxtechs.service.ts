import { apiRequest } from "@/services/apiClient";

export interface NyxTechsTemplate {
  id?: string;
  botTemplateId?: string;
  name?: string;
  description?: string;
  category?: string;
  price?: number;
  priceTx?: number;
  [key: string]: unknown;
}

export interface NyxTechsBoostService {
  id?: string | number;
  serviceId?: string | number;
  service?: string | number;
  name?: string;
  category?: string;
  min?: number;
  max?: number;
  rate?: number;
  price?: number;
  currency?: string;
  [key: string]: unknown;
}

/**
 * Retrieve direct NyxTechs bot templates (requires NYXTECHS_ENABLED=true on backend).
 */
export async function getNyxTechsBotTemplates(): Promise<NyxTechsTemplate[]> {
  const data = await apiRequest<{ templates: NyxTechsTemplate[] | { templates?: NyxTechsTemplate[] } }>({
    method: "GET",
    url: "/nyxtechs/bot-templates",
  });
  if (Array.isArray(data.templates)) return data.templates;
  if (data.templates && Array.isArray(data.templates.templates)) return data.templates.templates;
  return [];
}

/**
 * Retrieve direct NyxTechs boost services (12-minute backend cache).
 */
export async function getNyxTechsBoostServices(params?: {
  search?: string;
  category?: string;
  currency?: string;
}): Promise<{ currency: string | null; services: NyxTechsBoostService[]; cached?: boolean }> {
  return apiRequest({
    method: "GET",
    url: "/nyxtechs/boost/services",
    params,
  });
}

/**
 * Retrieve direct NyxTechs boost categories (12-minute backend cache).
 */
export async function getNyxTechsBoostCategories(): Promise<{
  categories: string[];
  cached?: boolean;
}> {
  return apiRequest({
    method: "GET",
    url: "/nyxtechs/boost/categories",
  });
}

