import type { SyncState } from "@mrd/contracts";

export const STATE: Record<SyncState, { label: string; variant: "success" | "warning" | "danger" | "secondary"; hint: string }> = {
  off: { label: "Chưa kết nối", variant: "secondary", hint: "Kết nối một repo riêng tư để làm tiếp trên máy khác" },
  synced: { label: "Đã đồng bộ", variant: "success", hint: "Mọi thay đổi đã có trên repo" },
  ahead: { label: "Chưa đẩy", variant: "secondary", hint: "Máy này có thay đổi mới" },
  behind: { label: "Có bản mới", variant: "warning", hint: "Máy khác vừa đẩy bản mới" },
  diverged: { label: "Cần trộn", variant: "warning", hint: "Cả hai bên đều có thay đổi" },
  error: { label: "Lỗi đồng bộ", variant: "danger", hint: "Không kết nối được repo" },
};
