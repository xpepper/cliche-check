import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkText, maskNonProse } from "../scripts/check-cliches.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const CLI = resolve(REPO_ROOT, "scripts/check-cliches.mjs");

function runCli(args, input, cliPath = CLI) {
  return spawnSync(process.execPath, [cliPath, ...args], {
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

  it("does not treat horizontal rules at line 1 as YAML frontmatter", () => {
    const md = [
      "---",
      "",
      "It is not just broken \u2014 it is skipped.",
      "",
      "---",
      "",
      "Footer.",
    ].join("\n");

    const hits = checkText(md);
    assert.ok(hits.some((h) => h.id === "not-just" && h.line === 3));
    assert.ok(hits.some((h) => h.id === "em-dash" && h.line === 3));
  });

  it("handles tilde fences, cardlink blocks, and inline triple-backtick spans", () => {
    const md = [
      "~~~js",
      "const msg = 'delve into this — crucial';",
      "~~~",
      "",
      "```cardlink",
      "description: It is not just fast, it is seamless — really.",
      "```",
      "",
      "```foo``` is clean.",
      "Flag this em\u2014dash on line 10.",
    ].join("\n");

    const hits = checkText(md);
    assert.deepEqual(
      hits.map((h) => ({ id: h.id, line: h.line })),
      [{ id: "em-dash", line: 10 }]
    );
  });

  it("strips single-line, multi-backtick, and multi-line inline code spans without shifting line numbers", () => {
    const md = [
      "Use `delve` and ``a `b` — c`` and `\"plan.\"` as literal examples.",
      "Also wrap `delve",
      "seamless` across lines.",
      "Flag this em\u2014dash on line 4.",
    ].join("\n");

    const hits = checkText(md);
    assert.deepEqual(
      hits.map((h) => ({ id: h.id, line: h.line })),
      [{ id: "em-dash", line: 4 }]
    );
  });

  it("checks prose inside prose callouts, masks code fences inside them, and skips quote/unknown callouts", () => {
    const md = [
      "> [!QUOTE]",
      "> This is not just quoted, it is verbatim — keep it.",
      "",
      "> [!CUSTOM]",
      "> Unknown callout — skipped by allowlist.",
      "",
      "> [!NOTE]",
      "> ```js",
      "> const x = 'delve — crucial';",
      "> ```",
      "> This line uses an em\u2014dash.",
    ].join("\n");

    const hits = checkText(md);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, "em-dash");
    assert.equal(hits[0].line, 11);
  });

  it("strips HTML comments such as Obsidian margin comments", () => {
    const md = "Clean line.\n<!--co:abc It is not just a comment — skip me. -->\nAlso clean.";
    assert.deepEqual(checkText(md), []);
  });

  it("handles CRLF line endings identically to LF", () => {
    const md = "Needs three things: alpha, beta, and gamma.\r\nClean line.\r\n";
    const hits = checkText(md, { enable: ["colon-triple"] });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, "colon-triple");
    assert.equal(hits[0].line, 1);
  });
});

describe("checkText", () => {
  it("detects clichés across bold, italic, and wikilink prose without duplicates", () => {
    const md = [
      "It is **not just** a [[wrapper|helper]], it is a platform.",
      "",
      "It is not just a **wrapper**, but a platform.",
      "",
      "It is *not just* a fix, but a rewrite.",
    ].join("\n");

    const hits = checkText(md);
    assert.deepEqual(
      hits.map((h) => ({ id: h.id, line: h.line })),
      [
        { id: "not-just", line: 1 },
        { id: "not-just", line: 3 },
        { id: "not-just", line: 5 },
      ]
    );
  });

  it("does not false-positive on URL slugs, wikilink targets, or links with parentheses", () => {
    const md = [
      "See [the guide](https://example.com/delve-into-seamless-landscape) for details.",
      "Read [[seamless-deploy|the deploy guide]] and [Foo](https://en.wikipedia.org/wiki/Foo_(bar)).",
      "Or visit https://example.com/delve-into-seamless-landscape directly.",
    ].join("\n");

    assert.deepEqual(checkText(md), []);
  });

  it("detects utm_source inside Markdown link URLs on raw prose without duplicating plain leftovers", () => {
    const md = [
      "See [the docs](https://example.com/guide?utm_source=chatgpt.com) for details.",
      "As of my last update, that link was broken.",
    ].join("\n");

    const hits = checkText(md);
    assert.deepEqual(
      hits.map((h) => ({ id: h.id, line: h.line })),
      [
        { id: "ai-leftovers", line: 1 },
        { id: "ai-leftovers", line: 2 },
      ]
    );
  });

  it("suppresses overlapping cliché patterns via collectMatches", () => {
    const hits = checkText("That is the whole point.");
    assert.deepEqual(
      hits.map((h) => h.id),
      ["whole"]
    );
  });

  it("does not false-positive on standard Markdown bullet lists, tables, or headings above paragraphs", () => {
    const md = [
      "# The Balanced Coupling Model",
      "",
      "A short reference for the Balanced Coupling model.",
      "",
      "- **Before:** test failed with stale config.",
      "- **After:** test passed in 14 ms.",
      "- **Risk:** low.",
      "",
      "| Flag | Effect |",
      "| --- | --- |",
      "| `--enable` | Enable pattern ID(s), such as `colon-triple` |",
      "| `--disable` | Disable pattern ID(s), such as `logical-quote` |",
    ].join("\n");

    assert.deepEqual(checkText(md), []);
  });

  it("still detects clichés inside individual Markdown table cells", () => {
    const md = [
      "| Option | Description |",
      "| --- | --- |",
      "| `--fast` | Delve into seamless options |",
    ].join("\n");

    assert.deepEqual(
      checkText(md).map((h) => ({ id: h.id, snippet: h.snippet })),
      [
        { id: "ai-vocab", snippet: "Delve" },
        { id: "ai-vocab", snippet: "seamless" },
      ]
    );
  });

  it("still detects genuine anaphora across bullet items", () => {
    const md = [
      "- Maybe nobody needed it.",
      "- Maybe it broke the build.",
      "- Maybe we should revert.",
    ].join("\n");

    const hits = checkText(md);
    assert.deepEqual(
      hits.map((h) => h.id),
      ["sentence-anaphora"]
    );
  });

  it("detects multiple em-dashes, en-dash punctuation, and logical-quote edge cases on one line", () => {
    const md = [
      "First \u2014 second \u2014 third.",
      "Second sentence \u2013 also split.",
      "The range 2024\u20132026 stays allowed.",
      'Compare "plan.", "2026.", "clich\u00e9.", "*italic*.", "e.g.", "etc.", and "U.S." here.',
    ].join("\n");

    const hits = checkText(md, { cliches: false, style: true });
    assert.deepEqual(
      hits.map((h) => ({ id: h.id, line: h.line, snippet: h.snippet })),
      [
        { id: "em-dash", line: 1, snippet: "\u2014" },
        { id: "em-dash", line: 1, snippet: "\u2014" },
        { id: "en-dash", line: 2, snippet: "\u2013" },
        { id: "logical-quote", line: 4, snippet: 'plan."' },
        { id: "logical-quote", line: 4, snippet: '2026."' },
        { id: "logical-quote", line: 4, snippet: 'clich\u00e9."' },
        { id: "logical-quote", line: 4, snippet: 'italic."' },
      ]
    );
    assert.ok(hits[0].context.includes("First \u2014 second"));
    assert.ok(hits[1].context.includes("second \u2014 third"));
  });

  it("allows tight en-dashes in numeric and non-numeric ranges and open compounds", () => {
    const md = [
      "The range 2024\u20132026 stays allowed.",
      "Shipped Oct\u2013Dec 2025 and Feb\u2013Aug 2026, covering P0\u2013P3, v1\u2013v3, v0.2.0\u2013v0.2.8, and PRs #1\u2013#12.",
      "Claude Code\u2013style skills support Human\u2013AI collaboration and a Planner\u2013Executor split.",
    ].join("\n");

    assert.deepEqual(checkText(md), []);
  });

  it("still flags spaced en-dashes in prose, headings, table cells, and across line breaks", () => {
    const md = [
      "Take a thing \u2013 and another.",
      "It changes the vibes \u2013 how it feels to collaborate.",
      "# Paseo \u2013 Run Claude Code from your phone",
      "",
      "| Tool | Notes |",
      "| --- | --- |",
      "| Paseo | Mobile client \u2013 works offline |",
      "",
      "Two options \u2013",
      "one and two.",
    ].join("\n");

    assert.deepEqual(
      checkText(md, { cliches: false, style: true }).map((h) => ({ id: h.id, line: h.line, snippet: h.snippet })),
      [
        { id: "en-dash", line: 1, snippet: "\u2013" },
        { id: "en-dash", line: 2, snippet: "\u2013" },
        { id: "en-dash", line: 3, snippet: "\u2013" },
        { id: "en-dash", line: 7, snippet: "\u2013" },
        { id: "en-dash", line: 9, snippet: "\u2013" },
      ]
    );
  });

  it("ignores punctuation inside Markdown link targets", () => {
    const md = 'Read [the note](https://example.com/2024\u2014update) about "plans".';
    assert.deepEqual(checkText(md), []);
  });

  it("keeps colon-triple off by default and supports enable/disable overrides", () => {
    const commit = "feat: add parser, validator, and formatter.";
    assert.deepEqual(checkText(commit), []);
    assert.deepEqual(
      checkText(commit, { enable: ["colon-triple"] }).map((h) => h.id),
      ["colon-triple"]
    );
    assert.deepEqual(
      checkText("Plain text \u2014 with dash.", { disable: ["em-dash"] }),
      []
    );
    assert.throws(() => checkText("text", { enable: ["does-not-exist"] }), /Unknown pattern ID/);
  });

  it("detects custom patterns like predate while respecting word boundaries, masking, and toggles", () => {
    const md = [
      "This bug predates the refactor.",
      "Those files predate v2, predated the move, and are predating the release.",
      "Ignore `predates` in code, [links](https://example.com/predates), and unrelated update/validate/candidate words.",
      "> Quoted text predates this change.",
    ].join("\n");

    const hits = checkText(md);
    assert.deepEqual(
      hits.map((h) => ({ id: h.id, group: h.group, line: h.line, snippet: h.snippet })),
      [
        { id: "predate", group: "cliche", line: 1, snippet: "predates" },
        { id: "predate", group: "cliche", line: 2, snippet: "predate" },
        { id: "predate", group: "cliche", line: 2, snippet: "predated" },
        { id: "predate", group: "cliche", line: 2, snippet: "predating" },
      ]
    );
    assert.equal(checkText("This bug predates the refactor.", { style: false }).length, 1);
    assert.deepEqual(checkText("This bug predates the refactor.", { cliches: false }), []);
    assert.deepEqual(checkText("This bug predates the refactor.", { disable: ["predate"] }), []);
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

  it("exits 1 and reports findings with context on dirty stdin", () => {
    const res = runCli(["--stdin"], "It is not just a fix \u2014 it is a refactor.");
    assert.equal(res.status, 1);
    assert.match(res.stdout, /\[not-just\]/);
    assert.match(res.stdout, /\[em-dash\] "—" \(in /);
    assert.match(res.stdout, /\(1 cliche, 1 style\)/);
  });

  it("works when invoked through a symlinked skill directory", () => {
    const tmp = mkdtempSync(join(tmpdir(), "cliche-symlink-"));
    try {
      const linkDir = join(tmp, "cliche-check");
      symlinkSync(REPO_ROOT, linkDir);
      const res = runCli(
        ["--stdin"],
        "It is not just broken \u2014 it is caught.",
        join(linkDir, "scripts/check-cliches.mjs")
      );
      assert.equal(res.status, 1);
      assert.match(res.stdout, /\[not-just\]/);
      assert.match(res.stdout, /\[em-dash\]/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("outputs valid JSON with --json", () => {
    const res = runCli(["--stdin", "--json"], "It is not just a fix \u2014 it is a refactor.");
    assert.equal(res.status, 1);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].file, "<stdin>");
    assert.ok(parsed[0].hits.some((h) => h.id === "not-just"));
    const dash = parsed[0].hits.find((h) => h.id === "em-dash");
    assert.ok(dash?.context);
  });

  it("supports --no-style, --enable, --disable, and --list-patterns", () => {
    const noStyle = runCli(["--stdin", "--no-style"], "Plain text \u2014 with dash.");
    assert.equal(noStyle.status, 0);

    const enabled = runCli(["--stdin", "--enable", "colon-triple"], "feat: add parser, validator, and formatter.");
    assert.equal(enabled.status, 1);
    assert.match(enabled.stdout, /\[colon-triple\]/);

    const disabled = runCli(["--stdin", "--disable=em-dash,logical-quote"], 'Plain \u2014 "plan."');
    assert.equal(disabled.status, 0);

    const listOut = execFileSync(process.execPath, [CLI, "--list-patterns"], { encoding: "utf8" });
    assert.match(listOut, /cliche\s+on\s+not-just/);
    assert.match(listOut, /cliche\s+off\s+colon-triple/);
    assert.match(listOut, /cliche\s+on\s+predate/);
    assert.match(listOut, /style\s+on\s+em-dash/);
    assert.equal(listOut.trim().split("\n").length, 43);
  });

  it("exits 2 on unknown option, unknown pattern ID, missing flag value, or missing file", () => {
    assert.equal(runCli(["--bogus"]).status, 2);
    assert.equal(runCli(["--enable", "nope", "--stdin"], "clean").status, 2);
    assert.equal(runCli(["--disable"]).status, 2);
    assert.equal(runCli(["/nonexistent/file.md"]).status, 2);
  });
});
