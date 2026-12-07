import { apiRequest } from "@/services/apiClient";

export interface OrderPricingSnapshot {
  customer_selling_price?: number;
  customer_currency?: string;
  pricing_source?: string;
  captured_at?: string;
}

export interface CustomerOrder {
  id: string;
  bot_id: string | null;
  service_type: string;
  status: string;
  days: number | null;
  charged_xd: string | number | null;
  currency?: string | null;
  pricing_snapshot?: OrderPricingSnapshot | null;
  error_message: string | null;
  created_at: string;
}

/**
 * Format an order's customer-facing charge using pricing_snapshot when present,
 * falling back to legacy charged_xd + currency/XD.
 */
export function formatOrderCharge(order: CustomerOrder): string {
  const snapshotPrice = order.pricing_snapshot?.customer_selling_price;
  const snapshotCurrency = order.pricing_snapshot?.customer_currency;
  if (snapshotPrice !== undefined && snapshotPrice !== null) {
    return `${Number(snapshotPrice).toFixed(2)} ${snapshotCurrency || order.currency || "KES"}`;
  }
  if (order.charged_xd !== null && order.charged_xd !== undefined) {
    return `${order.charged_xd} ${order.currency || "XD"}`;
  }
  return "—";
}

export interface CustomerTransaction {
  id: string;
  order_id: string | null;
  ledger_type: string;
  direction: string;
  amount: string | number;
  currency: string;
  balance_after: string | number | null;
  status: string;
  description: string | null;
  created_at: string;
}

export async function getMyOrders(): Promise<CustomerOrder[]> {
  const data = await apiRequest<{ orders: CustomerOrder[] }>({
    method: "GET",
    url: "/orders",
  });
  return data.orders || [];
}

export async function getMyTransactions(): Promise<CustomerTransaction[]> {
  const data = await apiRequest<{ transactions: CustomerTransaction[] }>({
    method: "GET",
    url: "/transactions",
  });
  return data.transactions || [];
}

