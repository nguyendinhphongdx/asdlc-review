/** Khoảng commit của MR: `baseSha` là merge-base với nhánh đích, `headSha` là commit đang checkout. */
export interface MrRange { baseSha: string; headSha: string }

/**
 * Nói rõ checkout đang ở đâu và xem thay đổi của MR bằng cách nào. Thiếu phần này, agent chạy `git diff` trần
 * (so với working tree), thấy trống rồi kết luận MR không có thay đổi.
 */
export function checkoutBlock(range: MrRange | undefined, shell: boolean): string {
  if (!range) return "";
  const { baseSha: b, headSha: h } = range;
  return `# Checkout
The working directory is this merge request checked out at its head commit ${h}. Its merge base with the target branch is ${b}. Files the merge request adds or changes are there in their NEW version; only files it deletes are gone.
There are no uncommitted changes, so an empty \`git status\` or a plain \`git diff\` is expected and says nothing about the merge request. Never conclude from it that a file or a change is missing.
${shell ? `To see what the merge request changed, always give both commits:
- one file: \`git --no-pager diff ${b}...${h} -- <file>\`
- list of files: \`git --no-pager diff --name-status ${b}...${h}\`
- a file as it was before: \`git --no-pager show ${b}:<file>\`` : "You cannot run git here: take what changed from the diff in this prompt and open the files for the new version."}`;
}
