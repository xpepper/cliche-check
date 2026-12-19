import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkText, maskNonProse } from "../scripts/check-cliches.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(__dirname, "../scripts/check-cliches.mjs");

function runCli(args, input) {
  return spawnSync(process.execPath, [CLI, ...args], {
    input,
    encoding: "utf8",
  });
}

describe("maskNonProse", () => {
  it("preserves line numbers when stripping frontmatter, code fences, and blockquotes", () => {
    const md = [
      "---",
      "title: Example — not prose",
      "tags: [til]",
      "---",
      "",
      "Clean intro.",
      "",
      "```diff",
      "+ It is not just a bug — it is crucial.",
      "```",
      "",
      "> Quoted text — it is not just fine, it is verbatim.",
      "",
      "Flag me here.",
    ].join("\n");

    const masked = maskNonProse(md);
    const lines = masked.split("\n");
    assert.equal(lines.length, md.split("\n").length);
    assert.equal(lines[5], "Clean intro.");
    assert.equal(lines[8], "");
    assert.equal(lines[11], "");
    assert.equal(lines[13], "Flag me here.");
  });

  it("handles tilde fences and cardlink blocks", () => {
    const md = [
      "~~~js",
      "const msg = 'delve into this — crucial';",
      "~~~",
      "",
      "```cardlink",
      "description: It is not just fast, it is seamless — really.",
      "```",
      "",
      "Normal line.",
    ].join("\n");

    const hits = checkText(md);
    assert.deepEqual(hits, []);
  });

  it("strips inline code spans without shifting line numbers", () => {
    const md = "Use `delve` and `\"plan.\"` and `a — b` as literal examples.";
    assert.deepEqual(checkText(md), []);
  });

  it("checks prose inside prose callouts but skips quote callouts", () => {
    const md = [
      "> [!QUOTE]",
      "> This is not just quoted, it is verbatim — keep it.",
      "",
      "> [!NOTE]",
      "> This line uses an em\u2014dash.",
    ].join("\n");

    const hits = checkText(md);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, "em-dash");
    assert.equal(hits[0].line, 5);
  });

  it("strips HTML comments such as Obsidian margin comments", () => {
    const md = "Clean line.\n<!--co:abc It is not just a comment — skip me. -->\nAlso clean.";
    assert.deepEqual(checkText(md), []);
  });
});

describe("checkText", () => {
  it("detects clichés across raw and link-stripped prose without duplicates", () => {
    const md = "It is **not just** a [[wrapper|helper]], it is a crucial platform.";
    const hits = checkText(md);
    const ids = hits.map((h) => h.id);
    assert.ok(ids.includes("not-just"));
    assert.equal(hits.filter((h) => h.id === "not-just").length, 1);
    assert.equal(hits[0].line, 1);
  });

  it("detects utm_source inside Markdown link URLs on raw prose", () => {
    const md = "See [the docs](https://example.com/guide?utm_source=chatgpt.com) for details.";
    const hits = checkText(md);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, "ai-leftovers");
    assert.equal(hits[0].line, 1);
  });

  it("detects em-dash, en-dash punctuation, and punctuation inside closing quotes", () => {
    const md = [
      "First sentence \u2014 split this.",
      "Second sentence \u2013 also split.",
      "The range 2024\u20132026 stays allowed.",
      'It depends on the definition of "plan."',
    ].join("\n");

    const hits = checkText(md, { cliches: false, style: true });
    assert.deepEqual(
      hits.map((h) => ({ id: h.id, line: h.line })),
      [
        { id: "em-dash", line: 1 },
        { id: "en-dash", line: 2 },
        { id: "logical-quote", line: 4 },
      ]
    );
  });

  it("ignores punctuation inside Markdown link targets", () => {
    const md = 'Read [the note](https://example.com/2024\u2014update) about "plans".';
    assert.deepEqual(checkText(md), []);
  });

  it("returns clean output for straightforward prose and a PR body with diagrams", () => {
    const prBody = [
      "## Summary",
      "",
      "Fix cache invalidation when the config file changes.",
      "",
      "```diff",
      " on(save)",
      "+  if content is unchanged",
      "+    return cached result",
      "```",
      "",
      "## Evidence",
      "",
      "- **Before:** test failed with stale config.",
      "- **After:** test passed in 14 ms.",
      "",
      "## Merge Danger",
      "",
      "**Door:** two-way",
      "",
      "**Blast Radius:** low",
    ].join("\n");

    assert.deepEqual(checkText(prBody), []);
  });

  it("respects cliches and style toggles", () => {
    const text = "It is not just fast \u2014 it is reliable.";
    assert.ok(checkText(text, { cliches: true, style: false }).every((h) => h.group === "cliche"));
    assert.ok(checkText(text, { cliches: false, style: true }).every((h) => h.group === "style"));
    assert.deepEqual(checkText(text, { cliches: false, style: false }), []);
  });
});

describe("CLI", () => {
  it("exits 0 on clean stdin", () => {
    const res = runCli(["--stdin"], "Short, clear sentence.");
    assert.equal(res.status, 0);
    assert.match(res.stdout, /OK: 0 hits/);
  });

  it("exits 1 and reports findings on dirty stdin", () => {
    const res = runCli(["--stdin"], "It is not just a fix \u2014 it is a refactor.");
    assert.equal(res.status, 1);
    assert.match(res.stdout, /\[not-just\]/);
    assert.match(res.stdout, /\[em-dash\]/);
    assert.match(res.stdout, /\(1 cliche, 1 style\)/);
  });

  it("outputs valid JSON with --json", () => {
    const res = runCli(["--stdin", "--json"], "It is not just a fix, it is a refactor.");
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].file, "<stdin>");
    assert.ok(parsed[0].hits.some((h) => h.id === "not-just"));
  });

  it("supports --no-style and --list-patterns", () => {
    const noStyle = runCli(["--stdin", "--no-style"], "Plain text \u2014 with dash.");
    assert.equal(noStyle.status, 0);

    const listOut = execFileSync(process.execPath, [CLI, "--list-patterns"], { encoding: "utf8" });
    assert.match(listOut, /cliche\s+not-just/);
    assert.match(listOut, /style\s+em-dash/);
    assert.equal(listOut.trim().split("\n").length, 42);
  });

  it("exits 2 on unknown option or missing file", () => {
    assert.equal(runCli(["--bogus"]).status, 2);
    assert.equal(runCli(["/nonexistent/file.md"]).status, 2);
  });
});
