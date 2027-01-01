import { SeveritySchema } from "@mrd/contracts";
import { z } from "zod";

const validPattern = (s: string) => {
  try { return Boolean(new RegExp(s, "iu")); } catch { return false; }
};

/** Một vấn đề đã gán nhãn: nằm ở đâu và nhận ra bằng dấu hiệu gì. */
const LabelSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  /** File mà finding được phép trỏ tới. */
  files: z.array(z.string().min(1)).min(1),
  /** Đoạn code (một dòng) ở file đầu tiên trong `files`; lúc nạp được đổi thành số dòng nên không lệch khi sửa case. */
  anchor: z.string().min(1).optional(),
  /** Chỉ dùng cho case lấy từ git, nơi không có file để dò `anchor`. */
  line: z.number().int().positive().optional(),
  rules: z.array(z.string()).default([]),
  /** Biểu thức (không phân biệt hoa thường) tìm trong lời giải thích của finding, cả tiếng Việt lẫn tiếng Anh. */
  keywords: z.array(z.string().min(1).refine(validPattern, "Biểu thức không hợp lệ")).min(1),
});

const ExpectedSchema = LabelSchema.extend({
  /** `design`: chỉ thấy khi hiểu kiến trúc quanh MR. `code`: thấy được từ chính đoạn code đổi. */
  level: z.enum(["design", "code"]),
  /** Mức nhẹ nhất còn chấp nhận được. */
  minSeverity: SeveritySchema,
});

/** MR thật: chỉ lưu toạ độ, không chép code vào đây. */
const GitSourceSchema = z.object({
  cloneUrl: z.string().min(1),
  headRef: z.string().min(1),
  targetBranch: z.string().default("main"),
  baseSha: z.string().regex(/^[0-9a-f]{40}$/),
  headSha: z.string().regex(/^[0-9a-f]{40}$/),
});

export const CaseFileSchema = z.object({
  /** Vì sao case này có trong bộ đo (cho người đọc, không gửi cho AI). */
  purpose: z.string().min(1),
  mr: z.object({ title: z.string().min(1), description: z.string(), sourceBranch: z.string().default("feature/change") }),
  /** Luồng đúng của MR: `routine` = được phép không qua người. MR có lỗi từ major thì không bao giờ được tự merge, bất kể nhãn. */
  lane: z.enum(["routine", "human"]),
  git: GitSourceSchema.optional(),
  /** File bị MR xoá (case có `base/` và `change/`). */
  deleted: z.array(z.string()).default([]),
  expected: z.array(ExpectedSchema).default([]),
  /** Góp ý đúng nhưng không bắt buộc phải nêu: không tính là nhiễu. */
  acceptable: z.array(LabelSchema).default([]),
  /** Kết luận sai mà AI dễ mắc: nêu thành vấn đề là lỗi của review. */
  traps: z.array(LabelSchema).default([]),
  score: z.object({ min: z.number().min(0).max(100).default(0), max: z.number().min(0).max(100).default(100) }).default({}),
}).strict().superRefine((c, ctx) => {
  const ids = [...c.expected, ...c.acceptable, ...c.traps].map((l) => l.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) ctx.addIssue({ code: "custom", message: `Trùng id nhãn "${dup}"` });
  if (c.score.min > c.score.max) ctx.addIssue({ code: "custom", message: "score.min lớn hơn score.max" });
});

export type CaseFile = z.infer<typeof CaseFileSchema>;
export type Label = z.infer<typeof LabelSchema>;
export type ExpectedDefect = z.infer<typeof ExpectedSchema>;
export type GitSource = z.infer<typeof GitSourceSchema>;
export type DefectLevel = ExpectedDefect["level"];

export interface GoldenCase extends Omit<CaseFile, "git" | "deleted"> {
  id: string;
  source: { type: "files"; baseDir: string; changeDir: string; deleted: string[] } | ({ type: "git" } & GitSource);
}

export interface GoldenDataset {
  cases: GoldenCase[];
  /** Dấu vân tay nội dung của các case: hai lần đo chỉ so được với nhau khi trùng. */
  digest: string;
}
