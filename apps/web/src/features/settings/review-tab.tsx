import type { ProviderInfoDto } from "@mrd/contracts";
import { ModelInput } from "../../kernel/model-input.js";
import { useProviders } from "../../kernel/providers.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { CopyButton } from "../../kernel/copy.js";
import { ErrorBox, Loading } from "../../kernel/page.js";
import { checkProvider, checkStorage, deleteAiKey, getAiKey, getStorage, saveAiKey, getFrameworks, getHealth, getSettings, saveSettings } from "./api.js";

const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 border-t py-3 first:border-0 first:pt-0"><span className="min-w-0"><span className="block">{label}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>{children}</div>
);
const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <input aria-label={label} type="checkbox" className="size-4 flex-none accent-[var(--primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
);

const fmtBytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(0)} MB` : `${Math.round(n / 1e3)} KB`);

function StorageCard({ workDir, save }: { workDir: string; save: (p: { workDir: string }) => Promise<unknown> }) {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["storage"], queryFn: getStorage });
  const [val, setVal] = useState(workDir);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const apply = useMutation({
    mutationFn: async (path: string) => {
      if (path.trim()) {
        const c = await checkStorage(path.trim());
        if (!c.ok) throw new Error(c.error ?? "Thư mục không dùng được");
      }
      await save({ workDir: path.trim() });
    },
    onSuccess: () => { setMsg({ ok: true, text: "Đã lưu. Repo clone từ lần review sau sẽ nằm ở thư mục mới (repo cũ không tự di chuyển)." }); void qc.invalidateQueries({ queryKey: ["storage"] }); },
    onError: (e) => setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }),
  });
  return (
    <Card><CardHeader><CardTitle>Lưu trữ</CardTitle><CardDescription>Nơi app clone repo (bản bare, chỉ có lịch sử git) và dựng thư mục làm việc tạm khi review.</CardDescription></CardHeader><CardContent>
      <Row label="Thư mục lưu repo" hint="Để trống = dùng thư mục dữ liệu mặc định. App tạo thư mục con repos/ và runs/ bên trong.">
        <div className="flex gap-2"><Input aria-label="Thư mục lưu repo" className="w-80" placeholder={st.data?.dataDir ?? ""} value={val} onChange={(e) => { setVal(e.target.value); setMsg(null); }} />
          <Button size="sm" disabled={apply.isPending || val.trim() === workDir} onClick={() => apply.mutate(val)}>Lưu</Button>
          {workDir && <Button size="sm" variant="outline" disabled={apply.isPending} onClick={() => { setVal(""); apply.mutate(""); }}>Mặc định</Button>}</div>
      </Row>
      {msg && <p role="status" className={`pb-2 text-sm ${msg.ok ? "text-success-fg" : "text-danger-fg"}`}>{msg.text}</p>}
      {st.data && <dl className="grid gap-1 border-t pt-3 text-xs text-muted-foreground">
        <div>Repo clone: <code>{st.data.reposDir}</code> · {fmtBytes(st.data.reposBytes)}</div>
        <div>Thư mục làm việc tạm: <code>{st.data.runsDir}</code></div>
        <div>Dữ liệu app (cơ sở dữ liệu, khoá): <code>{st.data.dataDir}</code></div>
      </dl>}
    </CardContent></Card>
  );
}

/** Gọi thử provider + model đang chọn: lỗi (model không hỗ trợ, chưa đăng nhập, thiếu khoá…) hiện ngay thay vì chờ tới lúc review. */
function CheckModel({ providerId, model }: { providerId: string; model: string }) {
  const t = useMutation({ mutationFn: () => checkProvider(providerId, model) });
  const r = t.data;
  return (
    <div className="flex w-full flex-col gap-2">
      <div><Button type="button" variant="outline" size="sm" className="h-9" disabled={t.isPending} onClick={() => t.mutate()}>{t.isPending ? "Đang kiểm tra…" : "Kiểm tra"}</Button></div>
      {r?.ok && <p role="status" className="text-xs text-emerald-600">Chạy được · model {r.model || "mặc định"} · {(r.durationMs / 1000).toFixed(1)}s</p>}
      {r && !r.ok && <p role="alert" className="break-words text-xs text-red-600">{r.error}</p>}
      {r?.command && <div className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Tự chạy thử trong terminal (giống cách app gọi):</span>
        <code className="block select-all break-all rounded bg-muted px-2 py-1 text-xs">{r.command}</code>
        <div><CopyButton getValue={() => r.command} label="Sao chép lệnh" /></div>
      </div>}
      {t.error && <ErrorBox error={t.error} />}
    </div>
  );
}

export function ReviewTab() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  const p = useProviders();
  const f = useQuery({ queryKey: ["frameworks"], queryFn: getFrameworks });
  const h = useQuery({ queryKey: ["health"], queryFn: getHealth });
  const save = useMutation({ mutationFn: saveSettings, onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }) });
  if (s.isLoading) return <Loading />;
  if (s.error) return <ErrorBox error={s.error} />;
  const v = s.data!;
  const providers = p.data ?? [];
  const reviewP = providers.find((x) => x.id === v.reviewProvider);
  const chat = v.aiRoles.chat ?? { provider: "", model: "" };
  const chatP = chat.provider ? providers.find((x) => x.id === chat.provider) : undefined;
  const chatToolNames = providers.filter((x) => x.capabilities.chatTools).map((x) => x.label).join(", ");
  const num = (raw: string, min: number, apply: (n: number) => void) => { const n = Number(raw); if (raw.trim() !== "" && Number.isFinite(n) && n >= min) apply(Math.round(n)); };
  return (
    <>
      <Card><CardHeader><CardTitle>Review</CardTitle></CardHeader><CardContent>
        <Row label="AI provider"><Select aria-label="AI provider" value={v.reviewProvider} onChange={(e) => save.mutate({ reviewProvider: e.target.value })}>
          {providers.filter((x) => x.capabilities.review).map((x) => <option key={x.id} value={x.id}>{x.label}{x.available ? "" : " (chưa sẵn sàng)"}</option>)}</Select></Row>
        {reviewP && <AiKeyRow provider={reviewP} />}
        {reviewP && <Row label="Model" hint={modelHint(reviewP)}>
          <ModelInput models={reviewP.models} label="Model review" defaultLabel="Mặc định của provider" value={v.providerModels[reviewP.id] ?? ""}
            onCommit={(m) => save.mutate({ providerModels: { [reviewP.id]: m } })} />
          <CheckModel key={`${reviewP.id}:${v.providerModels[reviewP.id] ?? ""}`} providerId={reviewP.id} model={v.providerModels[reviewP.id] ?? ""} /></Row>}
        <Row label="AI cho chat" hint={`Trợ lý chat có thể dùng provider khác (thường rẻ/nhanh hơn). ${chatToolNames ? `Công cụ đọc repo trong chat: ${chatToolNames}.` : ""}`.trim()}>
          <Select aria-label="AI cho chat" value={chat.provider} onChange={(e) => save.mutate({ aiRoles: { chat: { provider: e.target.value, model: "" } } })}>
            <option value="">Dùng chung với review</option>
            {providers.map((x) => <option key={x.id} value={x.id} disabled={!x.capabilities.chat}>{x.label}{!x.capabilities.chat ? " (chưa hỗ trợ chat)" : x.available ? "" : " (chưa sẵn sàng)"}</option>)}</Select></Row>
        {chatP && chatP.id !== reviewP?.id && <AiKeyRow provider={chatP} />}
        {chatP && <Row label="Model cho chat" hint="Để trống = model mặc định của provider này."><ModelInput models={chatP.models} label="Model chat" defaultLabel="Mặc định của provider" value={chat.model} onCommit={(m) => save.mutate({ aiRoles: { chat: { provider: chat.provider, model: m } } })} /></Row>}
        <Row label="Framework mặc định"><Select aria-label="Framework mặc định" value={v.defaultFramework} onChange={(e) => save.mutate({ defaultFramework: e.target.value })}>
          {(f.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name} v{x.version}</option>)}</Select></Row>
        <Row label="Điểm đạt" hint="Đạt = từ điểm này và không còn lỗi blocker. MR đạt thì chuyển sang chờ merge, app không trả lời và không đăng comment mới; push thêm chỉ cập nhật comment tổng hợp."><Input aria-label="Điểm đạt" className="w-24" type="number" min={0} max={100} key={`p${v.passScore}`} defaultValue={v.passScore} onBlur={(e) => num(e.target.value, 0, (n) => n !== v.passScore && save.mutate({ passScore: n }))} /></Row>
        {save.error && <div className="mt-3"><ErrorBox error={save.error} /></div>}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Cách nhận MR mới</CardTitle><CardDescription>Quyết định khi nào app tự review. Chỉ áp dụng cho repo đã bật tự động review.</CardDescription></CardHeader><CardContent>
        <Row label="Chế độ" hint={v.triggerMode === "polling" ? "App tự hỏi GitLab định kỳ. Chạy được trên máy cá nhân/sau NAT, không cần webhook." : v.triggerMode === "webhook" ? "GitLab gọi về app ngay khi có MR. Cần PUBLIC_URL truy cập được từ internet (server/tunnel); localhost thì GitLab không gọi được." : "Không tự review; chỉ review khi bạn bấm hoặc comment /review."}>
          <Select aria-label="Chế độ nhận MR" value={v.triggerMode} onChange={(e) => save.mutate({ triggerMode: e.target.value as typeof v.triggerMode })}>
            <option value="polling">Quét định kỳ (polling)</option><option value="webhook">Webhook</option><option value="manual">Thủ công</option></Select></Row>
        {v.triggerMode === "polling" && <Row label="Chu kỳ quét (phút)" hint="Đừng đặt quá thấp để tránh bị GitLab giới hạn tốc độ (429)."><Input aria-label="Chu kỳ quét (phút)" className="w-24" type="number" min={1} max={120} key={`pm${v.pollIntervalMin}`} defaultValue={v.pollIntervalMin} onBlur={(e) => num(e.target.value, 1, (n) => n !== v.pollIntervalMin && n <= 120 && save.mutate({ pollIntervalMin: n }))} /></Row>}
        {v.triggerMode !== "manual" && <Row label="Đợi MR yên (phút)" hint="Chỉ tự review khi không có push hay comment mới trong chừng này phút, để kịp đọc lời giải thích tác giả viết sau khi push. 0 = review ngay."><Input aria-label="Đợi MR yên (phút)" className="w-24" type="number" min={0} max={240} key={`q${v.autoReviewQuietMin}`} defaultValue={v.autoReviewQuietMin} onBlur={(e) => num(e.target.value, 0, (n) => n !== v.autoReviewQuietMin && n <= 240 && save.mutate({ autoReviewQuietMin: n }))} /></Row>}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Giới hạn khi review</CardTitle><CardDescription>Kiểm soát chi phí và thời gian trên MR lớn.</CardDescription></CardHeader><CardContent>
        <Row label="Bỏ qua MR nháp (Draft/WIP)" hint="MR có tiền tố Draft:/WIP: sẽ không được review cho tới khi sẵn sàng."><Check label="Bỏ qua MR nháp" checked={v.skipDrafts} onChange={(c) => save.mutate({ skipDrafts: c })} /></Row>
        <Row label="Review tăng dần" hint="Review lại MR đã review thì chỉ đọc các commit mới kể từ lần trước, giữ kết quả cũ của file không đổi — đỡ tốn token. Tắt để luôn đọc lại toàn bộ MR."><Check label="Review tăng dần" checked={v.incrementalReview} onChange={(c) => save.mutate({ incrementalReview: c })} /></Row>
        <Row label="Kiểm theo luật của repo" hint="Rút luật từ AGENTS.md, CLAUDE.md và tài liệu được dẫn tới (đọc trên nhánh đích), rồi kiểm từng luật khi review. Chỉ tốn thêm một lượt AI khi các file đó đổi."><Check label="Kiểm theo luật của repo" checked={v.repoRules} onChange={(c) => save.mutate({ repoRules: c })} /></Row>
        <Row label="Ngân sách diff (ký tự)" hint="Vượt mức này, file ưu tiên thấp bị bỏ qua."><Input aria-label="Ngân sách diff (ký tự)" className="w-32" type="number" min={1000} step={1000} key={`b${v.diffBudgetChars}`} defaultValue={v.diffBudgetChars} onBlur={(e) => num(e.target.value, 1000, (n) => n !== v.diffBudgetChars && save.mutate({ diffBudgetChars: n }))} /></Row>
        <Row label="Trần chi phí mỗi review (USD)" hint="0 = không giới hạn. Chỉ áp dụng cho Claude CLI: vượt trần thì review dừng và báo lỗi. Số này là ước tính của CLI theo token đã dùng (kể cả cache).">
          <Input aria-label="Trần chi phí mỗi review (USD)" className="w-32" type="number" min={0} step={0.5} key={`mb${v.maxBudgetUsd}`} defaultValue={v.maxBudgetUsd}
            onBlur={(e) => { const n = Number(e.target.value); if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= 0 && n !== v.maxBudgetUsd) save.mutate({ maxBudgetUsd: n }); }} /></Row>
      </CardContent></Card>
      <StorageCard workDir={v.workDir} save={(p) => save.mutateAsync(p)} />
      <Card><CardHeader><CardTitle>Hệ thống</CardTitle></CardHeader><CardContent>
        {h.data && <div className="flex flex-wrap gap-2">
          <Badge>Queue: {h.data.queue}</Badge>
          <Badge variant={h.data.gitlab.configured ? "success" : "secondary"}>GitLab {h.data.gitlab.configured ? "đã cấu hình" : "chưa cấu hình"}</Badge>
          <Badge variant={h.data.github.configured ? "success" : "secondary"}>GitHub {h.data.github.configured ? "đã cấu hình" : "chưa cấu hình"}</Badge>
        </div>}
      </CardContent></Card>
    </>
  );
}

const modelHint = (p: ProviderInfoDto) =>
  p.auth.type === "apiKey" ? `Model gọi qua ${p.label}${p.auth.optional ? "" : "; cần nhập API key ngay bên trên"}. Để trống = mặc định (${p.defaultModel || "của server"}).` : "Để trống = model mặc định của CLI. Repo có thể chọn model riêng.";

/** Provider khai báo `auth.apiKey` thì mới có dòng nhập khoá (CLI dùng đăng nhập của chính CLI nên không có). */
function AiKeyRow({ provider }: { provider: ProviderInfoDto }) {
  if (provider.auth.type !== "apiKey") return null;
  return <AiKeyInput title={`${provider.label} — API key`} {...provider.auth} />;
}

/** Khoá API AI cloud: lưu mã hoá trong DB của app, không hiển thị lại (chỉ 4 ký tự cuối). */
function AiKeyInput({ keyId, title, optional, envName, note }: { keyId: string; title: string; optional: boolean; envName: string; note?: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ai-key", keyId], queryFn: () => getAiKey(keyId) });
  const [value, setValue] = useState("");
  const done = () => { setValue(""); void qc.invalidateQueries({ queryKey: ["ai-key", keyId] }); void qc.invalidateQueries({ queryKey: ["providers"] }); };
  const save = useMutation({ mutationFn: (k: string) => saveAiKey(keyId, k), onSuccess: done });
  const clear = useMutation({ mutationFn: () => deleteAiKey(keyId), onSuccess: done });
  const k = q.data;
  const status = k ? (k.configured ? `Đang dùng khoá …${k.hint ?? ""} (${k.source === "db" ? "đã lưu mã hoá trong app" : `từ biến môi trường ${envName}`}).` : optional ? "Chưa có khoá (không bắt buộc)." : "Chưa có khoá.") : "";
  return (
    <>
      <Row label={title} hint={`${status} ${note ?? ""}`.trim()}>
        <div className="flex w-full max-w-md items-center gap-2">
          <Input aria-label={title} type="password" autoComplete="off" placeholder={k?.configured ? "Nhập khoá mới để thay" : "Dán API key"} value={value} onChange={(e) => setValue(e.target.value)} disabled={k ? !k.canStore : true} />
          <Button disabled={value.trim().length < 8 || save.isPending} onClick={() => save.mutate(value.trim())}>{save.isPending ? "Đang lưu…" : "Lưu"}</Button>
          {k?.source === "db" && <Button variant="outline" disabled={clear.isPending} onClick={() => clear.mutate()}>Xoá</Button>}
        </div>
      </Row>
      {k && !k.canStore && <p className="pb-2 text-[13px] text-warning-fg">Chưa có khoá mã hoá của app (MRD_SECRET_KEY) nên không lưu được khoá từ giao diện; hãy đặt biến {envName}.</p>}
      {(save.error || clear.error) && <div className="pb-2"><ErrorBox error={save.error ?? clear.error} /></div>}
    </>
  );
}
