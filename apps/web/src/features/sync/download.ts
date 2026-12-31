/** Tải nội dung file sao lưu (đã mã hoá) về máy. */
export function downloadBackup(data: string, suffix = "") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = `asdlc-review-${new Date().toISOString().slice(0, 10)}${suffix}.bak`;
  a.click();
  URL.revokeObjectURL(a.href);
}
