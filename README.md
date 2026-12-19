# cliche-check

An agent skill and zero-dependency Node CLI that checks Markdown or plain-text prose for AI-writing clichés and punctuation issues.

It bundles Simon Willison's [LLM cliché highlighter](https://tools.simonwillison.net/llm-cliche-highlighter) (39 patterns, with `colon-triple` off by default for technical writing), repo-local custom patterns in `scripts/custom-patterns.mjs`, and three opinionated punctuation checks that are enabled by default:

- `em-dash`: flags em-dashes (`—`) in prose
- `en-dash`: flags en-dashes (`–`) used as punctuation, meaning with spaces on both sides (` – `). Tight en-dashes are allowed, whether in numeric ranges (`2024–2026`), other ranges (`Oct–Dec`, `P0–P3`), or compounds (`Human–AI`)
- `logical-quote`: flags commas and periods placed inside closing double quotes while skipping common abbreviations (`"e.g."`, `"etc."`, `"U.S."`)

Pass `--no-style` when checking prose for audiences or repos that allow em-dashes or American-style quote punctuation.

## Install

Install globally with [`npx skills`](https://github.com/vercel-labs/skills):

```bash
npx skills add xpepper/cliche-check -g
```

Or install from a local clone:

```bash
npx skills add /path/to/cliche-check -g
```

Update later with:

```bash
npx skills update cliche-check -g
```

Requires Node 20 or later (`node`). No `npm install` is needed, and `scripts/check-cliches.mjs` also runs standalone as a CLI without installing the skill.

## Usage

Check one or more files, pipe text from another command, or pass an in-memory draft via heredoc:

```bash
node scripts/check-cliches.mjs draft.md
node scripts/check-cliches.mjs README.md docs/guide.md
gh pr view --json body -q .body | node scripts/check-cliches.mjs --stdin
node scripts/check-cliches.mjs --stdin <<'EOF'
Draft text to check.
EOF
```

Sample output:

```text
draft.md:1 [not-just] "not just a fix, it is"
draft.md:1 [em-dash] "—" (in "It is not just a fix — it is a refactor.")

2 hits in 1 input (1 cliche, 1 style).
```

### Options

| Flag | Effect |
| --- | --- |
| `--stdin`, `-` | Read input from stdin (also used when no file paths are given) |
| `--no-style` | Skip `em-dash`, `en-dash`, and `logical-quote` |
| `--no-cliches` | Skip AI-cliché patterns (vendored and custom) |
| `--enable <id[,id...]>` | Enable pattern ID(s), such as `--enable colon-triple` |
| `--disable <id[,id...]>` | Disable pattern ID(s), such as `--disable logical-quote` |
| `--json` | Emit findings as JSON |
| `--list-patterns` | Print all pattern IDs with default state (`on`/`off`) and exit `0` |
| `-h`, `--help` | Show usage and exit `0` |

### JSON output

`--json` prints an array with one entry per input file (or `"<stdin>"`):

```json
[
  {
    "file": "draft.md",
    "hits": [
      {
        "id": "em-dash",
        "name": "Em-dash",
        "group": "style",
        "line": 1,
        "snippet": "—",
        "context": "It is not just a fix — it is a refactor."
      }
    ]
  }
]
```

`context` is included on style hits when surrounding text differs from `snippet`; `badge` is included on upstream count-based patterns (`no-chain`, `echo-triad`, `stacked-questions`, `sentence-anaphora`).

### Exit codes

- `0`: no hits found
- `1`: one or more hits found
- `2`: usage, unknown pattern ID, or file error

### What is skipped and checked

The checker masks non-prose sections while keeping line numbers aligned with the original file:

- YAML frontmatter at the top of the file (horizontal rules `---` are not masked)
- Fenced code blocks (` ``` ` and `~~~`, including `diff`, `mermaid`, `cardlink`, and fences nested inside callouts)
- Single-line and multi-line inline code spans
- HTML comments (`<!-- ... -->`)
- Markdown link URLs, bare URLs, and wikilink targets (`ai-leftovers` still scans raw links for `utm_source=` debris)
- Plain `>` blockquotes, `> [!QUOTE]` / `> [!CITE]`, and any callout type outside the built-in prose allowlist

Standard GitHub and Obsidian prose callouts in the 25-type allowlist (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`, `> [!SUMMARY]`, and similar) are unwrapped and checked.

Tight en-dashes with no surrounding spaces (ranges such as `2024–2026` and `Oct–Dec`, compounds such as `Human–AI`) and dotted abbreviations inside quotes (such as `"e.g."`, `"etc."`, and `"U.S."`) are allowed.

## Adding custom patterns

Add repo-local rules to `scripts/custom-patterns.mjs` instead of editing `scripts/vendor-patterns.mjs`, so refreshing upstream patterns stays a clean overwrite.

Each entry follows `{ id, group, name, description, find }` where `group` is `"cliche"` or `"style"` and `find(text)` returns `[{ start, end }]`:

```js
{
  id: "predate",
  group: "cliche",
  name: "“Predates” deflection",
  description: "Avoid using “predate(s/d)” to hand-wave existing issues.",
  find: findRegex(/\bpredat(?:e|es|ed|ing)\b/gi),
}
```

Custom patterns automatically work with Markdown masking, `--enable`, `--disable`, `--no-cliches` / `--no-style`, `--json`, and `--list-patterns`. Duplicate pattern IDs throw at load time so upstream updates cannot silently shadow custom rules.

## Tests

```bash
node --test tests/check-cliches.test.mjs
```

## Updating vendored patterns

`scripts/vendor-patterns.mjs` is vendored verbatim from `simonw/tools` (`llm-cliche-highlighter.html`, commit `a48d9920ff1cf203cd0070c3e8321283df50bf11`). To refresh it from upstream `main` with the provenance header and ESM export preserved:

```bash
SHA=$(curl -fsSL https://api.github.com/repos/simonw/tools/commits/main | node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.sha);')
curl -fsSL "https://raw.githubusercontent.com/simonw/tools/${SHA}/llm-cliche-highlighter.html" \
  | node -e '
    const sha = process.argv[1];
    const html = require("fs").readFileSync(0, "utf8");
    const impl = html.split("// ==== impl start ====")[1].split("// ==== impl end ====")[0].trim();
    console.log([
      "// Vendored from simonw/tools llm-cliche-highlighter.html",
      `// Source: https://github.com/simonw/tools/blob/${sha}/llm-cliche-highlighter.html`,
      `// Commit: ${sha}`,
      "// License: Apache-2.0 (see ./VENDORED-LICENSE-APACHE-2.0)",
      "",
      impl,
      "",
      "export { patterns, patternsById, collectMatches };",
    ].join("\n"));
  ' "$SHA" > scripts/vendor-patterns.mjs
```

## License and attribution

- Repository code (`SKILL.md`, `scripts/check-cliches.mjs`, `scripts/custom-patterns.mjs`, tests, and docs): MIT License (see [LICENSE](LICENSE)).
- The 39 cliché patterns in `scripts/vendor-patterns.mjs`: from [simonw/tools](https://github.com/simonw/tools), licensed under the Apache License 2.0 (see [scripts/VENDORED-LICENSE-APACHE-2.0](scripts/VENDORED-LICENSE-APACHE-2.0)).
