import { apiRequest } from "@/services/apiClient";

export interface PanelPlan {
  id: string;
  name: string;
  ram: string;
  price_xd: number;
  price_ksh?: number;
  price_local?: number;
  local_currency?: string;
  local_symbol?: string;
  local_formatted?: string;
}

export interface PanelPlansPayload {
  billing_currency?: string;
  local_currency?: string;
  local_symbol?: string;
  note?: string;
  plans: PanelPlan[];
}

export interface PanelServerRecord {
  id: string;
  user_id: string;
  bwm_panel_id: string | null;
  plan_id: string;
  plan_name: string | null;
  panel_url: string | null;
  username: string;
  status: string;
  created_at: string;
}

export interface ProvisionPanelResult {
  server: PanelServerRecord;
  panel_credentials: {
    panel_url: string | null;
    username: string;
    password?: string;
  };
  billing: {
    order_id: string;
    charged_xd: number | null;
    balance_after: number | null;
  };
}

export interface CustomerPackage {
  id: string;
  name: string;
  description: string | null;
  price: string | number;
  currency: string;
  memory_mb: number;
  disk_mb: number;
  cpu_percent: number;
  swap_mb: number;
  io_weight: number;
  database_limit: number;
  backup_limit: number;
  allocation_limit: number;
  available: boolean;
  created_at: string;
}

export interface CustomerServer {
  id: string;
  order_id: string | null;
  package_id: string | null;
  provider_key: string;
  server_name: string;
  plan_id: string;
  plan_name: string | null;
  panel_url: string | null;
  username: string;
  status: string;
  external_server_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProviderCapabilities {
  testConnection: boolean;
  discoverResources: boolean;
  provisionServer: boolean;
  getServerDetails: boolean;
  setPowerState: boolean;
  getServerResources: boolean;
}

export interface CustomerServerDetailsPayload {
  server: CustomerServer;
  package: {
    id: string;
    name: string;
    memory_mb: number;
    disk_mb: number;
    cpu_percent: number;
  } | null;
  capabilities: ProviderCapabilities;
  live_status: "available" | "unavailable" | "unsupported";
  live_details: Record<string, unknown> | null;
}

export interface ServerResourcesPayload {
  server_id: string;
  resources: {
    current_state: string | null;
    is_suspended: boolean | null;
    resources: {
      memory_bytes: number | null;
      cpu_absolute: number | null;
      disk_bytes: number | null;
      network_rx_bytes: number | null;
      network_tx_bytes: number | null;
      uptime: number | null;
    };
  };
}

export interface ProvisioningLogRecord {
  id: string;
  order_id: string;
  server_id: string | null;
  provider_key: string;
  idempotency_key: string;
  status: "pending" | "processing" | "successful" | "failed" | "uncertain";
  external_server_id: string | null;
  error_code: string | null;
  error_message: string | null;
  attempt_count: number;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export async function getPanelPlans(): Promise<PanelPlansPayload> {
  return apiRequest<PanelPlansPayload>({
    method: "GET",
    url: "/panels/plans",
  });
}

export async function listMyPanels(): Promise<PanelServerRecord[]> {
  const data = await apiRequest<{ servers: PanelServerRecord[] }>({
    method: "GET",
    url: "/panels",
  });
  return data.servers || [];
}

export async function provisionPanel(payload: {
  username: string;
  password: string;
  plan: string;
}): Promise<ProvisionPanelResult> {
  return apiRequest<ProvisionPanelResult>({
    method: "POST",
    url: "/panels/provision",
    data: payload,
  });
}

export async function getCustomerPackages(): Promise<CustomerPackage[]> {
  const data = await apiRequest<{ packages: CustomerPackage[] }>({
    method: "GET",
    url: "/panels/packages",
  });
  return data.packages || [];
}

export async function getCustomerPackageById(id: string): Promise<CustomerPackage> {
  const data = await apiRequest<{ package: CustomerPackage }>({
    method: "GET",
    url: `/panels/packages/${encodeURIComponent(id)}`,
  });
  return data.package;
}

export async function listCustomerServers(params?: {
  status?: string;
  provider_key?: string;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; limit: number; offset: number; servers: CustomerServer[] }> {
  return apiRequest<{
    total: number;
    limit: number;
    offset: number;
    servers: CustomerServer[];
  }>({
    method: "GET",
    url: "/panels/servers",
    params,
  });
}

export async function getCustomerServerDetails(
  id: string
): Promise<CustomerServerDetailsPayload> {
  return apiRequest<CustomerServerDetailsPayload>({
    method: "GET",
    url: `/panels/servers/${encodeURIComponent(id)}`,
  });
}

export async function sendServerPowerAction(
  id: string,
  signal: "start" | "stop" | "restart"
): Promise<{ server_id: string; signal: string; accepted: boolean }> {
  return apiRequest<{ server_id: string; signal: string; accepted: boolean }>({
    method: "POST",
    url: `/panels/servers/${encodeURIComponent(id)}/power/${signal}`,
  });
}

export async function getCustomerServerResources(
  id: string
): Promise<ServerResourcesPayload> {
  return apiRequest<ServerResourcesPayload>({
    method: "GET",
    url: `/panels/servers/${encodeURIComponent(id)}/resources`,
  });
}

export async function provisionOrder(
  orderId: string,
  payload: { server_name?: string; password?: string }
): Promise<{
  idempotent_replay: boolean;
  provisioning: ProvisioningLogRecord;
  server: CustomerServer;
}> {
  return apiRequest({
    method: "POST",
    url: `/panels/orders/${encodeURIComponent(orderId)}/provision`,
    data: payload,
  });
}

export async function getOrderProvisioningStatus(orderId: string): Promise<{
  order_id: string;
  provisioning: ProvisioningLogRecord | null;
  server: CustomerServer | null;
}> {
  return apiRequest({
    method: "GET",
    url: `/panels/orders/${encodeURIComponent(orderId)}/provisioning-status`,
  });
}
