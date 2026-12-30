import { useState } from "react";
import { Button } from "@/components/ui/button";

const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">{text}</a>;
const b = (text: string) => <span className="font-medium text-foreground">{text}</span>;

const GUIDES = {
  github: {
    label: "GitHub",
    steps: [
      <>{link("https://github.com/new", "Tạo repo mới")}, đặt tên ví dụ {b("asdlc-data")}, chọn {b("Private")}.</>,
      <>{link("https://github.com/settings/personal-access-tokens/new", "Tạo fine-grained token")} (Settings → Developer settings → Personal access tokens → Fine-grained tokens). Đặt tên và hạn dùng.</>,
      <>Ở {b("Repository access")} chọn {b("Only select repositories")} rồi chọn đúng repo vừa tạo.</>,
      <>Ở {b("Permissions → Repository permissions")}, đặt {b("Contents")} thành {b("Read and write")}. Không cần quyền nào khác.</>,
      <>Bấm {b("Generate token")}, chép ngay (chỉ hiện một lần) và dán vào ô Token bên dưới.</>,
    ],
    url: "https://github.com/<tên-bạn>/asdlc-data",
  },
  gitlab: {
    label: "GitLab",
    steps: [
      <>Tạo {b("New project → Create blank project")}, đặt tên ví dụ {b("asdlc-data")}, chọn {b("Private")}, giữ {b("Initialize repository with a README")} (để nhánh đồng bộ không thành nhánh mặc định bị khoá).</>,
      <>Vào project → {b("Settings → Access tokens → Add new token")}. Chọn role {b("Developer")}, scope {b("write_repository")}.</>,
      <>Không thấy mục Access tokens (gói miễn phí của gitlab.com): bấm ảnh đại diện → {b("Edit profile → Access tokens")}, tạo token cá nhân scope {b("write_repository")}. Token này ghi được mọi project của bạn, nhớ đặt hạn dùng.</>,
      <>Chép token (chỉ hiện một lần) và dán vào ô Token bên dưới.</>,
    ],
    url: "https://<máy-chủ-gitlab>/<nhóm>/asdlc-data.git",
  },
};

/** Cách tạo kho và token theo từng nền tảng, đặt ngay cạnh form để làm theo. */
export function SetupGuide() {
  const [kind, setKind] = useState<keyof typeof GUIDES>("github");
  const g = GUIDES[kind];
  return (
    <details className="rounded-lg border p-3 text-[13px]" open>
      <summary className="cursor-pointer font-medium">Hướng dẫn tạo repo và token</summary>
      <div className="mt-3 flex gap-2">
        {(Object.keys(GUIDES) as (keyof typeof GUIDES)[]).map((k) => <Button key={k} type="button" size="sm" variant={k === kind ? "default" : "outline"} aria-pressed={k === kind} onClick={() => setKind(k)}>{GUIDES[k].label}</Button>)}
      </div>
      <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground">{g.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      <p className="mt-2 text-muted-foreground">Địa chỉ repo có dạng <code className="rounded bg-muted px-1">{g.url}</code>. Máy thứ hai không cần tạo lại repo, chỉ cần token (tạo mới hoặc dùng lại) và đúng mật khẩu đồng bộ.</p>
    </details>
  );
}
