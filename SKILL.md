---
name: cliche-check
description: Run a deterministic check for AI-writing clichés and punctuation issues on drafted prose such as PR descriptions, docs, commit messages, or notes.
---

# Cliché check

A deterministic sensor over prose you are about to show to a human. It checks Simon Willison's 39 AI-cliché patterns plus punctuation rules (`em-dash`, `en-dash` used as punctuation, and punctuation inside closing quotes).

It does not replace editorial judgement. Use it alongside structure and style guidance (such as `pr` or `writing-clearly-and-concisely`).

## Steps

1. Run `node scripts/check-cliches.mjs` from this skill's directory against the draft file (or pipe the draft via `--stdin`):

   ```bash
   node <skill-dir>/scripts/check-cliches.mjs path/to/draft.md
   node <skill-dir>/scripts/check-cliches.mjs --stdin < path/to/draft.md
   ```

   Pass `--no-style` if the target repo allows em-dashes, en-dashes as punctuation, or punctuation inside closing quotes.

   The script skips YAML frontmatter, fenced code blocks (including `diff`, `mermaid`, and `cardlink`), inline code, HTML comments, plain `>` blockquotes, and `> [!QUOTE]` / `> [!CITE]` callouts. Prose inside standard callouts (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!SUMMARY]`, and similar) is checked.

2. Inspect every hit (`<file>:<line> [<pattern-id>] "<match>"`):
   - Rewrite the sentence plainly when the hit is real AI fluff or a punctuation violation.
   - Leave a hit alone if rewriting would distort meaning, break a verbatim quote, or make the sentence more awkward than the original.

3. Re-run the script after editing. Stop when it exits `0`, or after 2 rewrite passes.

4. When reporting the finished draft, mention any hits you intentionally left alone and why.

## Flags and exit codes

Run `node <skill-dir>/scripts/check-cliches.mjs --help` for the full flag list.

| Flag | Effect |
| --- | --- |
| `--stdin` | Read from stdin |
| `--no-style` | Skip `em-dash`, `en-dash`, and `logical-quote` |
| `--no-cliches` | Skip the 39 upstream cliché patterns |
| `--json` | Emit structured JSON |
| `--list-patterns` | Print all pattern IDs and exit `0` |

The script exits `0` when clean, `1` when hits remain, and `2` on usage or file errors.
