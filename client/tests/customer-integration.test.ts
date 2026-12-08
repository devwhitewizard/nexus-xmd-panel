import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  ApiClientError,
  axiosInstance,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
  setUnauthorizedHandler,
} from "@/services/apiClient";
import {
  deployCustomBot,
  listMyCustomBotDeployments,
  listPublicCustomBots,
} from "@/services/customBots.service";
import {
  getNyxTechsBoostServices,
  getNyxTechsBotTemplates,
} from "@/services/nyxtechs.service";
import {
  listResellerBoostServices,
  listResellerTemplates,
  purchaseResellerTemplate,
} from "@/services/reseller.service";
import { formatOrderCharge, getMyOrders, getMyTransactions } from "@/services/orders.service";
import { listBots } from "@/services/bots.service";
import {
  getCustomerPackages,
  listCustomerServers,
  sendServerPowerAction,
} from "@/services/panels.service";

type MockAdapterFn = (config: {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  data?: unknown;
  params?: Record<string, unknown>;
}) => Promise<{
  data: unknown;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  config: Record<string, unknown>;
}>;

function setMockAdapter(fn: MockAdapterFn) {
  axiosInstance.defaults.adapter = fn as unknown as typeof axiosInstance.defaults.adapter;
}

describe("Customer Frontend API Client & Service Integrations", () => {
  beforeEach(() => {
    clearStoredToken();
    setUnauthorizedHandler(null);
  });

  it("attaches Bearer token from storage and clears token on 401 unauthorized", async () => {
    setStoredToken("jwt-test-token-123");
    let capturedAuth: string | undefined;
    let unauthorizedCalled = false;

    setUnauthorizedHandler(() => {
      unauthorizedCalled = true;
    });

    setMockAdapter(async (config) => {
      capturedAuth = config.headers?.Authorization;
      const err = new Error("Unauthorized") as Error & {
        response?: { status: number; data: unknown };
      };
      err.response = {
        status: 401,
        data: {
          success: false,
          message: "Token expired",
          error: { code: "TOKEN_EXPIRED", details: {} },
        },
      };
      throw err;
    });

    await assert.rejects(
      () => listPublicCustomBots(),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.statusCode === 401 &&
        err.code === "TOKEN_EXPIRED"
    );

    assert.equal(capturedAuth, "Bearer jwt-test-token-123");
    assert.equal(unauthorizedCalled, true);
    assert.equal(getStoredToken(), null);
  });

  it("normalizes network failures into ApiClientError with NETWORK_ERROR", async () => {
    setMockAdapter(async () => {
      throw new Error("ECONNREFUSED");
    });

    await assert.rejects(
      () => listBots(),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.statusCode === 0 &&
        err.code === "NETWORK_ERROR"
    );
  });

  it("loads published custom bots and handles 503 CUSTOM_BOT_RUNTIME_UNAVAILABLE", async () => {
    setMockAdapter(async (config) => {
      if (config.url === "/custom-bots" && config.method?.toLowerCase() === "get") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: {
            success: true,
            message: "ok",
            data: {
              bots: [
                {
                  id: "bot-1",
                  name: "Custom Bot",
                  slug: "custom-bot",
                  description: "Desc",
                  category: "general",
                  icon_url: null,
                  status: "published",
                  is_available: true,
                  runtime_type: "nodejs",
                  runtime_version: "20",
                  entry_point: "index.js",
                  current_version_id: "ver-1",
                  current_version_number: 1,
                  current_version_label: "1.0.0",
                  min_resources: { cpu_millicores: 250, memory_mb: 256, storage_mb: 512 },
                  selling_price: 300,
                  currency: "KES",
                  deployment_available: false,
                  deployment_runtime_key: "disabled",
                  published_at: "2026-12-07T00:00:00Z",
                },
              ],
            },
          },
        };
      }

      const err = new Error("Runtime unavailable") as Error & {
        response?: { status: number; data: unknown };
      };
      err.response = {
        status: 503,
        data: {
          success: false,
          message: "Custom bot runtime unavailable",
          error: { code: "CUSTOM_BOT_RUNTIME_UNAVAILABLE", details: {} },
        },
      };
      throw err;
    });

    const bots = await listPublicCustomBots();
    assert.equal(bots.length, 1);
    assert.equal(bots[0].deployment_available, false);

    await assert.rejects(
      () => deployCustomBot("bot-1"),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.statusCode === 503 &&
        err.code === "CUSTOM_BOT_RUNTIME_UNAVAILABLE"
    );
  });

  it("loads customer-owned custom bot deployments", async () => {
    setMockAdapter(async (config) => ({
      status: 200,
      statusText: "OK",
      headers: {},
      config: config as Record<string, unknown>,
      data: {
        success: true,
        message: "ok",
        data: {
          deployments: [
            {
              id: "dep-1",
              user_id: "user-1",
              order_id: "ord-1",
              bot_id: "bot-1",
              version_id: "ver-1",
              runtime_key: "disabled",
              external_runtime_id: null,
              status: "failed",
              pricing_snapshot: { customer_selling_price: 300, customer_currency: "KES" },
              error_code: null,
              error_message: null,
              last_status_at: null,
              created_at: "2026-12-07T00:00:00Z",
              updated_at: "2026-12-07T00:00:00Z",
            },
          ],
        },
      },
    }));

    const deps = await listMyCustomBotDeployments();
    assert.equal(deps.length, 1);
    assert.equal(deps[0].id, "dep-1");
  });

  it("handles 503 NYXTECHS_DISABLED and 503 NYXTECHS_BILLING_POLICY_REQUIRED", async () => {
    setMockAdapter(async (config) => {
      if (config.url === "/reseller/templates") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: {
            success: true,
            message: "ok",
            data: {
              templates: [
                {
                  id: "tpl-1",
                  name: "Managed Bot",
                  slug: "managed-bot",
                  description: null,
                  category: "bot-template",
                  icon_url: null,
                  selling_price: "350.0000",
                  currency: "KES",
                  is_enabled: true,
                  created_at: "2026-12-07T00:00:00Z",
                },
              ],
            },
          },
        };
      }

      if (config.url === "/reseller/boost-services") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: { success: true, message: "ok", data: { services: [] } },
        };
      }

      const code =
        config.url?.includes("/purchase")
          ? "NYXTECHS_BILLING_POLICY_REQUIRED"
          : "NYXTECHS_DISABLED";

      const err = new Error(code) as Error & {
        response?: { status: number; data: unknown };
      };
      err.response = {
        status: 503,
        data: {
          success: false,
          message: code,
          error: { code, details: {} },
        },
      };
      throw err;
    });

    const resellerTemplates = await listResellerTemplates();
    assert.equal(resellerTemplates.length, 1);
    assert.equal((await listResellerBoostServices()).length, 0);

    await assert.rejects(
      () => getNyxTechsBotTemplates(),
      (err: unknown) => err instanceof ApiClientError && err.code === "NYXTECHS_DISABLED"
    );

    await assert.rejects(
      () => getNyxTechsBoostServices(),
      (err: unknown) => err instanceof ApiClientError && err.code === "NYXTECHS_DISABLED"
    );

    await assert.rejects(
      () =>
        purchaseResellerTemplate("tpl-1", {
          botName: "mybot",
          sessionVar: "sec",
          months: 1,
        }),
      (err: unknown) =>
        err instanceof ApiClientError && err.code === "NYXTECHS_BILLING_POLICY_REQUIRED"
    );
  });

  it("formats currency-aware order charges from pricing_snapshot and falls back to charged_xd", () => {
    assert.equal(
      formatOrderCharge({
        id: "1",
        bot_id: null,
        service_type: "nyxtechs_reseller_template",
        status: "completed",
        days: null,
        charged_xd: "350.0000",
        currency: "KES",
        pricing_snapshot: { customer_selling_price: 350, customer_currency: "KES" },
        error_message: null,
        created_at: "2026-12-07T00:00:00Z",
      }),
      "350.00 KES"
    );

    assert.equal(
      formatOrderCharge({
        id: "2",
        bot_id: null,
        service_type: "bot_deploy",
        status: "completed",
        days: 30,
        charged_xd: 25,
        error_message: null,
        created_at: "2026-12-07T00:00:00Z",
      }),
      "25 XD"
    );

    assert.equal(
      formatOrderCharge({
        id: "3",
        bot_id: null,
        service_type: "bot_deploy",
        status: "failed",
        days: null,
        charged_xd: null,
        error_message: null,
        created_at: "2026-12-07T00:00:00Z",
      }),
      "—"
    );
  });

  it("preserves existing packages, servers, power, orders, and transactions services", async () => {
    setMockAdapter(async (config) => {
      if (config.url === "/panels/packages") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: { success: true, message: "ok", data: { packages: [{ id: "pkg-1", name: "Starter" }] } },
        };
      }
      if (config.url === "/panels/servers") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: { success: true, message: "ok", data: { total: 1, limit: 10, offset: 0, servers: [{ id: "srv-1" }] } },
        };
      }
      if (config.url === "/panels/servers/srv-1/power/restart") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: { success: true, message: "ok", data: { server_id: "srv-1", signal: "restart", accepted: true } },
        };
      }
      if (config.url === "/orders") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: { success: true, message: "ok", data: { orders: [{ id: "ord-1" }] } },
        };
      }
      if (config.url === "/transactions") {
        return {
          status: 200,
          statusText: "OK",
          headers: {},
          config: config as Record<string, unknown>,
          data: { success: true, message: "ok", data: { transactions: [{ id: "tx-1", amount: 100, currency: "KES" }] } },
        };
      }
      throw new Error(`Unexpected URL: ${config.url}`);
    });

    assert.equal((await getCustomerPackages()).length, 1);
    assert.equal((await listCustomerServers()).total, 1);
    assert.equal((await sendServerPowerAction("srv-1", "restart")).accepted, true);
    assert.equal((await getMyOrders()).length, 1);
    assert.equal((await getMyTransactions()).length, 1);
  });
});

