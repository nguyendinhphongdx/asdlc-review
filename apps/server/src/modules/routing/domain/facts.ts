import type { BehaviorChange, FindingKind, Severity } from "@mrd/contracts";

export interface RoutedFile {
  path: string;
  /** Đường dẫn cũ khi file được đổi tên: chuyển file ra khỏi vùng nhạy cảm vẫn là chạm vùng đó. */
  oldPath: string | null;
  isNew: boolean;
  isDeleted: boolean;
  additions: number;
  deletions: number;
  /** Nội dung dòng thêm và dòng xoá; null khi không đọc được diff (file nhị phân, tên lạ). */
  lines: { added: string[]; removed: string[] } | null;
}

/** Dữ kiện của một lượt review mà việc phân luồng cần. */
export interface RoutingFacts {
  headSha: string;
  fromFork: boolean;
  files: RoutedFile[];
  /** File ở nhánh đích mà lượt review coi là hướng dẫn cho AI. */
  guidancePaths: ReadonlySet<string>;
  /** MR lớn phải chia khu vực để review. */
  split: boolean;
  /** Khu vực được đổi có import sang khu vực khác cũng được đổi. */
  linkedAreas: string[];
  behavior: BehaviorChange | null;
  findings: { kind: FindingKind; severity: Severity; title: string; file?: string | null }[];
  /** File không được review. */
  unreviewed: string[];
  repoConfigError: string | null;
}
