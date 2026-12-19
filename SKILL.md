---
name: cliche-check
description: Post-draft audit for AI-writing clichés, AI slop, and punctuation issues (em-dashes, en-dashes, quote punctuation). Run automatically after drafting human-facing prose such as PR descriptions, docs, READMEs, or notes before handing off or publishing, or whenever asked to check or de-slop writing.
---

# Cliché check

A deterministic checker over prose you are about to show to a human. It runs Simon Willison's AI-cliché patterns (`colon-triple` off by default for technical writing) plus three punctuation checks (`em-dash`, `en-dash` used as punctuation, and punctuation inside closing quotes).

It complements drafting guidance (such as `pr` or `writing-clearly-and-concisely`) and does not replace editorial judgement.

## Steps

1. Run `<skill-dir>/scripts/check-cliches.mjs` from the current working directory against the draft file, or pipe an in-memory draft via a quoted heredoc:

   ```bash
   node <skill-dir>/scripts/check-cliches.mjs path/to/draft.md
   node <skill-dir>/scripts/check-cliches.mjs --stdin <<'EOF'
   ...draft text...
   EOF
   ```

   - Pass `--no-style` when the target repo or audience expects em-dashes, en-dashes as punctuation, or American-style quotes.
   - Pass `--enable colon-triple` when checking essays or blog posts.

2. Inspect every hit (`<file>:<line> [<pattern-id>] "<match>"`):
   - Rewrite the sentence plainly when the hit is real AI filler or a punctuation violation.
   - Leave a hit alone if rewriting would distort meaning, break a verbatim quote, or make technical prose more awkward. Expected false positives include complete quoted sentences in `logical-quote` and unquoted dotted filenames in `sentence-anaphora`.

3. Re-run the checker after editing. Stop when it exits `0`, or after 2 rewrite passes.

4. Mention any hits you intentionally left alone and why. When a check inside a larger task exits `0`, keep your final response focused without adding boilerplate about the clean check unless the user asked for a cliché check.

## Reference

- Exit codes: `0` clean, `1` hits found, `2` usage or file error.
- Masking: skips YAML frontmatter, fenced code blocks (including inside callouts), inline code, HTML comments, URL targets, plain `>` blockquotes, and unknown callouts; unwraps and checks standard GitHub/Obsidian callouts (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, and similar).
- Run `node <skill-dir>/scripts/check-cliches.mjs --help` or `--list-patterns` for all flags and pattern IDs.
