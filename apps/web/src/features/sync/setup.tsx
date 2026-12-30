import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorBox } from "../../kernel/page.js";
import { connectSync } from "./api.js";
import { SetupGuide } from "./guide.js";

export function Setup({ machineName }: { machineName: string }) {
  const qc = useQueryClient();
  const [f, set] = useState({ url: "", password: "", token: "", branch: "", machineName });
  const connect = useMutation({ mutationFn: () => connectSync(f), onSuccess: () => qc.invalidateQueries({ queryKey: ["sync"] }) });
  const field = (k: keyof typeof f, label: string, hint: React.ReactNode, props: React.ComponentProps<typeof Input> = {}) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <Input {...props} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} />
      <span className="text-xs text-muted-foreground">{hint}</span>
    </label>
  );
  return (
    <Card className="gap-4 p-5">
      <div><h3 className="text-[15px] font-semibold">Kết nối đồng bộ</h3><p className="text-[13px] text-muted-foreground">Tạo một repo riêng tư, trống (ví dụ asdlc-data) trên GitHub hoặc GitLab. Máy khác dùng đúng địa chỉ và mật khẩu này.</p></div>
      <SetupGuide />
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); connect.mutate(); }}>
        {field("url", "Địa chỉ repo", "https://github.com/ban/asdlc-data hoặc git@github.com:ban/asdlc-data.git", { required: true, placeholder: "https://github.com/ban/asdlc-data" })}
        {field("branch", "Nhánh (không bắt buộc)", "Bỏ trống là asdlc-sync. Các máy muốn chung dữ liệu phải dùng cùng nhánh.", { placeholder: "asdlc-sync" })}
        {field("token", "Token cho repo này (nên có)", "GitHub: fine-grained token chỉ chọn repo này, quyền Contents đọc và ghi. GitLab: project access token quyền write_repository. Để trống thì dùng đăng nhập git sẵn có trên máy.", { type: "password", autoComplete: "off" })}
        {field("password", "Mật khẩu đồng bộ", "Ít nhất 8 ký tự, dùng để mã hoá dữ liệu. Mất mật khẩu là không đọc lại được dữ liệu trên repo.", { type: "password", required: true, minLength: 8, autoComplete: "new-password" })}
        {field("machineName", "Tên máy này", "Hiện trên đồ thị phiên bản.", {})}
        {connect.error && <ErrorBox error={connect.error} />}
        <div><Button type="submit" disabled={connect.isPending}>{connect.isPending ? "Đang kiểm tra…" : "Kiểm tra và kết nối"}</Button></div>
      </form>
    </Card>
  );
}
