import type { InboxBucket } from "@mrd/contracts";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MrStepsBar, STEPS } from "./mr-steps.js";

interface Row { /** Chữ trên dòng MR (lý do do server trả về). */ reasons: string[]; meaning: string; next: string }

/** Một nguồn duy nhất cho tooltip và bảng giải thích, khớp với `inbox-triage.ts` ở server. */
export const GUIDE: { bucket: InboxBucket; label: string; hint: string; rows: Row[] }[] = [
  { bucket: "you", label: "Chờ bạn", hint: "MR đang cần bạn làm gì đó", rows: [
    { reasons: ["Chưa review"], meaning: "AI chưa chạy và sẽ không tự chạy.", next: "Bấm Review" },
    { reasons: ["Có commit mới, cần review lại"], meaning: "Kết quả cũ không còn đúng với code.", next: "Bấm Review" },
    { reasons: ["Review bị lỗi", "Review bị dừng giữa chừng"], meaning: "Chưa có kết quả.", next: "Xem log, review lại" },
    { reasons: ["AI review xong, chờ bạn xem"], meaning: "AI đã xong, bạn chưa xác nhận.", next: "Xem kết quả rồi bấm Đã xem" },
    { reasons: ["Đã tự comment, cần bạn review"], meaning: "MR chạm phần quan trọng nên AI review chưa đủ.", next: "Xem kết quả rồi bấm Đã xem" },
  ] },
  { bucket: "ai", label: "AI đang làm", hint: "Bạn chưa cần làm gì", rows: [
    { reasons: ["Chưa review, sắp tự review", "Có commit mới, sắp tự review", "Đang chờ tới lượt", "AI đang review"], meaning: "Đang nằm trong hàng đợi hoặc đang chạy.", next: "Chờ" },
  ] },
  { bucket: "seen", label: "Đã xem", hint: "Bạn đã xác nhận xem, MR chưa có comment", rows: [
    { reasons: ["Bạn đã xem, chưa comment"], meaning: "Bạn xác nhận rồi nhưng chưa đăng gì lên MR.", next: "Đăng comment hoặc merge" },
  ] },
  { bucket: "commented", label: "Đã comment", hint: "Đã đăng kết quả lên MR, MR còn mở", rows: [
    { reasons: ["Đã comment, chờ tác giả sửa"], meaning: "Dưới điểm đạt hoặc còn lỗi blocker.", next: "Chờ tác giả" },
    { reasons: ["Đã comment, đạt, chờ merge"], meaning: "Từ điểm đạt trở lên, không còn blocker. App thôi trả lời; commit mới vẫn được review; nếu vẫn đạt thì chỉ cập nhật comment tổng hợp (ghi commit đã review), không thêm comment mới.", next: "Merge" },
  ] },
  { bucket: "merged", label: "Đã merge", hint: "MR merge trong 14 ngày qua", rows: [
    { reasons: ["Đã merge"], meaning: "Đã qua bạn hoặc đã có comment.", next: "Xong" },
    { reasons: ["Đã merge, bạn chưa xem"], meaning: "AI đã review nhưng chưa ai xác nhận.", next: "Xem lại nếu cần" },
    { reasons: ["Merge khi chưa review lần nào", "Merge với commit mới chưa review"], meaning: "Code vào nhánh mà chưa được review.", next: "Cân nhắc review bù" },
  ] },
  { bucket: "later", label: "Chưa cần", hint: "Tự động review bỏ qua theo thiết lập repo", rows: [
    { reasons: ["Draft, repo đang bỏ qua", "Nhánh đích ngoài phạm vi review"], meaning: "Theo thiết lập của repo.", next: "Không cần làm gì" },
  ] },
];

export const explain = (reason: string) => GUIDE.flatMap((g) => g.rows).find((r) => r.reasons.includes(reason));

export function StatusGuide() {
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" variant="ghost"><CircleHelp />Giải thích trạng thái</Button></DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Trạng thái của một MR</DialogTitle>
          <DialogDescription>Mỗi dòng có bốn mốc, mốc xong có dấu tích. Commit mới thì AI, Bạn, Comment tính lại từ đầu.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 text-[13px]">
          <MrStepsBar steps={{ ai: true, human: true, comment: false, merged: false }} />
          <ul className="flex flex-col gap-0.5">{STEPS.map((s) => <li key={s.key}><span className="font-medium">{s.label}:</span> {s.done}</li>)}</ul>
        </div>
        {GUIDE.map((g) => (
          <section key={g.bucket} className="border-t pt-3 text-[13px]">
            <h3 className="font-semibold">{g.label}<span className="ml-2 font-normal text-muted-foreground">{g.hint}</span></h3>
            <dl className="mt-1.5 flex flex-col gap-2">
              {g.rows.map((r) => (
                <div key={r.reasons[0]} className="grid gap-x-4 sm:grid-cols-[14rem_1fr]">
                  <dt className="font-medium">{r.reasons.join(" / ")}</dt>
                  <dd className="text-muted-foreground">{r.meaning} <span className="text-foreground">→ {r.next}</span></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="border-t pt-3 text-xs text-muted-foreground">App chưa nhận biết comment hoặc approve bạn làm thẳng trên GitLab. MR đóng mà không merge sẽ rời danh sách.</p>
      </DialogContent>
    </Dialog>
  );
}
