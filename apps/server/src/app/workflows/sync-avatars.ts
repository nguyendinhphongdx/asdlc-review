import type { Logger } from "../../kernel/logger.js";
import type { Modules } from "../modules.js";

/** Tra ảnh đại diện cho các thành viên chưa có, mỗi lượt một ít. Lỗi thì để lượt sau thử lại. */
export async function syncAvatars(m: Modules, log: Logger, limit = 20): Promise<void> {
  for (const member of await m.identity.missingAvatar(limit)) {
    const account = member.identities.find((i) => (i.platform === "gitlab" || i.platform === "github") && m.scm.isConfigured(i.platform));
    if (!account) continue;
    try {
      const url = await m.scm.userAvatar(account.platform as "gitlab" | "github", account.username);
      await m.identity.setAvatar(member.id, url && /^https?:\/\//.test(url) ? url : "");
    } catch (err) {
      log.warn("không lấy được ảnh đại diện", { memberId: member.id, err: String(err).slice(0, 200) });
    }
  }
}
