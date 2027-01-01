const SOURCE = /\.(tsx?|jsx?|mts|cts|mjs|cjs|py|go|rs|java|kts?|swift|rb|php|cs|cpp|cc|c|h|hpp|vue|svelte|dart|scala)$/i;
/** Không gồm `.mdx` (chạy được code) và `.txt` (requirements.txt, CMakeLists.txt, prompt). */
const DOC_TEXT = /\.(md|markdown|rst|adoc)$/i;
const DOC_IMAGE = /(^|\/)docs?\/.*\.(png|jpe?g|gif|webp)$/i;
const TEST_NAME = /\.(test|spec)\.[a-z]+$|_test\.(go|py|rb|dart)$|(^|\/)test_[^/]+\.py$|(^|\/)__tests__\/|(Test|Tests|Spec)\.(java|kt|cs|swift|scala)$/;

/** Ba loại nhận ra chắc chắn theo tên; còn lại là `unknown` và luôn cần người. */
export function fileKind(path: string): "doc" | "test" | "source" | "unknown" {
  if (DOC_TEXT.test(path) || DOC_IMAGE.test(path)) return "doc";
  if (!SOURCE.test(path)) return "unknown";
  return TEST_NAME.test(path) ? "test" : "source";
}
