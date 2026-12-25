import { beforeEach, describe, expect, test, vi } from "vitest";

// The iOS Instagram share sends the login-wall page (about 600 KB of HTML) as
// "Instagram.txt". Once /api/capture has pulled the reel link out of it, the
// page itself must not be written to Inbox/ as an attachment.

const mocks = vi.hoisted(() => ({
  createQuickNote: vi.fn(),
  inserts: [] as unknown[],
}));

vi.mock("@/utils/supabase/service", () => ({
  createServiceClient: () => ({
    from: () => ({
      insert: async (row: unknown) => {
        mocks.inserts.push(row);
        return { error: null };
      },
    }),
  }),
}));

vi.mock("@/app/lib/mcp/config", () => ({
  ownerUserId: () => "owner-1",
  userTimeZone: async () => "UTC",
  workerAllowedUserIds: () => ["owner-1"],
}));

vi.mock("@/app/lib/brain/vault", () => ({
  readVaultCredentials: async () => ({ repo: "example/vault", branch: "main", token: "t" }),
  revalidateVaultTree: () => {},
}));

vi.mock("@/app/lib/mcp/quick-note", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/app/lib/mcp/quick-note")>();
  return { ...real, createQuickNote: mocks.createQuickNote };
});

import { POST } from "@/app/api/capture/route";

const SECRET = "test-capture-secret";

function share(body: Record<string, unknown>): Request {
  return new Request("http://127.0.0.1/api/capture", {
    method: "POST",
    headers: {
      authorization: `Bearer ${SECRET}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function b64(text: string): string {
  return Buffer.from(text, "utf-8").toString("base64");
}

// A page dump past the 20k inline cap, with the reel link buried inside.
const loginWall =
  "<!DOCTYPE html><html lang=\"en\"><head><title>Instagram</title></head><body>" +
  "<div>".repeat(6_000) +
  '<link rel="canonical" href="https://www.instagram.com/reel/SampleCode1/?igsh=abc">' +
  "</div>".repeat(6_000) +
  "</body></html>";

beforeEach(() => {
  process.env.CAPTURE_SECRET = SECRET;
  mocks.inserts.length = 0;
  mocks.createQuickNote.mockReset();
  mocks.createQuickNote.mockResolvedValue({
    ok: true,
    value: { path: "Inbox/2026-01-02 0300 Instagram.md" },
  });
});

describe("/api/capture with an Instagram page dump", () => {
  test("drops the HTML attachment, keeps the reel link in the note, still queues the reel", async () => {
    const response = await POST(
      share({ file_name: "Instagram.txt", file_base64: b64(loginWall), source: "ios-share" }),
    );
    expect(response.status).toBe(200);

    expect(mocks.createQuickNote).toHaveBeenCalledTimes(1);
    const written = mocks.createQuickNote.mock.calls[0][1];
    expect(written.file).toBeNull();
    expect(written.fileText ?? null).toBeNull();
    expect(written.text).toContain("https://www.instagram.com/reel/SampleCode1/");

    expect(mocks.inserts).toHaveLength(1);
    expect(mocks.inserts[0]).toMatchObject({
      kind: "reel",
      payload: { shortcode: "SampleCode1" },
    });
  });

  test("drops a small HTML page too, instead of pasting it into the note", async () => {
    const small =
      '<!DOCTYPE html><html><body><a href="https://www.instagram.com/reel/SmallCode3/">x</a></body></html>';
    await POST(share({ file_name: "Instagram.txt", file_base64: b64(small) }));
    const written = mocks.createQuickNote.mock.calls[0][1];
    expect(written.file).toBeNull();
    expect(written.text).toBe("https://www.instagram.com/reel/SmallCode3/");
    expect(mocks.inserts[0]).toMatchObject({ kind: "reel", payload: { shortcode: "SmallCode3" } });
  });

  test("keeps a non-HTML attachment even when a reel link came along", async () => {
    const photo = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).toString("base64");
    await POST(
      share({
        text: "https://www.instagram.com/reel/SampleCode2/",
        file_name: "cover.png",
        file_base64: photo,
      }),
    );
    const written = mocks.createQuickNote.mock.calls[0][1];
    expect(written.file?.name).toBe("cover.png");
  });

  test("keeps an HTML attachment when no reel link was found in it", async () => {
    const page = "<!DOCTYPE html><html><body>" + "x".repeat(25_000) + "</body></html>";
    await POST(share({ file_name: "Saved page.txt", file_base64: b64(page) }));
    const written = mocks.createQuickNote.mock.calls[0][1];
    expect(written.file?.name).toBe("Saved page.txt");
    expect(mocks.inserts).toHaveLength(0);
  });
});
