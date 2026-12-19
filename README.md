# cliche-check

An agent skill and zero-dependency Node CLI that checks Markdown or plain-text prose for AI-writing clichés and punctuation issues.

It bundles the pure-JS detection logic from Simon Willison's [LLM cliché highlighter](https://tools.simonwillison.net/llm-cliche-highlighter) (39 patterns) and adds three punctuation checks (`em-dash`, `en-dash` used as punctuation, and punctuation trapped inside closing quotes).

## Install

Once pushed to GitHub, install globally with [`npx skills`](https://github.com/vercel-labs/skills):

```bash
npx skills add <owner>/cliche-check -g
```

Update later with:

```bash
npx skills update cliche-check -g
```

Requires Node 20 or later (`node`). No `npm install` is needed.

## Usage

Check a file or pipe text via stdin:

```bash
node scripts/check-cliches.mjs draft.md
node scripts/check-cliches.mjs --stdin < draft.md
```

Sample output:

```text
draft.md:1 [not-just] "not just a fix, it is"
draft.md:1 [em-dash] "—"

2 hits in 1 input (1 cliche, 1 style).
```

### Options

| Flag | Effect |
| --- | --- |
| `--stdin`, `-` | Read input from stdin (also used when no file paths are given) |
| `--no-style` | Skip `em-dash`, `en-dash`, and `logical-quote` |
| `--no-cliches` | Skip the 39 upstream cliché patterns |
| `--json` | Emit findings as JSON |
| `--list-patterns` | Print all pattern IDs and exit `0` |
| `-h`, `--help` | Show usage and exit `0` |

### Exit codes

- `0`: no hits found
- `1`: one or more hits found
- `2`: usage or file error

### What is skipped

The checker masks non-prose sections while keeping line numbers aligned with the original file:

- YAML frontmatter at the top of the file
- Fenced code blocks (` ``` ` and `~~~`, including `diff`, `mermaid`, and `cardlink`)
- Inline code spans
- HTML comments (`<!-- ... -->`)
- Plain `>` blockquotes and `> [!QUOTE]` / `> [!CITE]` callouts

Standard prose callouts (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`, `> [!SUMMARY]`, and similar) are unwrapped and checked.

Numeric ranges with en-dashes (such as `2024–2026`) are allowed.

## Tests

```bash
node --test tests/check-cliches.test.mjs
```

## Updating vendored patterns

`scripts/vendor-patterns.mjs` is vendored verbatim from `simonw/tools` (`llm-cliche-highlighter.html`, commit `a48d9920ff1cf203cd0070c3e8321283df50bf11`). To inspect or refresh it from upstream `main`:

```bash
curl -fsSL https://raw.githubusercontent.com/simonw/tools/main/llm-cliche-highlighter.html \
  | node -e '
    const html = require("fs").readFileSync(0, "utf8");
    const impl = html.split("// ==== impl start ====")[1].split("// ==== impl end ====")[0].trim();
    console.log(impl);
  '
```

## Attribution

The 39 cliché patterns in `scripts/vendor-patterns.mjs` are from [simonw/tools](https://github.com/simonw/tools), licensed under the Apache License 2.0 (see [scripts/VENDORED-LICENSE-APACHE-2.0](scripts/VENDORED-LICENSE-APACHE-2.0)).
