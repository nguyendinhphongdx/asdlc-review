import type { MemberDto, MemberSummaryDto } from "@mrd/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DataTable, type ColumnDef } from "@/components/data-table/data-table";
import { fmtAgo, fmtScore } from "../../kernel/format.js";
import { ErrorBox, PageHeader } from "../../kernel/page.js";
import { createMember, deleteMember, listMembers, listSummaries, updateMember } from "./api.js";

type Row = MemberDto & { stat: MemberSummaryDto | undefined };

export function MembersPage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["members"], queryFn: listMembers });
  const inv = () => qc.invalidateQueries({ queryKey: ["members"] });
  const [name, setName] = useState(""); const [gl, setGl] = useState(""); const [team, setTeam] = useState("");
  const add = useMutation({ mutationFn: () => createMember({ displayName: name, team: team || null, identities: gl ? [{ platform: "gitlab", username: gl }] : [] }), onSuccess: () => { setName(""); setGl(""); setTeam(""); void inv(); } });
  const toggle = useMutation({ mutationFn: (a: { id: string; active: boolean }) => updateMember(a.id, { active: a.active }), onSuccess: inv });
  const del = useMutation({ mutationFn: deleteMember, onSuccess: inv });
  const stats = useQuery({ queryKey: ["member-summaries"], queryFn: listSummaries });
  const [adding, setAdding] = useState(false);
  const byId = new Map((stats.data ?? []).map((x) => [x.memberId, x]));
  const rows: Row[] = (q.data ?? []).map((m) => ({ ...m, stat: byId.get(m.id) }));
  const columns: ColumnDef<Row>[] = [
    { id: "member", header: "Thành viên", accessorFn: (m) => `${m.displayName} ${m.identities.map((i) => i.username).join(" ")} ${m.team ?? ""}`, sortingFn: (a, b) => a.original.displayName.localeCompare(b.original.displayName),
      cell: ({ row: { original: m } }) => (
        <span className="flex items-center gap-3 py-0.5">
          <Avatar name={m.displayName} src={m.avatarUrl} className="size-10 text-[13px]" />
          <span className="min-w-0">
            <span className="flex items-center gap-2 font-medium">{m.displayName}{!m.active && <Badge variant="secondary">Đã tắt</Badge>}</span>
            <span className="block truncate text-xs text-muted-foreground">{[m.identities[0] && `@${m.identities[0].username}`, m.team, m.role].filter(Boolean).join(" · ") || "Chưa gắn tài khoản"}</span>
          </span>
        </span>
      ) },
    { id: "issue", header: "Hay gặp", enableSorting: false, accessorFn: (m) => m.stat?.topIssue?.title ?? "", meta: { className: "max-w-[320px]" },
      cell: ({ row: { original: m } }) => (m.stat?.topIssue ? <><span className="block truncate text-[13px]" title={m.stat.topIssue.title}>{m.stat.topIssue.title}</span><span className="text-xs text-muted-foreground">{m.stat.topIssue.mrCount}/{m.stat.mrCount} MR</span></> : <span className="text-xs text-muted-foreground">–</span>) },
    { id: "stuck", header: "Đang vướng", accessorFn: (m) => m.stat?.stuck ?? 0, meta: { className: "whitespace-nowrap" },
      cell: ({ getValue }) => (getValue<number>() ? <Badge variant="danger">{getValue<number>()} MR</Badge> : <span className="text-xs text-muted-foreground">–</span>) },
    { id: "mrs", header: "MR", accessorFn: (m) => m.stat?.mrCount ?? 0, meta: { className: "tabular-nums" } },
    { id: "score", header: "Điểm lúc nộp", accessorFn: (m) => m.stat?.avgFirstScore ?? undefined, sortUndefined: "last", meta: { className: "tabular-nums" }, cell: ({ row: { original: m } }) => fmtScore(m.stat?.avgFirstScore) },
    { id: "last", header: "Gần nhất", accessorFn: (m) => m.stat?.lastReviewedAt ?? "", meta: { className: "text-xs text-muted-foreground whitespace-nowrap" }, cell: ({ getValue }) => (getValue<string>() ? fmtAgo(getValue<string>()) : "–") },
  ];
  return (
    <>
      <PageHeader title="Thành viên" description="Ai đang vướng gì và hay gặp lỗi nào, trong 180 ngày gần đây.">
        <Button variant="outline" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>Thêm thành viên</Button>
      </PageHeader>
      {adding && (
        <Card className="p-4">
          <form className="flex flex-wrap gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(); }}>
            <Input aria-label="Tên hiển thị" className="w-52" placeholder="Tên hiển thị" value={name} onChange={(e) => setName(e.target.value)} />
            <Input aria-label="Username GitLab" className="w-52" placeholder="Username GitLab" value={gl} onChange={(e) => setGl(e.target.value)} />
            <Input aria-label="Team" className="w-40" placeholder="Team" value={team} onChange={(e) => setTeam(e.target.value)} />
            <Button type="submit" disabled={add.isPending}>Thêm</Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">Tác giả MR mới được thêm tự động, thường không cần thêm tay.</p>
          {add.error && <div className="mt-3"><ErrorBox error={add.error} /></div>}
        </Card>
      )}
      {(toggle.error || del.error || stats.error) && <ErrorBox error={toggle.error ?? del.error ?? stats.error} />}
      <DataTable<Row>
        aria-label="Danh sách thành viên" columns={columns} data={rows} loading={q.isLoading || stats.isLoading} error={q.error} getRowId={(m) => m.id}
        unit="thành viên" search={{ placeholder: "Tìm theo tên, tài khoản, team…" }} minWidth={820}
        initialSort={[{ id: "stuck", desc: true }, { id: "mrs", desc: true }]} empty="Chưa có thành viên"
        onRowClick={(m) => nav(`/members/${m.id}`)}
        rowActions={(m) => [
          { label: "Xem hồ sơ", onSelect: () => nav(`/members/${m.id}`) },
          { label: m.active ? "Tắt thành viên" : "Bật thành viên", onSelect: () => toggle.mutate({ id: m.id, active: !m.active }) },
          { label: "Xoá thành viên", destructive: true, onSelect: () => { if (confirm(`Xoá ${m.displayName}?`)) del.mutate(m.id); } },
        ]}
      />
    </>
  );
}
