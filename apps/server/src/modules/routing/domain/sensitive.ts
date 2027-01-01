import type { RoutingPolicy, RoutingReasonDto } from "@mrd/contracts";
import { minimatch } from "minimatch";
import type { RoutedFile } from "./facts.js";
import { fileKind } from "./files.js";

/** Tách đường dẫn thành từ: `src/requireLogin.ts` → src, require, login, ts. */
const words = (p: string) => p.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const anyWord = (re: RegExp) => (p: string) => words(p).some((w) => re.test(w));
const pathIs = (re: RegExp) => (p: string) => re.test(p);

interface Area { code: string; label: string; match: (path: string) => boolean; /** Áp cả cho tài liệu và test, không chỉ code. */ always?: boolean }

/** Vùng có sẵn. Không tắt được từ framework hay repo: thiếu thì khai báo thêm, không có chiều nới. */
const AREAS: Area[] = [
  { code: "harness", label: "file điều khiển AI và quy tắc repo", always: true, match: pathIs(/(^|\/)(AGENTS|CLAUDE|GEMINI|CONTRIBUTING|SKILL)\.md$|(^|\/)\.(claude|cursor|codex|windsurf)\/|(^|\/)\.cursorrules$|(^|\/)copilot-instructions\.md$|(^|\/)\.asdlc\.ya?ml$|(^|\/)\.mcp\.json$|(^|\/)(tsconfig[^/]*\.json|biome\.jsonc?|\.?eslint[^/]*|\.?prettier[^/]*|ruff\.toml|\.golangci[^/]*)$/i) },
  { code: "guidance", label: "tài liệu quy ước, kiến trúc mà AI dùng để review", always: true, match: (p) => fileKind(p) === "doc" && words(p).some((w) => /^(architectures?|adrs?|conventions?|guidelines?|standards?|decisions?|rules?|style|styleguide|prompts?)$/.test(w)) },
  { code: "ci", label: "CI và hạ tầng", always: true, match: pathIs(/(^|\/)(\.github|\.gitlab|\.circleci|\.husky|k8s|helm|terraform|infra|deploy|deployment)\/|(^|\/)(\.gitlab-ci[^/]*|Jenkinsfile|Dockerfile[^/]*|docker-compose[^/]*|Makefile|\.env[^/]*)$|\.tf$/i) },
  { code: "deps", label: "phụ thuộc", always: true, match: pathIs(/(^|\/)(package(-lock)?\.json|pnpm-(lock|workspace)\.yaml|yarn\.lock|bun\.lockb?|\.npmrc|go\.(mod|sum|work)|Cargo\.(toml|lock)|requirements[^/]*\.txt|constraints[^/]*\.txt|pyproject\.toml|setup\.(py|cfg)|Pipfile(\.lock)?|poetry\.lock|uv\.lock|Gemfile(\.lock)?|composer\.(json|lock)|pom\.xml|build\.gradle(\.kts)?|Podfile(\.lock)?|pubspec\.(yaml|lock)|Package\.(swift|resolved)|[^/]+\.csproj)$/i) },
  { code: "data", label: "schema và dữ liệu", match: pathIs(/(^|\/)(migrations?|prisma)\/|\.(sql|prisma|graphqls?|gql|proto)$|(^|\/|[-_.])schema\.[a-z]+$/i) },
  { code: "api", label: "hợp đồng API", match: anyWord(/^(api|apis|routes?|routers?|controllers?|endpoints?|openapi|swagger|graphql|contracts?|webhooks?)$/) },
  // `auth…` nhưng không phải `author`, `authors`.
  { code: "security", label: "bảo mật và phân quyền", match: anyWord(/^(auth(?!or(?!i[sz]))|login|logout|signin|signup|sessions?$|oauth|oidc|saml|sso$|jwt|permission|roles?$|rbac$|acl$|secret|crypt|encrypt|decrypt|token|password|credential|csrf$|cors$|sanitiz|security)/) },
  { code: "money", label: "tiền và thanh toán", match: anyWord(/^(pay(ment|out|roll|pal)?s?$|billing|invoic|checkout|wallet|pric(e|ing)|refund|money|stripe|tax(es)?$|currenc|discount|coupon|ledger)/) },
];

const show = (files: string[]) => `${files.slice(0, 2).map((f) => `\`${f}\``).join(", ")}${files.length > 2 ? ` và ${files.length - 2} file khác` : ""}`;

/** Mọi vùng nhạy cảm mà MR chạm tới, theo đường dẫn mới lẫn cũ. */
export function sensitiveAreas(files: readonly RoutedFile[], guidancePaths: ReadonlySet<string>, extra: RoutingPolicy["sensitive"]): RoutingReasonDto[] {
  const paths = [...new Set(files.flatMap((f) => (f.oldPath ? [f.path, f.oldPath] : [f.path])))];
  const reason = (code: string, label: string, hit: string[]): RoutingReasonDto[] => (hit.length ? [{ code, text: `Chạm ${label}: ${show(hit)}`, files: hit }] : []);
  const inArea = (a: Area) => paths.filter((p) => (a.always || !["doc", "test"].includes(fileKind(p))) && a.match(p));
  return [
    ...AREAS.flatMap((a) => reason(a.code, a.label, a.code === "guidance" ? paths.filter((p) => inArea(a).includes(p) || guidancePaths.has(p)) : inArea(a))),
    ...extra.flatMap((s) => reason("custom", s.label, paths.filter((p) => s.paths.some((g) => minimatch(p, g, { dot: true }))))),
  ];
}
