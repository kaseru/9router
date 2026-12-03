/**
 * #4739 — requests to the first-party `anthropic` provider (API key) must not
 * carry any Claude Code identity, or Anthropic bills them as Claude Code traffic
 * (promotional credits skipped → "credit balance is too low").
 *
 * Builds the real outbound request (translateRequest + DefaultExecutor.buildHeaders)
 * and checks headers + body. The OAuth `claude` provider must keep its identity.
 */

import { describe, it, expect } from "vitest";
import { translateRequest } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { DefaultExecutor } from "../../open-sse/executors/default.js";
import { CLAUDE_SYSTEM_PROMPT } from "../../open-sse/config/appConstants.js";

const MODEL = "claude-sonnet-4-20250514";
const CLAUDE_CODE_BETA = "claude-code-20250219";

const TOOLS = [
  { type: "function", function: { name: "get_weather", description: "Weather", parameters: { type: "object", properties: { city: { type: "string" } } } } },
  { type: "function", function: { name: "search_docs", parameters: { type: "object", properties: {} } } },
];

function openaiBody(extra = {}) {
  return {
    model: MODEL,
    messages: [
      { role: "system", content: "You are a helpful assistant." },
      { role: "user", content: "Hello" },
    ],
    ...extra,
  };
}

function buildOutbound(provider, body, { apiKey = "sk-ant-api03-test", rawHeaders = {}, sourceFormat = FORMATS.OPENAI } = {}) {
  const stream = body.stream === true;
  const credentials = { apiKey, rawHeaders };
  const translated = translateRequest(sourceFormat, FORMATS.CLAUDE, MODEL, structuredClone(body), stream, credentials, provider);
  const headers = new DefaultExecutor(provider).buildHeaders(credentials, stream, undefined, MODEL, translated);
  return { headers, body: translated };
}

const betaFlags = (headers) => {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === "anthropic-beta");
  return key ? headers[key].split(",").map((s) => s.trim()).filter(Boolean) : [];
};
const headerValue = (headers, name) => {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
};
const systemTexts = (body) =>
  body.system === undefined ? [] : typeof body.system === "string" ? [body.system] : body.system.map((b) => b.text || "");

function expectNoClaudeCodeIdentity({ headers, body }) {
  expect(betaFlags(headers)).not.toContain(CLAUDE_CODE_BETA);
  expect(systemTexts(body).some((t) => t.includes("You are Claude Code"))).toBe(false);
  expect(systemTexts(body).some((t) => t.includes("x-anthropic-billing-header"))).toBe(false);
  expect(headerValue(headers, "x-app")).toBeUndefined();
  expect(String(headerValue(headers, "user-agent") || "")).not.toMatch(/claude-cli|claude-code/i);
}

describe("anthropic (API key) — no Claude Code identity (#4739)", () => {
  it("1. plain OpenAI chat request", () => {
    const out = buildOutbound("anthropic", openaiBody());
    expectNoClaudeCodeIdentity(out);
    // Other beta flags and the client's system prompt survive.
    expect(betaFlags(out.headers)).toContain("interleaved-thinking-2025-05-14");
    expect(systemTexts(out.body)).toContain("You are a helpful assistant.");
    expect(out.headers["x-api-key"]).toBe("sk-ant-api03-test");
  });

  it("2. streaming request", () => {
    const out = buildOutbound("anthropic", openaiBody({ stream: true }));
    expectNoClaudeCodeIdentity(out);
    expect(out.body.stream).toBe(true);
    expect(systemTexts(out.body)).toContain("You are a helpful assistant.");
  });

  it("3. request with tools keeps tool names unchanged and adds no decoys", () => {
    const out = buildOutbound("anthropic", openaiBody({ stream: true, tools: TOOLS }));
    expectNoClaudeCodeIdentity(out);
    expect(out.body.tools.map((t) => t.name)).toEqual(["get_weather", "search_docs"]);
  });

  it("3b. tools without a client system message → no system identity block at all", () => {
    const out = buildOutbound("anthropic", {
      model: MODEL,
      messages: [{ role: "user", content: "Hi" }],
      tools: TOOLS,
    });
    expectNoClaudeCodeIdentity(out);
    expect(out.body.system).toBeUndefined();
  });

  it("4. client anthropic-beta: claude-code-20250219,foo → only foo is added", () => {
    const out = buildOutbound("anthropic", openaiBody({ tools: TOOLS }), {
      rawHeaders: { "anthropic-beta": "claude-code-20250219,foo" },
    });
    const flags = betaFlags(out.headers);
    expect(flags).not.toContain(CLAUDE_CODE_BETA);
    expect(flags).toContain("foo");
    expect(flags).toEqual(["interleaved-thinking-2025-05-14", "foo"]);
  });

  it("native Claude source (Claude Code client) → identity block and billing header stripped, rest kept", () => {
    const out = buildOutbound("anthropic", {
      model: MODEL,
      system: [
        { type: "text", text: "x-anthropic-billing-header: cc_version=2.1.0.abc; cc_entrypoint=cli; cch=12345;" },
        { type: "text", text: CLAUDE_SYSTEM_PROMPT },
        { type: "text", text: "Project rules here." },
      ],
      messages: [{ role: "user", content: "Hi" }],
      tools: [{ name: "Read", description: "read", input_schema: { type: "object", properties: {} } }],
    }, { sourceFormat: FORMATS.CLAUDE });
    expectNoClaudeCodeIdentity(out);
    expect(systemTexts(out.body)).toEqual(["Project rules here."]);
    expect(out.body.tools.map((t) => t.name)).toEqual(["Read"]);
  });
});

describe("claude (OAuth) — Claude Code identity unchanged", () => {
  it("5. keeps claude-code-20250219 beta and the identity system block", () => {
    const out = buildOutbound("claude", openaiBody({ tools: TOOLS }), { apiKey: "sk-ant-oat01-test" });
    expect(betaFlags(out.headers)).toContain(CLAUDE_CODE_BETA);
    expect(systemTexts(out.body)).toContain(CLAUDE_SYSTEM_PROMPT);
    expect(headerValue(out.headers, "x-app")).toBe("cli");
  });
});
