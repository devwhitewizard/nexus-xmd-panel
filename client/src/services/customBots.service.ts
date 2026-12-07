import { apiRequest } from "@/services/apiClient";

export interface CustomBotPublic {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  icon_url: string | null;
  status: string;
  is_available: boolean;
  runtime_type: string;
  runtime_version: string;
  entry_point: string;
  current_version_id: string | null;
  current_version_number: number | null;
  current_version_label: string | null;
  min_resources: {
    cpu_millicores: number;
    memory_mb: number;
    storage_mb: number;
  };
  selling_price: number;
  currency: string;
  deployment_available: boolean;
  deployment_runtime_key: string;
  published_at: string | null;
}

export interface CustomBotDeployment {
  id: string;
  user_id: string;
  order_id: string | null;
  bot_id: string;
  version_id: string;
  bot_name?: string;
  bot_slug?: string;
  version_number?: number;
  version_label?: string;
  runtime_key: string;
  external_runtime_id: string | null;
  status: "pending" | "processing" | "successful" | "failed" | "uncertain" | "stopped";
  pricing_snapshot: {
    customer_selling_price?: number;
    customer_currency?: string;
    [key: string]: unknown;
  };
  error_code: string | null;
  error_message: string | null;
  last_status_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * List published, available custom bots for customers.
 */
export async function listPublicCustomBots(params?: {
  category?: string;
  limit?: number;
  offset?: number;
}): Promise<CustomBotPublic[]> {
  const data = await apiRequest<{ bots: CustomBotPublic[] }>({
    method: "GET",
    url: "/custom-bots",
    params,
  });
  return data.bots || [];
}

/**
 * Get public details for a single published custom bot.
 */
export async function getPublicCustomBot(botId: string): Promise<CustomBotPublic> {
  const data = await apiRequest<{ bot: CustomBotPublic }>({
    method: "GET",
    url: `/custom-bots/${encodeURIComponent(botId)}`,
  });
  return data.bot;
}

/**
 * Request deployment of a published custom bot.
 * Backend returns 503 CUSTOM_BOT_RUNTIME_UNAVAILABLE when CUSTOM_BOT_RUNTIME_ENABLED=false.
 */
export async function deployCustomBot(
  botId: string,
  payload?: { versionId?: string; idempotencyKey?: string }
): Promise<{ order?: unknown; deployment?: CustomBotDeployment; idempotent_replay?: boolean }> {
  return apiRequest({
    method: "POST",
    url: `/custom-bots/${encodeURIComponent(botId)}/deploy`,
    data: payload || {},
  });
}

/**
 * List custom bot deployments owned by the authenticated customer.
 */
export async function listMyCustomBotDeployments(params?: {
  limit?: number;
  offset?: number;
}): Promise<CustomBotDeployment[]> {
  const data = await apiRequest<{ deployments: CustomBotDeployment[] }>({
    method: "GET",
    url: "/custom-bots/deployments",
    params,
  });
  return data.deployments || [];
}

/**
 * Get details for a single customer-owned custom bot deployment.
 */
export async function getMyCustomBotDeployment(
  deploymentId: string
): Promise<CustomBotDeployment> {
  const data = await apiRequest<{ deployment: CustomBotDeployment }>({
    method: "GET",
    url: `/custom-bots/deployments/${encodeURIComponent(deploymentId)}`,
  });
  return data.deployment;
}

/**
 * Perform a supported lifecycle action on a customer-owned deployment.
 */
export async function controlMyCustomBotDeployment(
  deploymentId: string,
  action: "stop" | "restart"
): Promise<unknown> {
  return apiRequest({
    method: "POST",
    url: `/custom-bots/deployments/${encodeURIComponent(deploymentId)}/${action}`,
  });
}

