import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { syncAvatars } from "../workflows/sync-avatars.js";

describe("syncAvatars", () => {
  it("lưu ảnh http(s); không có hoặc link lạ thì ghi là không có; lỗi mạng để lần sau", async () => {
    const urls: Record<string, string | null | Error> = { a: "https://gl/a.png", b: null, c: "javascript:alert(1)", d: new Error("down") };
    const saved: Record<string, string> = {};
    const m = {
      identity: {
        missingAvatar: async () => Object.keys(urls).map((id) => ({ id, identities: [{ platform: "gitlab", username: id }] })),
        setAvatar: async (id: string, url: string) => { saved[id] = url; },
      },
      scm: { isConfigured: () => true, userAvatar: async (_: string, u: string) => { const r = urls[u]; if (r instanceof Error) throw r; return r; } },
    } as unknown as Parameters<typeof syncAvatars>[0];
    await syncAvatars(m, { info() {}, warn() {}, error() {}, debug() {} } as unknown as Parameters<typeof syncAvatars>[1]);
    assert.deepEqual(saved, { a: "https://gl/a.png", b: "", c: "" });
  });
});
