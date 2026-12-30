import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codexActivity, createCodexEventReader } from "../domain/codex-events.js";

// Mẫu rút từ đầu ra thật của `codex exec --json` (0.179).
const SAMPLE = [
  '{"type":"thread.started","thread_id":"t1"}',
  '{"type":"turn.started"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"I’ll look up the word.","phase":"commentary"}}',
  '{"type":"item.started","item":{"id":"item_1","type":"tool_call","tool":"exec"}}',
  '{"type":"item.started","item":{"id":"item_3","type":"mcp_tool_call","server":"mrd","tool":"secret_word","arguments":{"a":1},"result":null,"error":null,"status":"in_progress"}}',
  '{"type":"item.completed","item":{"id":"item_3","type":"mcp_tool_call","server":"mrd","tool":"secret_word","arguments":{"a":1},"result":{"content":[{"type":"text","text":"pineapple-42"}],"structured_content":null},"error":null,"status":"completed"}}',
  '{"type":"item.completed","item":{"id":"item_4","type":"agent_message","text":"pineapple-42","phase":"final_answer"}}',
  '{"type":"turn.completed","usage":{"input_tokens":36893,"cached_input_tokens":33972,"cache_write_input_tokens":0,"output_tokens":83,"reasoning_output_tokens":0}}',
];

describe("createCodexEventReader", () => {
  it("gom lời dẫn, tool, câu trả lời cuối và token từ luồng sự kiện", () => {
    const r = createCodexEventReader();
    const changed = SAMPLE.map((l) => r.feed(l));
    assert.deepEqual(changed, [false, false, true, false, true, true, false, false]);
    assert.equal(r.final, "pineapple-42");
    assert.deepEqual(r.steps, [
      { kind: "thinking", text: "I’ll look up the word." },
      { kind: "tool", id: "item_3", name: "secret_word", input: { a: 1 }, output: "pineapple-42", error: false },
    ]);
    // input_tokens của Codex gồm cả phần cache đọc → tách ra.
    assert.deepEqual(r.tokens, { inputTokens: 2921, outputTokens: 83, cacheReadTokens: 33972, cacheWriteTokens: 0 });
  });

  it("tool bị từ chối được đánh dấu lỗi và giữ thông báo", () => {
    const r = createCodexEventReader();
    r.feed('{"type":"item.started","item":{"id":"x","type":"mcp_tool_call","tool":"edit_summary_comment","arguments":{}}}');
    r.feed('{"type":"item.completed","item":{"id":"x","type":"mcp_tool_call","tool":"edit_summary_comment","arguments":{},"result":null,"error":{"message":"MCP tool call requires approval"},"status":"failed"}}');
    const st = r.steps[0]!;
    assert.ok(st.kind === "tool" && st.error === true && /requires approval/.test(st.output ?? ""));
  });

  it("không có phase final_answer thì lấy tin nhắn cuối; bỏ qua dòng rác; ghi nhận lỗi", () => {
    const r = createCodexEventReader();
    assert.equal(r.feed("WARNING: not json"), false);
    r.feed('{"type":"item.completed","item":{"id":"a","type":"agent_message","text":"Xin chào"}}');
    assert.equal(r.final, "Xin chào");
    r.feed('{"type":"turn.failed","error":{"message":"rate limit"}}');
    assert.equal(r.error, "rate limit");
  });
});

it("lấy lệnh Codex đã chạy làm nhật ký, bỏ câu trả lời JSON cuối", () => {
  assert.deepEqual(codexActivity('{"type":"item.started","item":{"id":"c","type":"command_execution","command":"bash -lc \'cat docs/a.md\'"}}'), { kind: "tool", message: "Chạy: bash -lc 'cat docs/a.md'" });
  assert.equal(codexActivity('{"type":"item.completed","item":{"type":"agent_message","text":"{\\"summary\\":1}"}}'), null);
  assert.equal(codexActivity("không phải JSON"), null);
});
