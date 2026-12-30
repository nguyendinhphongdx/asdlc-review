import type { Db } from "../../../kernel/db.js";
import type { RepoRule } from "../domain/rules.js";

export interface RuleFile { path: string; hash: string; rules: RepoRule[] }
const parse = (s: string): RepoRule[] => { try { return JSON.parse(s) as RepoRule[]; } catch { return []; } };

export function createRulesRepository(db: Db) {
  return {
    /** Bản đã rút của đúng các phiên bản file này (đồng thời đánh dấu là đang dùng). */
    async cached(repoId: string, files: { path: string; hash: string }[]): Promise<RuleFile[]> {
      if (!files.length) return [];
      const where = { repoId, OR: files.map((f) => ({ path: f.path, hash: f.hash })) };
      const rows = await db.harnessRuleFile.findMany({ where });
      await db.harnessRuleFile.updateMany({ where, data: { seenAt: new Date() } });
      return rows.map((r) => ({ path: r.path, hash: r.hash, rules: parse(r.rules) }));
    },
    async save(repoId: string, f: RuleFile): Promise<void> {
      const data = { rules: JSON.stringify(f.rules), seenAt: new Date() };
      await db.harnessRuleFile.upsert({ where: { repoId_path_hash: { repoId, path: f.path, hash: f.hash } }, create: { repoId, path: f.path, hash: f.hash, ...data }, update: data });
    },
    /** Bản dùng gần nhất của mỗi file. */
    async latest(repoId: string): Promise<RuleFile[]> {
      const rows = await db.harnessRuleFile.findMany({ where: { repoId }, orderBy: { seenAt: "desc" } });
      const seen = new Map<string, RuleFile>();
      for (const r of rows) if (!seen.has(r.path)) seen.set(r.path, { path: r.path, hash: r.hash, rules: parse(r.rules) });
      return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path));
    },
    async disabled(repoId: string): Promise<Set<string>> {
      return new Set((await db.harnessRuleOff.findMany({ where: { repoId } })).map((r) => r.ruleKey));
    },
    async setEnabled(repoId: string, ruleKey: string, enabled: boolean): Promise<void> {
      if (enabled) await db.harnessRuleOff.deleteMany({ where: { repoId, ruleKey } });
      else await db.harnessRuleOff.upsert({ where: { repoId_ruleKey: { repoId, ruleKey } }, create: { repoId, ruleKey }, update: {} });
    },
  };
}
export type RulesStore = ReturnType<typeof createRulesRepository>;
