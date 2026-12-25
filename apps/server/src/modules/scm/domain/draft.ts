/** Tiêu đề đánh dấu "đang làm dở". GitLab mới không còn coi "WIP" là draft nên phải tự nhận diện. */
const WIP_TITLE = /^\s*(\[\s*(wip|draft)\s*\]|\(\s*(wip|draft)\s*\)|(wip|draft)\s*:|wip\b)/i;

export const isDraft = (flag: unknown, title: unknown): boolean => Boolean(flag) || WIP_TITLE.test(String(title ?? ""));
