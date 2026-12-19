#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { patterns as clichePatterns } from "./vendor-patterns.mjs";

const PROSE_CALLOUTS = new Set([
  "note",
  "summary",
  "tldr",
  "tip",
  "hint",
  "important",
  "warning",
  "caution",
  "attention",
  "info",
  "abstract",
  "todo",
  "success",
  "check",
  "done",
  "question",
  "help",
  "faq",
  "failure",
  "fail",
  "missing",
  "danger",
  "error",
  "bug",
  "example",
]);

export const stylePatterns = [
  {
    id: "em-dash",
    group: "style",
    name: "Em-dash",
    description: "Avoid em-dashes in prose. Use a comma, colon, parentheses, or two sentences.",
    find: findRegex(/\u2014/g),
  },
  {
    id: "en-dash",
    group: "style",
    name: "En-dash as punctuation",
    description: "Avoid en-dashes used as punctuation. Numeric ranges like 10–20 are allowed.",
    find: findRegex(/(?<!\d)\u2013|\u2013(?!\d)/g),
  },
  {
    id: "logical-quote",
    group: "style",
    name: "Punctuation inside closing quote",
    description: "Place commas and full stops outside closing quotes unless part of the quoted sentence.",
    find: findRegex(/[A-Za-z,][.,]["\u201d]/g),
  },
];

function findRegex(re) {
  return (text) => {
    const hits = [];
    for (const match of text.matchAll(re)) {
      hits.push({ start: match.index, end: match.index + match[0].length });
    }
    return hits;
  };
}

function stripInlineCode(line) {
  // Replace single- or multi-backtick code spans with spaces to keep offsets aligned.
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] === "`") {
      let tickLen = 0;
      while (i + tickLen < line.length && line[i + tickLen] === "`") {
        tickLen += 1;
      }
      const closer = "`".repeat(tickLen);
      const end = line.indexOf(closer, i + tickLen);
      if (end !== -1) {
        const spanEnd = end + tickLen;
        out += " ".repeat(spanEnd - i);
        i = spanEnd;
        continue;
      }
    }
    out += line[i];
    i += 1;
  }
  return out;
}

function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, (match) => match.replace(/[^\n]/g, " "));
}

export function maskNonProse(markdown) {
  const withoutComments = stripHtmlComments(markdown);
  const lines = withoutComments.split("\n");
  const out = [];

  let i = 0;
  if (lines[0]?.trim() === "---") {
    let end = -1;
    for (let j = 1; j < lines.length; j += 1) {
      const trimmed = lines[j].trim();
      if (trimmed === "---" || trimmed === "...") {
        end = j;
        break;
      }
    }
    if (end !== -1) {
      for (let j = 0; j <= end; j += 1) {
        out.push("");
      }
      i = end + 1;
    }
  }

  let activeFence = null; // { char, len }
  let inProseCallout = false;
  let inQuoteBlock = false;

  for (; i < lines.length; i += 1) {
    const line = lines[i];

    if (activeFence) {
      out.push("");
      const fenceClose = new RegExp(`^\\s*${activeFence.char}{${activeFence.len},}\\s*$`);
      if (fenceClose.test(line)) {
        activeFence = null;
      }
      continue;
    }

    const fenceOpen = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceOpen) {
      activeFence = { char: fenceOpen[1][0], len: fenceOpen[1].length };
      inProseCallout = false;
      inQuoteBlock = false;
      out.push("");
      continue;
    }

    const blockquoteMatch = line.match(/^\s*>(.*)$/);
    if (blockquoteMatch) {
      const inner = blockquoteMatch[1];
      const calloutHeader = inner.match(/^\s*\[!([A-Za-z-]+)\][+-]?\s*(.*)$/);
      if (calloutHeader) {
        const type = calloutHeader[1].toLowerCase();
        if (PROSE_CALLOUTS.has(type)) {
          inProseCallout = true;
          inQuoteBlock = false;
          out.push(stripInlineCode(calloutHeader[2]));
        } else {
          inProseCallout = false;
          inQuoteBlock = true;
          out.push("");
        }
        continue;
      }
      if (inProseCallout && !inQuoteBlock) {
        out.push(stripInlineCode(inner.replace(/^ /, "")));
      } else {
        inQuoteBlock = true;
        out.push("");
      }
      continue;
    }

    inProseCallout = false;
    inQuoteBlock = false;
    out.push(stripInlineCode(line));
  }

  return out.join("\n");
}

export function stripInlineMarkdown(prose) {
  return prose
    .split("\n")
    .map((line) =>
      line
        .replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/\*\*/g, "")
    )
    .join("\n");
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") {
      line += 1;
    }
  }
  return line;
}

function normalizeSnippet(text) {
  return text.replace(/\s+/g, " ").trim();
}

export function checkText(text, { cliches = true, style = true } = {}) {
  const rawProse = maskNonProse(text);
  const plainProse = stripInlineMarkdown(rawProse);
  const seen = new Set();
  const hits = [];

  const record = (pattern, group, sourceText, match) => {
    const line = lineNumberAt(sourceText, match.start);
    const snippet = normalizeSnippet(sourceText.slice(match.start, match.end));
    const key = `${pattern.id}:${line}:${snippet.toLowerCase()}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    hits.push({
      id: pattern.id,
      name: pattern.name,
      group,
      line,
      snippet,
      ...(match.badge ? { badge: match.badge } : {}),
    });
  };

  if (cliches) {
    for (const pattern of clichePatterns) {
      for (const match of pattern.find(rawProse)) {
        record(pattern, "cliche", rawProse, match);
      }
      for (const match of pattern.find(plainProse)) {
        record(pattern, "cliche", plainProse, match);
      }
    }
  }

  if (style) {
    for (const pattern of stylePatterns) {
      for (const match of pattern.find(plainProse)) {
        record(pattern, "style", plainProse, match);
      }
    }
  }

  hits.sort((a, b) => a.line - b.line || a.id.localeCompare(b.id));
  return hits;
}

function printHelp() {
  console.log(`Usage: check-cliches.mjs [options] [file...]

Check Markdown or plain-text prose for AI-writing clichés and punctuation issues.
Reads from stdin when --stdin, -, or no files are given.

Options:
  --stdin          Read input from stdin
  --no-style       Skip em-dash, en-dash, and logical-quote checks
  --no-cliches     Skip Simon Willison's 39 AI-cliché patterns
  --json           Print findings as JSON
  --list-patterns  Print all pattern IDs and exit 0
  -h, --help       Show this help text

Exit codes:
  0  No hits found
  1  One or more hits found
  2  Usage or file error`);
}

function parseArgs(argv) {
  const options = {
    stdin: false,
    style: true,
    cliches: true,
    json: false,
    listPatterns: false,
    help: false,
    files: [],
  };

  for (const arg of argv) {
    if (arg === "--stdin" || arg === "-") {
      options.stdin = true;
    } else if (arg === "--no-style") {
      options.style = false;
    } else if (arg === "--no-cliches") {
      options.cliches = false;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--list-patterns") {
      options.listPatterns = true;
    } else if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      options.files.push(arg);
    }
  }

  return options;
}

function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  if (options.listPatterns) {
    for (const p of clichePatterns) {
      console.log(`cliche  ${p.id.padEnd(22)} ${p.name}`);
    }
    for (const p of stylePatterns) {
      console.log(`style   ${p.id.padEnd(22)} ${p.name}`);
    }
    process.exit(0);
  }

  const inputs = [];
  if (options.files.length === 0 || options.stdin) {
    try {
      inputs.push({ label: "<stdin>", content: readFileSync(0, "utf8") });
    } catch (err) {
      console.error(`Failed to read stdin: ${err.message}`);
      process.exit(2);
    }
  }
  for (const file of options.files) {
    try {
      inputs.push({ label: file, content: readFileSync(file, "utf8") });
    } catch (err) {
      console.error(`Failed to read ${file}: ${err.message}`);
      process.exit(2);
    }
  }

  const results = inputs.map((input) => ({
    file: input.label,
    hits: checkText(input.content, { cliches: options.cliches, style: options.style }),
  }));

  const allHits = results.flatMap((r) => r.hits);

  if (options.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const result of results) {
      for (const hit of result.hits) {
        const badge = hit.badge ? ` (${hit.badge})` : "";
        console.log(`${result.file}:${hit.line} [${hit.id}]${badge} ${JSON.stringify(hit.snippet)}`);
      }
    }
    if (allHits.length === 0) {
      console.log(`OK: 0 hits in ${results.length} ${results.length === 1 ? "input" : "inputs"}.`);
    } else {
      const clicheCount = allHits.filter((h) => h.group === "cliche").length;
      const styleCount = allHits.filter((h) => h.group === "style").length;
      console.log(
        `\n${allHits.length} ${allHits.length === 1 ? "hit" : "hits"} in ${results.length} ${
          results.length === 1 ? "input" : "inputs"
        } (${clicheCount} cliche, ${styleCount} style).`
      );
    }
  }

  process.exit(allHits.length === 0 ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
