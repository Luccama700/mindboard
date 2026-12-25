// Bug B8 (audit 2026-12-23, known-bugs F6): agents kept offering spawn_urc.
// The registered PC agent is offline and URC is
// retired; phone-steerable workers are started with `fleet run` instead. The
// tools stay registered while URC_OWNER_USER_ID is set, so their copy has to
// say so, or every agent that reads the tool list keeps proposing a session
// that cannot start.
//
// Like mcp-ai-state-enum.test.ts, this replays route.ts's real registration
// callback against a recording server.
import { beforeAll, describe, expect, test, vi } from "vitest";

import { URC_OFFLINE } from "@/app/lib/urc/preview";

type ToolConfig = { title?: string; description?: string };

const URC_TOOLS = ["spawn_urc", "get_urc_status", "list_urc_sessions", "stop_urc"];

const mocks = vi.hoisted(() => ({
  init: null as ((server: unknown) => void) | null,
}));

vi.mock("mcp-handler", () => ({
  createMcpHandler: (init: (server: unknown) => void) => {
    mocks.init = init;
    return () => new Response("stub");
  },
  withMcpAuth: (handler: unknown) => handler,
}));

const tools = new Map<string, ToolConfig>();

beforeAll(async () => {
  // Placeholder id: only its presence matters, it registers the URC tools.
  vi.stubEnv("URC_OWNER_USER_ID", "00000000-0000-4000-8000-000000000000");
  await import("@/app/api/mcp/[transport]/route");
  if (!mocks.init) throw new Error("route.ts did not call createMcpHandler");
  mocks.init({
    registerTool: (name: string, config: ToolConfig) => {
      tools.set(name, config);
    },
  });
  vi.unstubAllEnvs();
  // route.ts pulls in the whole MCP surface; a cold transform takes a while.
}, 60_000);

describe("URC tool copy says URC is retired", () => {
  test.each(URC_TOOLS)("%s is registered when a URC owner is set", (name) => {
    expect(tools.has(name)).toBe(true);
  });

  test.each(URC_TOOLS)("%s's description says retired and points at fleet run", (name) => {
    const description = tools.get(name)?.description ?? "";
    expect(description).toMatch(/^Retired\b/);
    expect(description).toMatch(/fleet run/);
  });

  test("spawn_urc tells agents not to offer it", () => {
    const config = tools.get("spawn_urc");
    expect(config?.title ?? "").toMatch(/^Retired/);
    expect(config?.description ?? "").toMatch(/do not offer/i);
  });

  test.each(URC_TOOLS)("%s's copy has no em or en dashes", (name) => {
    const config = tools.get(name);
    expect(`${config?.title ?? ""} ${config?.description ?? ""}`).not.toMatch(/[\u2013\u2014]/);
  });

  test("the offline error points at fleet run too", () => {
    expect(URC_OFFLINE).toMatch(/retired/i);
    expect(URC_OFFLINE).toMatch(/fleet run/);
  });
});
