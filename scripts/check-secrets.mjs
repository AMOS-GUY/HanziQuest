#!/usr/bin/env node
/**
 * Secret guard (D-101). GitHub secret scanning only knows provider formats it supports, and it has
 * no pattern for Alibaba Model Studio (DashScope). This check covers that gap and the project's own
 * rules. It runs in three places:
 *
 *   node scripts/check-secrets.mjs --staged        pre-commit hook (.githooks/pre-commit)
 *   node scripts/check-secrets.mjs --range A..B    CI: every commit of a pull request or push
 *   node scripts/check-secrets.mjs --all           every tracked file (CI and `npm run secrets:check`)
 *
 * Findings print the file, line and rule, never the matched value. Plain Node, no dependencies, so
 * the hook is fast and works before `npm install`.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Placeholder values that are fine to commit (examples, docs, tests). */
const PLACEHOLDER =
  /REPLACE_ME|CHANGE_ME|your[-_ ]?(key|token|secret)|<[^>]*>|\$\{|\$\(|example|placeholder|dummy|xxxx|\*{3,}|\.\.\.|^"?"?$/i;

/** Content rules. Each one names what it found, never the value. */
export const RULES = [
  {
    id: "dashscope-key",
    what: "DashScope / Model Studio API key (sk-…)",
    re: /\bsk-(?:sp-|ws-)?[A-Za-z0-9]{24,}\b/,
  },
  {
    id: "dashscope-assignment",
    what: "a value assigned to a DASHSCOPE_* variable",
    re: /\bDASHSCOPE_[A-Z0-9_]*\s*[:=]\s*["']?([^\s"'#]+)/,
    valueGroup: 1,
  },
  {
    id: "model-studio-workspace",
    what: "Model Studio workspace endpoint (identifies a workspace)",
    re: /\bws-[a-z0-9]{8,}\.[a-z0-9-]+\.maas\.aliyuncs\.com\b/i,
  },
  {
    id: "alibaba-access-key",
    what: "Alibaba Cloud AccessKey ID",
    re: /\bLTAI[0-9A-Za-z]{12,30}\b/,
  },
  {
    id: "private-key",
    what: "private key block",
    re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/,
  },
  { id: "age-secret", what: "age secret key", re: /AGE-SECRET-KEY-1[0-9A-Z]{50,}/ },
  {
    id: "github-token",
    what: "GitHub token",
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
  },
  { id: "aws-key", what: "AWS access key ID", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: "google-key", what: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "slack-token", what: "Slack token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { id: "stripe-live", what: "Stripe live key", re: /\b[sr]k_live_[A-Za-z0-9]{16,}/ },
  { id: "neon-password", what: "Neon password", re: /\bnpg_[A-Za-z0-9]{12,}\b/ },
  {
    id: "remote-database-url",
    what: "database URL with a password for a non-local host",
    re: /\bpostgres(?:ql)?:\/\/[^:\s"'/@]+:([^@\s"'/]{4,})@(?!localhost|127\.0\.0\.1|\[::1\]|db[:/]|postgres[:/]|host[:/])([A-Za-z0-9.-]+)/i,
    valueGroup: 1,
  },
  {
    id: "auth-secret",
    what: "a value for AUTH_SECRET / NEXTAUTH_SECRET / ERASURE_LEDGER_KEY",
    re: /\b(?:AUTH_SECRET|NEXTAUTH_SECRET|ERASURE_LEDGER_KEY)\s*[:=]\s*["']?([A-Za-z0-9+/=_-]{20,})/,
    valueGroup: 1,
  },
];

/** File names that must never be committed. */
const FORBIDDEN_FILE =
  /(^|\/)(\.env(\.[^/]*)?|[^/]*\.env|secrets?\.[^/]+|[^/]*\.(pem|p12|pfx|key)|id_(rsa|ed25519|ecdsa)[^/]*|\.npmrc|\.netrc)$|^\.local\//i;
const ALLOWED_FILE = /(^|\/)\.env(\.staging)?\.example$/;

/** This file and its tests describe the patterns, so they are not scanned for them. */
const SELF = /^(scripts\/check-secrets\.mjs|tests\/unit\/check-secrets\.test\.ts)$/;

export function forbiddenFileName(path) {
  return FORBIDDEN_FILE.test(path) && !ALLOWED_FILE.test(path);
}

/** Findings for one line of text. Values are never returned. */
export function scanLine(line) {
  const found = [];
  for (const rule of RULES) {
    const m = rule.re.exec(line);
    if (!m) continue;
    if (rule.valueGroup && PLACEHOLDER.test(m[rule.valueGroup] ?? "")) continue;
    found.push({ rule: rule.id, what: rule.what });
  }
  return found;
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** Added lines per file from a unified diff (`git diff` or `git log -p`). */
export function addedLines(patch) {
  const out = [];
  let file = null;
  let line = 0;
  let commit = null;
  for (const raw of patch.split("\n")) {
    if (raw.startsWith("commit ")) commit = raw.slice(7, 19);
    else if (raw.startsWith("+++ ")) file = raw === "+++ /dev/null" ? null : raw.slice(6);
    else if (raw.startsWith("@@")) line = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0) - 1;
    else if (raw.startsWith("+") && file)
      out.push({ file, line: ++line, text: raw.slice(1), commit });
    else if (!raw.startsWith("-") && !raw.startsWith("\\")) line++;
  }
  return out;
}

function scanAdded(lines) {
  const findings = [];
  for (const l of lines) {
    if (SELF.test(l.file)) continue;
    for (const f of scanLine(l.text))
      findings.push({ ...f, file: l.file, line: l.line, commit: l.commit });
  }
  return findings;
}

function namesIn(paths) {
  return paths
    .filter((p) => p && forbiddenFileName(p))
    .map((file) => ({
      rule: "forbidden-file",
      what: "a file name that must never be committed",
      file,
    }));
}

export function run(argv) {
  const mode = argv[0] ?? "--all";
  let findings = [];
  if (mode === "--staged") {
    const names = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]).split("\n");
    findings = [
      ...namesIn(names),
      ...scanAdded(
        addedLines(git(["diff", "--cached", "-U0", "--no-color", "--diff-filter=ACMR"])),
      ),
    ];
  } else if (mode === "--range") {
    const range = argv[1];
    if (!range) throw new Error("--range needs A..B");
    const names = git(["log", "--format=", "--name-only", "--diff-filter=AR", range]).split("\n");
    findings = [
      ...namesIn([...new Set(names)]),
      ...scanAdded(
        addedLines(git(["log", "-p", "-U0", "--no-color", "--format=commit %H", range])),
      ),
    ];
  } else if (mode === "--all") {
    const files = git(["ls-files", "-z"]).split("\0").filter(Boolean);
    findings = namesIn(files);
    for (const file of files) {
      if (SELF.test(file)) continue;
      let text;
      try {
        text = git(["show", `:${file}`]);
      } catch {
        continue;
      }
      if (text.includes("\0")) continue; // binary
      text.split("\n").forEach((t, i) => {
        for (const f of scanLine(t)) findings.push({ ...f, file, line: i + 1 });
      });
    }
  } else {
    throw new Error(`Unknown mode ${mode}. Use --staged, --range A..B or --all.`);
  }
  return findings;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const findings = run(process.argv.slice(2));
  if (findings.length === 0) {
    console.log("Secret check: nothing found.");
  } else {
    console.error(`Secret check: ${findings.length} finding(s). Values are not shown.`);
    for (const f of findings)
      console.error(
        `  ${f.file}${f.line ? `:${f.line}` : ""}${f.commit ? ` (commit ${f.commit})` : ""}: ${f.what} [${f.rule}]`,
      );
    console.error(
      "Remove the secret (and revoke it if it is real). Placeholders like REPLACE_ME are allowed. " +
        'See docs/SECURITY.md, "Secret guard".',
    );
    process.exit(1);
  }
}
