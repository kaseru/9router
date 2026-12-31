import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Handlers must reject on their own, so skipping the proxy (#6348) is not enough to get in.
const saved = {
  DATA_DIR: process.env.DATA_DIR,
  JWT_SECRET: process.env.JWT_SECRET,
  NINEROUTER_PEER_TOKEN: process.env.NINEROUTER_PEER_TOKEN,
};
const PEER = "peer-token-route-level-auth";
let tempDir, routes, db, session;

const ctx = { params: Promise.resolve({ id: "some-id" }) };
const req = (method, headers = {}, body) =>
  new Request("http://localhost/api/x", {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-route-auth-"));
  process.env.DATA_DIR = tempDir;
  process.env.JWT_SECRET = "route-level-auth-test-secret";
  process.env.NINEROUTER_PEER_TOKEN = PEER;
  delete global._dbAdapter;
  vi.resetModules();
  routes = {
    key: await import("@/app/api/keys/[id]/route.js"),
    providers: await import("@/app/api/providers/route.js"),
    provider: await import("@/app/api/providers/[id]/route.js"),
    reset: await import("@/app/api/auth/reset-password/route.js"),
  };
  db = await import("@/lib/localDb");
  const { createDashboardAuthToken } = await import("@/lib/auth/dashboardSession");
  session = { cookie: `auth_token=${await createDashboardAuthToken()}` };
});

beforeEach(() => db.updateSettings({ requireLogin: true, password: "stored-hash" }));

afterAll(() => {
  global._dbAdapter?.instance?.close?.();
  delete global._dbAdapter;
  fs.rmSync(tempDir, { recursive: true, force: true });
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("route-level auth without the proxy", () => {
  it.each([
    ["key", "GET"], ["key", "PUT"], ["key", "DELETE"],
    ["providers", "GET"], ["providers", "POST"],
    ["provider", "GET"], ["provider", "PUT"], ["provider", "DELETE"],
  ])("%s %s rejects anonymous and forged-token callers", async (name, method) => {
    const body = method === "PUT" || method === "POST" ? {} : undefined;
    expect((await routes[name][method](req(method, {}, body), ctx)).status).toBe(401);
    expect((await routes[name][method](req(method, { "x-9r-cli-token": "junk" }, body), ctx)).status).toBe(401);
  });

  it("lets a valid session through", async () => {
    expect((await routes.providers.GET(req("GET", session))).status).toBe(200);
    expect((await routes.key.GET(req("GET", session), ctx)).status).toBe(404);
    expect((await routes.provider.GET(req("GET", session), ctx)).status).toBe(404);
  });
});

describe("reset-password", () => {
  const local = { "x-9r-peer-token": PEER, "x-9r-real-ip": "127.0.0.1" };

  it("does not accept requireLogin=false as a credential", async () => {
    await db.updateSettings({ requireLogin: false });
    expect((await routes.reset.POST(req("POST", local))).status).toBe(403);
    expect((await db.getSettings()).password).toBe("stored-hash");
  });

  it("accepts a local request with a real session", async () => {
    expect((await routes.reset.POST(req("POST", { ...local, ...session }))).status).toBe(200);
    expect((await db.getSettings()).password).toBeNull();
  });
});
