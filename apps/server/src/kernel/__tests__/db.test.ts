import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sqliteUrl } from "../db.js";

describe("kernel/db: URL SQLite", () => {
  it("mặc định một kết nối, giữ nguyên đường dẫn có khoảng trắng", () => {
    assert.equal(sqliteUrl("file:/Users/a/Application Support/mrd.db"), "file:/Users/a/Application Support/mrd.db?connection_limit=1&pool_timeout=120");
  });
  it("không ghi đè tham số người dùng đặt", () => {
    assert.equal(sqliteUrl("file:a.db?connection_limit=3"), "file:a.db?connection_limit=3&pool_timeout=120");
  });
});
