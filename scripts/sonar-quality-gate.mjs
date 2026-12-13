#!/usr/bin/env node

/**
 * SonarCloud Quality Gate checker (Automatic Analysis companion).
 * EOL (2026-12-14): SonarCloud cancelled by the owner; workflow disabled.
 * Retained intact for a possible future re-enable. See the header of
 * .github/workflows/sonar-quality-gate.yml. Do not treat historical
 * SonarCloud verdicts as current quality signals.
 *
 * Polls the SonarCloud Web API for the quality-gate status of a project /
 * pull request and, on failure, prints the failing conditions plus the
 * relevant issue details so the root cause is visible directly in CI logs.
 *
 * Zero runtime dependencies (Node >= 22, global fetch). Fail-fast: the token
 * is read exclusively from the SONAR_TOKEN environment variable and is never
 * printed, logged, or persisted.
 *
 * Stale-verdict guards: right after a synchronize push, the SonarCloud API
 * keeps serving the PREVIOUS analysis result until the new Automatic
 * Analysis is indexed, so an observed verdict can belong to the prior head
 * (false ERROR and false OK alike). Two guards apply:
 *   1. Settle window (--settle, default 120s): verdicts observed before the
 *      settle deadline are recorded but never accepted; polling continues.
 *   2. Fresh-verdict stability (--stability, default 60s): even at or after
 *      the settle deadline, a verdict is accepted only once it has persisted
 *      unchanged for the stability window, counted from the later of the
 *      verdict's first sighting and the settle deadline. A stale verdict
 *      that flips once the re-analysis lands is caught by the flip; a stale
 *      verdict that merely outlives the settle deadline (observed 2026-11-16:
 *      the re-analysis indexed ~154s after push vs a 120s settle, so the
 *      first post-deadline poll still served the old FAILED verdict) is
 *      caught by the stability window. Set --settle 0 --stability 0 to
 *      disable both guards.
 *
 * Usage:
 *   SONAR_TOKEN=... node scripts/sonar-quality-gate.mjs \
 *     --organization dingjun1028 \
 *     --project DingJun1028_Omniesggo \
 *     [--pull-request 123 | --branch main] \
 *     [--timeout 600] [--interval 20] [--settle 120] [--stability 60] [--verbose]
 *
 * Exit codes: 0 = gate PASSED, 1 = gate FAILED, 2 = timeout / API error,
 * 3 = NOT COMPUTED for a pull request (inconclusive, see below).
 *
 * Not-computed semantics (exit 3): "never computed" is distinct from
 * "computed and FAILED" in both contexts.
 *   - PR context: Automatic Analysis produces no PR analyses for this
 *     project — observed on PR #409 and PR #410 (2026-12-13), where
 *     qualitygates/project_status?pullRequest=N returned 404 for the
 *     entire 600s poll window.
 *   - Branch context: from commit d5328a7 (2026-12-13) onward, main
 *     analyses stopped being computed at all — the API returned verdict
 *     NONE for two consecutive heads (d5328a7 and an empty-commit
 *     retrigger 3376892), across three full 600s polls, after computing
 *     normally up to 77229bf. That is a SonarCloud-side absence (settings,
 *     quota, or app authorization), not code quality evidence.
 * Either way the workflow downgrades exit 3 to a warning. A computed
 * ERROR still exits 1 and blocks. Note: verdict NONE is NOT a known
 * verdict — pollGate keeps polling until the deadline (a slow analysis
 * can still land), and decideGateOutcome maps NONE to not-computed.
 * (Pre-fix, NONE broke the poll early and main() exited 0 — a false
 * green on uncomputed gates; this change closes that hole.)
 */

import { pathToFileURL } from "node:url";

const DEFAULT_TIMEOUT_SECONDS = 600;
const DEFAULT_INTERVAL_SECONDS = 20;
const DEFAULT_SETTLE_SECONDS = 120;
const DEFAULT_STABILITY_SECONDS = 60;
const MAX_ISSUES = 50;

function parseArgs(argv) {
  const args = {
    organization: "dingjun1028",
    project: "DingJun1028_Omniesggo",
    pullRequest: null,
    branch: null,
    timeout: DEFAULT_TIMEOUT_SECONDS,
    interval: DEFAULT_INTERVAL_SECONDS,
    settle: DEFAULT_SETTLE_SECONDS,
    stability: DEFAULT_STABILITY_SECONDS,
    verbose: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) fail(`missing value for ${a}`);
      return argv[++i];
    };
    switch (a) {
      case "--organization": args.organization = next(); break;
      case "--project": args.project = next(); break;
      case "--pull-request": args.pullRequest = Number(next()); break;
      case "--branch": args.branch = next(); break;
      case "--timeout": args.timeout = Number(next()); break;
      case "--interval": args.interval = Number(next()); break;
      case "--settle": args.settle = Number(next()); break;
      case "--stability": args.stability = Number(next()); break;
      case "--verbose": args.verbose = true; break;
      case "--help": case "-h":
        console.log("See header comment for usage."); process.exit(0); break;
      default: fail(`unknown argument: ${a}`);
    }
  }
  if (!Number.isFinite(args.pullRequest) && !args.branch) args.branch = "main";
  if (args.pullRequest != null && args.branch && argv.includes("--pull-request")) {
    args.branch = null; // PR context takes precedence over an explicit branch.
  }
  if (args.interval < 5) fail("--interval must be >= 5 seconds");
  if (!Number.isFinite(args.settle) || args.settle < 0) fail("--settle must be >= 0 seconds");
  if (!Number.isFinite(args.stability) || args.stability < 0) fail("--stability must be >= 0 seconds");
  if (args.timeout < args.interval + args.settle + args.stability) {
    fail("--timeout must be >= --interval + --settle + --stability (both stale-verdict guards must fit inside the poll budget)");
  }
  return args;
}

function fail(message, code = 2) {
  console.error(`Error: ${message}`);
  process.exit(code);
}

async function api(path, params, token) {
  const url = new URL(`https://sonarcloud.io/api/${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const body = await res.text();
  if (res.status === 404) return { status: 404, data: null };
  if (!res.ok) {
    throw new Error(`SonarCloud API ${res.status} on ${path}: ${body.slice(0, 400)}`);
  }
  return { status: res.status, data: JSON.parse(body) };
}

function contextParams(args) {
  return args.pullRequest != null
    ? { projectKey: args.project, pullRequest: args.pullRequest }
    : { projectKey: args.project, branch: args.branch };
}

function formatConditions(status) {
  const rows = (status.conditions ?? []).map((c) => {
    const metric = c.metricKey ?? "";
    const value = `${c.value ?? "?"}${c.errorThreshold ? ` (threshold ${c.comparator} ${c.errorThreshold})` : ""}`;
    return `  [${c.status}] ${metric}: ${value}`;
  });
  return rows.length ? rows.join("\n") : "  (no conditions reported)";
}

async function fetchIssues(args, token, qualities) {
  const issues = [];
  for (const q of qualities) {
    const { data } = await api("issues/search", {
      organization: args.organization,
      componentKeys: args.project,
      ...(args.pullRequest != null ? { pullRequest: args.pullRequest } : { branch: args.branch }),
      impactSoftwareQualities: q,
      ps: MAX_ISSUES,
      s: "FILE_LINE", // SonarCloud issues/search 允許之排序值（ISSUE_KEY 非法，回 400）
    }, token);
    for (const it of data?.issues ?? []) {
      issues.push({
        rule: it.rule,
        severity: it.severity,
        component: (it.component ?? "").split(":").pop(),
        line: it.line ?? "-",
        message: (it.message ?? "").split("\n")[0],
      });
    }
    if (issues.length >= MAX_ISSUES) break;
  }
  return issues.slice(0, MAX_ISSUES);
}

function deriveQualities(conditions) {
  const failed = (conditions ?? []).filter((c) => c.status !== "OK");
  const qualities = [...new Set(failed.map((c) => {
    const key = c.metricKey ?? "";
    return key.startsWith("new_") ? key.replace(/^new_/, "").replace(/_rating$/, "").toUpperCase() : null;
  }).filter(Boolean))];
  return qualities.length ? qualities : ["SECURITY", "RELIABILITY", "MAINTAINABILITY"];
}

async function pollOnce(args, token) {
  try {
    const { status, data } = await api("qualitygates/project_status", contextParams(args), token);
    const projectStatus = status === 200 ? data?.projectStatus : null;
    if (projectStatus?.status) return projectStatus;
    if (args.verbose) console.log(`  ...gate not ready (HTTP ${status}); retrying.`);
    // Only a confirmed 404 (no PR analysis computed) may downgrade to the
    // exit-3 warning. Any other verdict-less response is an API error and
    // must stay blocking (exit 2) if it persists to the deadline.
    return status === 404
      ? { status: null, notComputed404: true }
      : { status: null, apiError: `unexpected HTTP ${status} without a projectStatus verdict` };
  } catch (err) {
    // Transient SonarCloud API errors (403/5xx/network, e.g. while the
    // Automatic Analysis for a fresh push is being re-indexed) are retried
    // until the deadline; if they never recover they stay exit 2, never
    // the exit-3 not-computed warning reserved for confirmed 404s.
    if (args.verbose) console.log(`  ...API error: ${err?.message ?? err}; retrying.`);
    return { status: null, apiError: err?.message ?? String(err) };
  }
}

function logVerdictFlip(previous, current) {
  if (previous === null) return;
  console.log(`  ...verdict flipped ${previous} -> ${current}; fresh analysis observed, waiting for it to hold steady (stale-verdict guard).`);
}

function logVerdictProgress(args, value, settled, stableFor, settleDeadline, now) {
  if (!args.verbose) return;
  if (!settled) {
    const waitMs = Math.max(0, settleDeadline - now);
    console.log(`  ...verdict ${value} seen inside the settle window; ${Math.ceil(waitMs / 1000)}s left before it can be trusted (stale-verdict guard).`);
  } else {
    console.log(`  ...verdict ${value} stable for ${Math.floor(stableFor / 1000)}s / ${args.stability}s (fresh-verdict stability guard).`);
  }
}

export async function pollGate(args, token, pollOnceImpl = pollOnce) {
  const startedAt = Date.now();
  const settleDeadline = startedAt + args.settle * 1000;
  const overallDeadline = startedAt + args.timeout * 1000;
  let lastStatus = null;
  // Latest inconclusive observation (UNKNOWN / NONE verdict, confirmed 404,
  // or API-error marker), tracked separately from computed verdicts so the
  // deadline fallback follows the LAST observation: NONE followed by
  // persistent API errors must stay blocking, not inherit the earlier NONE.
  let lastInconclusive = null;
  let verdict = null;      // currently observed verdict value
  let verdictSince = null; // when this verdict value was first observed
  while (Date.now() < overallDeadline) {
    const t0 = Date.now();
    const projectStatus = await pollOnceImpl(args, token);
    if (projectStatus && !projectStatus.status) lastInconclusive = projectStatus;
    if (projectStatus?.status) {
      lastStatus = projectStatus;
      if (projectStatus.status === "UNKNOWN" || projectStatus.status === "NONE") {
        lastInconclusive = projectStatus;
      }
      const value = projectStatus.status;
      if (value !== verdict) {
        logVerdictFlip(verdict, value);
        verdict = value;
        verdictSince = Date.now();
      }
      const now = Date.now();
      const settled = now >= settleDeadline;
      // Accept a verdict only once it has persisted unchanged for
      // --stability seconds, counted from the later of its first sighting
      // and the settle deadline:
      //  - counting from the settle deadline rejects a stale verdict that was
      //    already visible when polling started, no matter how "stable" it
      //    looks inside the settle window;
      //  - counting stability from a post-settle flip accepts a fresh verdict
      //    (e.g. stale ERROR flipping to OK once the re-analysis is indexed)
      //    as soon as it has held steady for the stability window.
      const effectiveSince = Math.max(verdictSince, settleDeadline);
      const stableFor = now - effectiveSince;
      // NONE is not a known verdict (no gate computed yet): keep polling
      // until the deadline so a slow analysis can still land, exactly like
      // UNKNOWN. Accepting NONE here previously false-greened main().
      const verdictKnown = value !== "UNKNOWN" && value !== "NONE";
      if (verdictKnown && settled && stableFor >= args.stability * 1000) break;
      logVerdictProgress(args, value, settled, stableFor, settleDeadline, now);
    }
    const elapsed = Date.now() - t0;
    await new Promise((r) => setTimeout(r, Math.max(0, args.interval * 1000 - elapsed)));
  }
  // A computed verdict (OK/WARN/ERROR) always wins. Otherwise the LAST
  // inconclusive observation decides: exhausted API errors stay blocking
  // (exit 2) even after an earlier NONE/UNKNOWN, while recovering from an
  // API error into NONE/UNKNOWN/a confirmed 404 is not-computed (exit 3).
  if (lastStatus && !["UNKNOWN", "NONE"].includes(lastStatus.status)) return lastStatus;
  return lastInconclusive ?? lastStatus;
}

/**
 * Map a poll result to the gate outcome. Pure (unit-testable without network).
 * "Not computed" (confirmed 404, UNKNOWN, or NONE after the full poll
 * window) is inconclusive in either context -> exit 3 warning. Exhausted
 * API errors and verdict-less results of unknown origin stay exit 2.
 */
export function decideGateOutcome(args, lastStatus) {
  const status = lastStatus?.status ?? null;
  if (status === "ERROR") return { action: "fail", exitCode: 1, status };
  if (status === "OK" || status === "WARN") return { action: "pass", exitCode: 0, status };
  // Exhausted API errors (403/5xx/network) stay blocking in both contexts.
  if (lastStatus?.apiError) return { action: "api-error", exitCode: 2, status };
  // Confirmed not-computed: a 404 (no analysis exists), an UNKNOWN verdict,
  // or a NONE verdict (analysis slot exists but the gate was never computed
  // — observed on main since d5328a7, 2026-12-13). Inconclusive in either
  // context -> exit 3 warning. Anything else verdict-less is fail-closed.
  const confirmedNotComputed =
    lastStatus?.notComputed404 || status === "UNKNOWN" || status === "NONE";
  if (!confirmedNotComputed) return { action: "api-error", exitCode: 2, status };
  return { action: "not-computed", exitCode: 3, status };
}

async function printIssues(args, token, status, where) {
  let issues = [];
  try {
    issues = await fetchIssues(args, token, deriveQualities(status.conditions));
  } catch (err) {
    console.log(`  (issue details unavailable: ${err?.message ?? err})`);
  }
  if (!issues.length) {
    console.log(`\nNo issues returned for the failing qualities on ${where}; check the SonarCloud UI for detail.`);
    return;
  }
  console.log(`\nTop ${issues.length} issue(s) on ${where}:`);
  for (const it of issues) {
    console.log(`  - [${it.severity}] ${it.rule} ${it.component}:${it.line} — ${it.message}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const token = process.env.SONAR_TOKEN;
  if (!token || !token.trim()) {
    fail("SONAR_TOKEN is not set. Provide it via environment; never hardcode it. (fail-fast policy)");
  }

  // 1. Validate the token once, up front.
  const { data: auth } = await api("authentication/validate", {}, token);
  if (!auth?.valid) fail("SONAR_TOKEN was rejected by SonarCloud (authentication/validate).");

  const where = args.pullRequest != null ? `PR #${args.pullRequest}` : `branch "${args.branch}"`;
  console.log(`SonarCloud quality gate: ${args.project} @ ${where} — polling up to ${args.timeout}s (settle ${args.settle}s, stability ${args.stability}s).`);

  // 2. Poll the gate until the Automatic Analysis has finished computing it,
  //    trusting only verdicts that survived both stale-verdict guards.
  const lastStatus = await pollGate(args, token);
  const outcome = decideGateOutcome(args, lastStatus);
  if (outcome.action === "not-computed") {
    const kind = args.pullRequest != null
      ? "PR analysis (Automatic Analysis produces none for this project; observed PR #409/#410)"
      : "branch analysis (verdict NONE since d5328a7, 2026-12-13; check SonarCloud Automatic Analysis settings, plan quota, and GitHub App authorization)";
    console.log(`Quality gate NOT COMPUTED for ${where} within ${args.timeout}s (last status: ${outcome.status ?? "none"}; ${kind}).`);
    console.log("Inconclusive, not a gate failure (exit 3): the workflow downgrades this to a warning. A computed ERROR still exits 1 and blocks.");
    process.exit(outcome.exitCode);
  }
  if (outcome.action === "api-error") {
    fail(`quality gate could not be read within ${args.timeout}s for ${where}: ${lastStatus?.apiError ?? "no verdict and no confirmed 404"}.`);
  }

  console.log(`Quality gate status: ${lastStatus.status}`);
  console.log(formatConditions(lastStatus));

  // 3. On failure, surface the concrete issues so the fix is evidence-driven.
  if (lastStatus.status === "ERROR" || lastStatus.status === "WARN") {
    await printIssues(args, token, lastStatus, where);
  }

  if (lastStatus.status === "ERROR") {
    console.error("Quality gate: FAILED");
    process.exit(1);
  }
  console.log("Quality gate: PASSED");
  process.exit(0);
}

// Run only when executed directly; tests import pollGate without triggering a poll.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => fail(err?.message ?? String(err)));
}
