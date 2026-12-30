/**
 * Mô tả một bảng được đồng bộ giữa các máy. Module chủ của bảng khai báo (đồng ý cho đồng bộ); module `sync` chỉ làm theo mô tả.
 */
export interface SyncTableSpec {
  /** Tên model Prisma dạng delegate, ví dụ "reviewRun". */
  table: string;
  /** Tên để hiện cho người dùng, ví dụ "lượt review". */
  label: string;
  /** Khoá chính trong DB. */
  pk: string[];
  /** Khoá tự nhiên: cùng giá trị là cùng một thứ dù hai máy tạo ra id khác nhau. Mặc định = pk. */
  key?: string[];
  /** Cột đổi liên tục theo máy, không tính là thay đổi (vd lần poll cuối). */
  volatile?: string[];
  /** Người dùng tự sửa: hai máy sửa khác nhau thì phải hỏi. Không đặt thì lấy bản mới hơn theo `time`. */
  ask?: boolean;
  time?: string;
  /** Cột nêu tên bản ghi khi cần người chọn. */
  title?: string[];
  /** Cột trỏ tới bảng cha có quan hệ thật trong DB: cha bị xoá thì bỏ con. */
  parents?: Record<string, string>;
  /** Hai bản ghi trùng khoá tự nhiên thì cha của chúng cũng là một (vd hai danh tính cùng username → cùng thành viên). */
  sameParent?: string;
  /** Giá trị khoá chính không đồng bộ (cài đặt riêng của máy). */
  skip?: string[];
}
