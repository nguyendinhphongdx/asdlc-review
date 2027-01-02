/** Phân luồng MR: có được đi tiếp mà không qua người không. Xem docs/PLAN-MR-ROUTING.md. */
export type RoutingLane = "routine" | "human";
export type RoutingChange = "docs" | "tests" | "small-code" | "other";
/** AI khai sau khi đọc diff. Chỉ `unchanged` giữ được code nhỏ ở luồng thường quy. */
export type BehaviorChange = "unchanged" | "changed" | "unsure";

/** Luật phân luồng, thuộc framework. `.asdlc.yml` của repo chỉ thêm được vùng nhạy cảm. */
export interface RoutingPolicy {
  /** Loại thay đổi được phép đi luồng thường quy. */
  routine: { docs: boolean; tests: boolean; smallCode: boolean };
  smallCode: { maxLines: number; maxFiles: number };
  /** Vùng nhạy cảm thêm vào danh sách có sẵn (glob). */
  sensitive: { label: string; paths: string[] }[];
}

export interface RoutingReasonDto { code: string; text: string; files: string[] }

/** Quyết định của một lượt review, ghi một lần cùng kết quả. */
export interface RoutingDto {
  lane: RoutingLane;
  change: RoutingChange;
  /** Đủ mọi điều kiện của luồng thường quy, kể cả khi framework chưa bật loại này (để quan sát trước khi bật). */
  eligible: boolean;
  /** Mọi lý do cần người; rỗng khi thường quy. */
  reasons: RoutingReasonDto[];
  outcome: "pass" | "changes_needed";
  /** Mọi lý do chưa đạt; rỗng khi đạt. */
  blocking: RoutingReasonDto[];
  /** null: review cũ hoặc provider không trả. */
  behavior: BehaviorChange | null;
  policy: { framework: string; version: string };
  headSha: string;
}

/** App làm gì với kết quả review: chỉ lưu bản nháp trong app, hay đăng luôn lên MR. */
export const LANE_ACTIONS = ["draft", "comment"] as const;
export type LaneAction = (typeof LANE_ACTIONS)[number];

/** Kết quả phân luồng của một repo trong một khoảng thời gian, tính trên lượt review mới nhất của mỗi MR. */
export interface RoutingStatsDto {
  /** Số MR đã có phân luồng. */
  total: number;
  routine: number;
  /** Đủ điều kiện thường quy nhưng framework chưa bật loại đó. */
  notEnabled: number;
  /** Người dùng đánh dấu xếp sai luồng. */
  wrong: number;
}
