import type { RemoteAuth } from "./infra/remote.js";

export interface SyncPorts {
  /** Cất mật khẩu đồng bộ (mã hoá, không bao giờ đẩy đi). */
  password: { get(): string | undefined; set(v: string): Promise<void>; delete(): Promise<void> };
  /** Token riêng cho repo đồng bộ (tuỳ chọn), cất như mật khẩu. */
  token: { get(): string | undefined; set(v: string): Promise<void>; delete(): Promise<void> };
  /** Header đăng nhập git cho URL này (token đã cấu hình của nền tảng tương ứng). */
  auth(url: string): RemoteAuth;
  /** Đang có review chạy/chờ: không được thay dữ liệu lúc này. */
  busy(): Promise<boolean>;
  /** Dữ liệu vừa bị thay: để giao diện và cache đọc lại. */
  applied(): void;
}
