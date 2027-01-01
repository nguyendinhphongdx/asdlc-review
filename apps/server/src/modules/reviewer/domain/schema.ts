import { z } from "zod";
import { AiBlockSchema, FindingSchema, OverviewResultSchema, RawReviewSchema, RuleCheckSchema, SEVERITIES, type RawReview, type Rubric } from "@mrd/contracts";

const nullable = (t: string) => ({ type: [t, "null"] });

const NODE = { type: "object", additionalProperties: false, required: ["id", "label", "sub", "group", "status", "evidence", "note"], properties: { id: { type: "string" }, label: { type: "string" }, sub: nullable("string"), group: nullable("string"), status: { type: "string", enum: ["added", "changed", "removed", "unchanged"] }, evidence: { type: "array", items: { type: "string" } }, note: nullable("string") } } as const;
const EDGE = { type: "object", additionalProperties: false, required: ["from", "to", "label", "status", "violation", "evidence"], properties: { from: { type: "string" }, to: { type: "string" }, label: nullable("string"), status: { type: "string", enum: ["added", "changed", "removed", "unchanged"] }, violation: { type: "boolean" }, evidence: { type: "array", items: { type: "string" } } } } as const;
const MESSAGE = { type: "object", additionalProperties: false, required: ["from", "to", "text", "reply", "evidence"], properties: { from: { type: "string" }, to: { type: "string" }, text: { type: "string" }, reply: { type: "boolean" }, evidence: { type: "array", items: { type: "string" } } } } as const;

/** JSON schema ở dạng strict (mọi field required, nullable) để dùng được với cả Claude lẫn Codex. */
export const REVIEW_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "intent", "findings", "strengths", "harnessUsed", "checks", "overview", "blocks", "mrKind", "mrKindReason", "behavior"],
  properties: {
    summary: { type: "string" },
    mrKind: nullable("string"),
    mrKindReason: nullable("string"),
    behavior: { type: ["string", "null"], enum: ["unchanged", "changed", "unsure", null] },
    intent: { type: "string" },
    strengths: { type: "array", items: { type: "string" } },
    harnessUsed: { type: "array", items: { type: "string" } },
    overview: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text", "bullets", "verdict"],
        properties: { id: { type: "string" }, text: { type: "string" }, bullets: { type: "array", items: { type: "string" } }, verdict: nullable("string") },
      },
    },
    blocks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "title", "nodes", "edges", "beforeNodes", "beforeEdges", "actors", "messages"],
        properties: { kind: { type: "string", enum: ["flow", "architecture", "sequence"] }, title: { type: "string" }, nodes: { type: "array", items: NODE }, edges: { type: "array", items: EDGE }, beforeNodes: { type: "array", items: NODE }, beforeEdges: { type: "array", items: EDGE }, actors: { type: "array", items: { type: "string" } }, messages: { type: "array", items: MESSAGE } },
      },
    },
    checks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ruleId", "status", "note"],
        properties: { ruleId: { type: "string" }, status: { type: "string", enum: ["pass", "fail", "na"] }, note: { type: "string" } },
      },
    },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "ruleId", "severity", "kind", "title", "file", "lineStart", "lineEnd", "why", "evidence", "suggestion", "question", "confidence"],
        properties: {
          category: { type: "string" },
          ruleId: nullable("string"),
          severity: { type: "string", enum: [...SEVERITIES] },
          kind: { type: "string", enum: ["issue", "question", "praise"] },
          title: { type: "string" },
          file: nullable("string"),
          lineStart: nullable("integer"),
          lineEnd: nullable("integer"),
          why: { type: "string" },
          evidence: nullable("string"),
          suggestion: nullable("string"),
          question: nullable("string"),
          confidence: { type: "number" },
        },
      },
    },
  },
} as const;

/** Lấy JSON từ văn bản (bỏ rào ```), kiểm tra bằng zod. */
export function parseReviewText(text: string): RawReview {
  return RawReviewSchema.parse(objectFromText(text));
}

const SEVERITY_ALIASES: Record<string, string> = { high: "major", medium: "minor", moderate: "minor", low: "nit", info: "nit", informational: "nit", warning: "minor", error: "major", severe: "critical", fatal: "blocker", trivial: "nit", suggestion: "nit" };
const CHECK_ALIASES: Record<string, string> = { "n/a": "na", "not applicable": "na", passed: "pass", ok: "pass", failed: "fail", violated: "fail" };

/** Sửa những sai lệch nhỏ hay gặp ở model không bị ép schema (mức độ viết hoa/đồng nghĩa, số ở dạng chuỗi, độ tin cậy 0–100). */
function coerceFinding(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const f = { ...(raw as Record<string, unknown>) };
  if (typeof f.severity === "string") { const v = f.severity.trim().toLowerCase(); f.severity = SEVERITY_ALIASES[v] ?? v; }
  if (typeof f.kind === "string") f.kind = f.kind.trim().toLowerCase();
  for (const k of ["lineStart", "lineEnd"]) if (typeof f[k] === "string" && /^\d+$/.test(f[k] as string)) f[k] = Number(f[k]);
  if (typeof f.confidence === "string" && f.confidence.trim() !== "" && !Number.isNaN(Number(f.confidence))) f.confidence = Number(f.confidence);
  if (typeof f.confidence === "number" && f.confidence > 1 && f.confidence <= 100) f.confidence /= 100;
  return f;
}
function coerceCheck(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const c = { ...(raw as Record<string, unknown>) };
  if (typeof c.status === "string") { const v = c.status.trim().toLowerCase(); c.status = CHECK_ALIASES[v] ?? v; }
  return c;
}

export interface LenientReview { review: RawReview; /** Số mục (finding, checklist, tổng quan, sơ đồ) sai định dạng đã bị bỏ. */ dropped: number }

/**
 * Đọc phản hồi review nhưng không để MỘT mục sai làm hỏng cả lượt: mục nào không hợp lệ thì bỏ và đếm lại.
 * Nếu quá nửa số finding sai thì coi là phản hồi hỏng và báo lỗi (để lượt gọi thử lại).
 */
export function parseReviewLenient(text: string): LenientReview {
  const o = objectFromText(text);
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("Phản hồi của AI không phải một đối tượng JSON");
  const obj = o as Record<string, unknown>;
  let dropped = 0;
  const keep = (key: string, schema: { safeParse: (x: unknown) => { success: boolean; data?: unknown } }, coerce?: (x: unknown) => unknown): unknown[] => {
    const arr = Array.isArray(obj[key]) ? (obj[key] as unknown[]) : [];
    const ok: unknown[] = [];
    for (const it of arr) { const p = schema.safeParse(coerce ? coerce(it) : it); if (p.success) ok.push(p.data); else dropped++; }
    if (key === "findings" && arr.length >= 2 && ok.length * 2 < arr.length) throw new Error(`${arr.length - ok.length}/${arr.length} finding sai định dạng`);
    return ok;
  };
  const strings = (key: string) => (Array.isArray(obj[key]) ? (obj[key] as unknown[]).filter((x): x is string => typeof x === "string") : []);
  const review = RawReviewSchema.parse({
    ...obj,
    summary: typeof obj.summary === "string" ? obj.summary : "",
    findings: keep("findings", FindingSchema, coerceFinding),
    checks: keep("checks", RuleCheckSchema, coerceCheck),
    overview: keep("overview", OverviewResultSchema),
    blocks: keep("blocks", AiBlockSchema),
    strengths: strings("strengths"),
    harnessUsed: strings("harnessUsed"),
  });
  return { review, dropped };
}

/** Chuẩn hoá: ruleId không có trong rubric → bỏ; category suy từ rubric; kẹp confidence. */
export function normalizeReview(review: RawReview, rubric: Rubric, repoRuleIds: string[] = []): RawReview {
  const repo = new Set(repoRuleIds);
  const ruleCat = new Map<string, string>();
  for (const c of rubric.categories) for (const r of c.criteria) ruleCat.set(r.id, c.id);
  const cats = new Set(rubric.categories.map((c) => c.id));
  const wanted = new Set((rubric.overview?.sections ?? []).filter((s) => s.enabled).map((s) => s.id));
  return {
    ...review,
    overview: review.overview.filter((o) => wanted.has(o.id)),
    checks: review.checks.filter((c) => ruleCat.has(c.ruleId) || repo.has(c.ruleId)),
    findings: review.findings.map((f) => {
      const ruleId = f.ruleId && (ruleCat.has(f.ruleId) || repo.has(f.ruleId)) ? f.ruleId : null;
      const category = ruleId && ruleCat.has(ruleId) ? ruleCat.get(ruleId)! : cats.has(f.category) ? f.category : rubric.categories[0]?.id ?? f.category;
      return { ...f, ruleId, category, confidence: Math.min(1, Math.max(0, f.confidence)) };
    }),
  };
}

/** T2: mô tả thiết kế hiện tại của một khu vực. */
export const UNDERSTAND_JSON_SCHEMA = { type: "object", additionalProperties: false, required: ["text"], properties: { text: { type: "string" } } } as const;
/** T3: đánh giá thiết kế của MR. */
export const DESIGN_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "summary", "concerns", "focus", "splitSuggestion"],
  properties: {
    verdict: { type: "string", enum: ["accept", "conditional", "rework"] },
    summary: { type: "string" },
    concerns: { type: "array", items: { type: "object", additionalProperties: false, required: ["area", "severity", "text", "file", "evidence"], properties: { area: nullable("string"), severity: { type: "string", enum: ["info", "minor", "major"] }, text: { type: "string" }, file: nullable("string"), evidence: nullable("string") } } },
    focus: { type: "array", items: { type: "string" } },
    splitSuggestion: { type: "string" },
  },
} as const;

const objectFromText = (text: string): unknown => {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) t = fence[1].trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Không tìm thấy JSON trong phản hồi của AI");
  const body = t.slice(start, end + 1);
  try { return JSON.parse(body); } catch (err) {
    // Lỗi hay gặp: dấu phẩy thừa trước } hoặc ]. Chỉ thử sửa sau khi bản gốc đã hỏng.
    try { return JSON.parse(body.replace(/,(\s*[}\]])/g, "$1")); } catch { throw err; }
  }
};
export const UnderstandSchema = z.object({ text: z.string().min(1) });
export const DesignSchema = z.object({
  verdict: z.enum(["accept", "conditional", "rework"]).catch("conditional"),
  summary: z.string().default(""),
  concerns: z.array(z.object({ area: z.string().nullish().transform((a) => a ?? null), severity: z.enum(["info", "minor", "major"]).catch("minor"), text: z.string(), file: z.string().nullish().catch(null), evidence: z.string().nullish().catch(null) })).default([]),
  focus: z.array(z.string()).default([]),
  splitSuggestion: z.string().default(""),
});
export const parseUnderstandText = (t: string) => UnderstandSchema.parse(objectFromText(t));
export const parseDesignText = (t: string) => DesignSchema.parse(objectFromText(t));
