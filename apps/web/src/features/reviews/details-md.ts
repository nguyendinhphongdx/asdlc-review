/**
 * Ô soạn comment (Tiptap, `html: false`) không giữ được thẻ HTML: `<details>` bị biến thành `&lt;details&gt;` khi lưu.
 * Comment tổng hợp dùng `<details>` để thu gọn phần chi tiết, nên trước khi nạp vào ô soạn ta đổi sang dạng chữ thường
 * (tiêu đề `##### ▸ …` mở mục, dòng `▴` đóng mục) và đổi ngược khi lưu/đăng. Hai hàm này là nghịch đảo của nhau.
 */
const OPEN = "##### ▸ ";
const CLOSE = "▴";

export function detailsToEditor(md: string): string {
  return md
    .split("\n")
    .flatMap((line) => {
      const t = line.trim();
      if (t === "<details>") return [];
      const m = /^<summary>(.*)<\/summary>$/.exec(t);
      if (m) return [`${OPEN}${m[1]}`];
      if (t === "</details>") return [CLOSE];
      return [line];
    })
    .join("\n");
}

export function detailsFromEditor(md: string): string {
  return md
    .split("\n")
    .flatMap((line) => {
      if (line.startsWith(OPEN)) return ["<details>", `<summary>${line.slice(OPEN.length)}</summary>`];
      if (line.trim() === CLOSE) return ["</details>"];
      return [line];
    })
    .join("\n");
}

/**
 * Phần chân comment (dòng `<sub>…</sub>` cuối, bản nháp cũ có thêm `---` phía trên) chứa thẻ HTML mà ô soạn không giữ được
 * và người dùng cũng không cần sửa: tách ra khỏi nội dung soạn, rồi nối lại nguyên văn khi lưu/đăng.
 */
export function splitFooter(md: string): [body: string, footer: string] {
  const m = /(\n---)?\n<sub>[^\n]*<\/sub>\s*$/.exec(md);
  return m ? [md.slice(0, m.index), md.slice(m.index)] : [md, ""];
}
