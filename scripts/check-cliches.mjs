#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { patterns as clichePatterns, collectMatches } from "./vendor-patterns.mjs";
import { customPatterns } from "./custom-patterns.mjs";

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

// Upstream notes colon-triple is noisy in technical documentation; keep it opt-in via --enable colon-triple.
export const DEFAULT_OFF_PATTERNS = new Set(["colon-triple"]);

const QUOTE_ABBREVIATIONS = new Set([
  "etc",
  "vs",
  "eg",
  "ie",
  "dr",
  "mr",
  "mrs",
  "ms",
  "jr",
  "sr",
  "inc",
  "ltd",
  "st",
  "no",
  "fig",
  "vol",
]);

function findRegex(re) {
  return (text) => {
    const hits = [];
    for (const match of text.matchAll(re)) {
      hits.push({ start: match.index, end: match.index + match[0].length });
    }
    return hits;
  };
}

function findLogicalQuotes(text) {
  const hits = [];
  const re = /([\p{L}\p{N}]+)([.,])(["\u201d])/gu;
  for (const match of text.matchAll(re)) {
    const word = match[1];
    const punct = match[2];
    const start = match.index;
    if (punct === ".") {
      if (QUOTE_ABBREVIATIONS.has(word.toLowerCase())) {
        continue;
      }
      // Skip dotted initialisms like "e.g.", "i.e.", "U.S."
      if (word.length === 1 && start >= 2 && text[start - 1] === "." && /\p{L}/u.test(text[start - 2])) {
        continue;
      }
    }
    hits.push({ start, end: start + match[0].length });
  }
  return hits;
}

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
    description:
      "Avoid en-dashes used as punctuation (spaces on both sides). Tight uses such as ranges (10–20, Oct–Dec) and compounds (Human–AI) are allowed.",
    find: findRegex(/(?<=\s)\u2013(?=\s)/g),
  },
  {
    id: "logical-quote",
    group: "style",
    name: "Punctuation inside closing quote",
    description: "Place commas and full stops outside closing quotes unless part of the quoted sentence.",
    find: findLogicalQuotes,
  },
];

const customClichePatterns = customPatterns.filter((p) => p.group !== "style");
const customStylePatterns = customPatterns.filter((p) => p.group === "style");
const allStylePatterns = [...stylePatterns, ...customStylePatterns];

const clichePatternById = new Map(clichePatterns.map((p) => [p.id, p]));
const stylePatternById = new Map(stylePatterns.map((p) => [p.id, p]));
const customClichePatternById = new Map();

for (const p of customPatterns) {
  if (clichePatternById.has(p.id) || stylePatternById.has(p.id) || customClichePatternById.has(p.id)) {
    throw new Error(`Duplicate custom pattern ID: ${p.id}`);
  }
  if (p.group === "style") {
    stylePatternById.set(p.id, p);
  } else {
    customClichePatternById.set(p.id, p);
  }
}

function stripInlineCode(text) {
  // Replace single- or multi-backtick code spans within a paragraph (never across blank lines),
  // preserving newlines so line numbers stay aligned.
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "`") {
      let tickLen = 0;
      while (i + tickLen < text.length && text[i + tickLen] === "`") {
        tickLen += 1;
      }
      const paraEnd = text.indexOf("\n\n", i + tickLen);
      const limit = paraEnd === -1 ? text.length : paraEnd;
      let searchFrom = i + tickLen;
      let end = -1;
      while (searchFrom < limit) {
        const idx = text.indexOf("`", searchFrom);
        if (idx === -1 || idx >= limit) {
          break;
        }
        let closeLen = 0;
        while (idx + closeLen < limit && text[idx + closeLen] === "`") {
          closeLen += 1;
        }
        if (closeLen === tickLen) {
          end = idx + closeLen;
          break;
        }
        searchFrom = idx + closeLen;
      }
      if (end !== -1) {
        out += text.slice(i, end).replace(/[^\n]/g, " ");
        i = end;
        continue;
      }
      out += text.slice(i, i + tickLen);
      i += tickLen;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, (match) => match.replace(/[^\n]/g, " "));
}

function isYamlFrontmatter(lines, end) {
  const body = lines.slice(1, end);
  if (body.length === 0) {
    return true;
  }
  let hasKey = false;
  for (const line of body) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }
    if (/^\s+/.test(line) || /^-\s/.test(trimmed)) {
      continue;
    }
    if (/^[A-Za-z0-9_.-]+\s*:/.test(trimmed)) {
      hasKey = true;
      continue;
    }
    return false;
  }
  return hasKey;
}

function matchFenceOpen(line) {
  const match = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
  if (!match) {
    return null;
  }
  const char = match[1][0];
  // CommonMark: backtick fence info strings cannot contain backticks (prevents matching inline ```code```).
  if (char === "`" && match[2].includes("`")) {
    return null;
  }
  return { char, len: match[1].length };
}

function isFenceClose(line, fence) {
  const re = new RegExp(`^\\s*${fence.char}{${fence.len},}\\s*$`);
  return re.test(line);
}

export function maskNonProse(markdown) {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const withoutComments = stripHtmlComments(normalized);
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
    if (end !== -1 && isYamlFrontmatter(lines, end)) {
      for (let j = 0; j <= end; j += 1) {
        out.push("");
      }
      i = end + 1;
    }
  }

  let activeFence = null; // { char, len }
  let calloutFence = null; // { char, len }
  let inProseCallout = false;
  let inQuoteBlock = false;

  for (; i < lines.length; i += 1) {
    const line = lines[i];

    if (activeFence) {
      out.push("");
      if (isFenceClose(line, activeFence)) {
        activeFence = null;
      }
      continue;
    }

    const fenceOpen = matchFenceOpen(line);
    if (fenceOpen) {
      activeFence = fenceOpen;
      calloutFence = null;
      inProseCallout = false;
      inQuoteBlock = false;
      out.push("");
      continue;
    }

    const blockquoteMatch = line.match(/^\s*>(.*)$/);
    if (blockquoteMatch) {
      const inner = blockquoteMatch[1];
      if (inProseCallout && !inQuoteBlock && calloutFence) {
        out.push("");
        if (isFenceClose(inner.replace(/^ /, ""), calloutFence)) {
          calloutFence = null;
        }
        continue;
      }
      const calloutHeader = inner.match(/^\s*\[!([A-Za-z-]+)\][+-]?\s*(.*)$/);
      if (calloutHeader) {
        const type = calloutHeader[1].toLowerCase();
        calloutFence = null;
        if (PROSE_CALLOUTS.has(type)) {
          inProseCallout = true;
          inQuoteBlock = false;
          out.push(calloutHeader[2]);
        } else {
          inProseCallout = false;
          inQuoteBlock = true;
          out.push("");
        }
        continue;
      }
      if (inProseCallout && !inQuoteBlock) {
        const unwrapped = inner.replace(/^ /, "");
        const innerFence = matchFenceOpen(unwrapped);
        if (innerFence) {
          calloutFence = innerFence;
          out.push("");
        } else {
          out.push(unwrapped);
        }
      } else {
        inQuoteBlock = true;
        calloutFence = null;
        out.push("");
      }
      continue;
    }

    inProseCallout = false;
    inQuoteBlock = false;
    calloutFence = null;
    out.push(line);
  }

  return stripInlineCode(out.join("\n"));
}

export function stripInlineMarkdown(prose) {
  return prose
    .split("\n")
    .map((line) => {
      if (line.trim() === "") {
        // Keep 4 spaces on blank lines so cross-sentence patterns (echo-triad,
        // sentence-anaphora) do not bridge headings or separate paragraphs.
        return "    ";
      }
      return line
        .replace(/^\s*#{1,6}\s+/, "")
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
        .replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
        .replace(/!\[([^\]]*)\]\((?:[^()\n]+|\([^()\n]*\))*\)/g, "$1")
        .replace(/\[([^\]]+)\]\((?:[^()\n]+|\([^()\n]*\))*\)/g, "$1")
        .replace(/https?:\/\/[^\s)>]+/g, " ")
        .replace(/~~([^~\n]+)~~/g, "$1")
        .replace(/\*\*([^*\n]+)\*\*/g, "$1")
        .replace(/(?<!\w)__([^_\n]+)__(?!\w)/g, "$1")
        .replace(/(?<!\*)\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\*)/g, "$1")
        .replace(/(?<!\w)_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)/g, "$1")
        .replace(/\*\*/g, "");
    })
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

function extractLineContext(text, start, end, radius = 28) {
  let lineStart = text.lastIndexOf("\n", start - 1);
  lineStart = lineStart === -1 ? 0 : lineStart + 1;
  let lineEnd = text.indexOf("\n", end);
  if (lineEnd === -1) {
    lineEnd = text.length;
  }

  let ctxStart = Math.max(lineStart, start - radius);
  if (ctxStart > lineStart) {
    while (ctxStart > lineStart && !/\s/.test(text[ctxStart - 1])) {
      ctxStart -= 1;
    }
  }
  let ctxEnd = Math.min(lineEnd, end + radius);
  if (ctxEnd < lineEnd) {
    while (ctxEnd < lineEnd && !/\s/.test(text[ctxEnd])) {
      ctxEnd += 1;
    }
  }

  const prefix = ctxStart > lineStart ? "..." : "";
  const suffix = ctxEnd < lineEnd ? "..." : "";
  return `${prefix}${normalizeSnippet(text.slice(ctxStart, ctxEnd))}${suffix}`;
}

function resolveEnabledPatterns({ cliches = true, style = true, enable = [], disable = [] } = {}) {
  const enabledCliches = new Set(
    cliches ? clichePatterns.map((p) => p.id).filter((id) => !DEFAULT_OFF_PATTERNS.has(id)) : []
  );
  const enabledCustomCliches = new Set(
    cliches ? customClichePatterns.map((p) => p.id).filter((id) => !DEFAULT_OFF_PATTERNS.has(id)) : []
  );
  const enabledStyle = new Set(
    style ? allStylePatterns.map((p) => p.id).filter((id) => !DEFAULT_OFF_PATTERNS.has(id)) : []
  );

  for (const id of enable) {
    if (clichePatternById.has(id)) {
      enabledCliches.add(id);
    } else if (customClichePatternById.has(id)) {
      enabledCustomCliches.add(id);
    } else if (stylePatternById.has(id)) {
      enabledStyle.add(id);
    } else {
      throw new Error(`Unknown pattern ID: ${id}. Run --list-patterns to see valid IDs.`);
    }
  }

  for (const id of disable) {
    if (clichePatternById.has(id)) {
      enabledCliches.delete(id);
    } else if (customClichePatternById.has(id)) {
      enabledCustomCliches.delete(id);
    } else if (stylePatternById.has(id)) {
      enabledStyle.delete(id);
    } else {
      throw new Error(`Unknown pattern ID: ${id}. Run --list-patterns to see valid IDs.`);
    }
  }

  return { enabledCliches, enabledCustomCliches, enabledStyle };
}

function isTableRowLine(line) {
  return /^\s*\|.*\|\s*$/.test(line);
}

function isCrossRowTableMatch(rawLines, plainProse, match) {
  if (match.patternId !== "echo-triad" && match.patternId !== "sentence-anaphora") {
    return false;
  }
  const startLine = lineNumberAt(plainProse, match.start);
  const endLine = lineNumberAt(plainProse, Math.max(match.start, match.end - 1));
  if (endLine <= startLine) {
    return false;
  }
  for (let line = startLine; line <= endLine; line += 1) {
    if (!isTableRowLine(rawLines[line - 1] ?? "")) {
      return false;
    }
  }
  return true;
}

export function checkText(text, options = {}) {
  const { enabledCliches, enabledCustomCliches, enabledStyle } = resolveEnabledPatterns(options);
  const rawProse = maskNonProse(text);
  const rawLines = rawProse.split("\n");
  const plainProse = stripInlineMarkdown(rawProse);
  const records = [];

  const pushHit = (pattern, group, sourceText, match) => {
    const line = lineNumberAt(sourceText, match.start);
    const snippet = normalizeSnippet(sourceText.slice(match.start, match.end));
    const context = group === "style" ? extractLineContext(sourceText, match.start, match.end) : undefined;
    records.push({
      offset: match.start,
      hit: {
        id: pattern.id,
        name: pattern.name,
        group,
        line,
        snippet,
        ...(context && context !== snippet ? { context } : {}),
        ...(match.badge ? { badge: match.badge } : {}),
      },
    });
  };

  if (enabledCliches.size > 0) {
    const { matches } = collectMatches(plainProse, enabledCliches);
    const plainLeftovers = new Set();
    for (const match of matches) {
      if (isCrossRowTableMatch(rawLines, plainProse, match)) {
        continue;
      }
      const pattern = clichePatternById.get(match.patternId);
      pushHit(pattern, "cliche", plainProse, match);
      if (match.patternId === "ai-leftovers") {
        const line = lineNumberAt(plainProse, match.start);
        const snippet = normalizeSnippet(plainProse.slice(match.start, match.end)).toLowerCase();
        plainLeftovers.add(`${line}:${snippet}`);
      }
    }

    // Check rawProse only for ai-leftovers so utm_source= in Markdown link URLs is caught
    // without false-positiving other prose patterns on URL slugs or wikilink targets.
    if (enabledCliches.has("ai-leftovers")) {
      const leftoversPattern = clichePatternById.get("ai-leftovers");
      for (const match of leftoversPattern.find(rawProse)) {
        const line = lineNumberAt(rawProse, match.start);
        const snippet = normalizeSnippet(rawProse.slice(match.start, match.end)).toLowerCase();
        if (plainLeftovers.has(`${line}:${snippet}`)) {
          continue;
        }
        plainLeftovers.add(`${line}:${snippet}`);
        pushHit(leftoversPattern, "cliche", rawProse, match);
      }
    }
  }

  for (const pattern of customClichePatterns) {
    if (!enabledCustomCliches.has(pattern.id)) {
      continue;
    }
    for (const match of pattern.find(plainProse)) {
      pushHit(pattern, "cliche", plainProse, match);
    }
  }

  for (const pattern of allStylePatterns) {
    if (!enabledStyle.has(pattern.id)) {
      continue;
    }
    for (const match of pattern.find(plainProse)) {
      pushHit(pattern, "style", plainProse, match);
    }
  }

  records.sort((a, b) => a.hit.line - b.hit.line || a.offset - b.offset || a.hit.id.localeCompare(b.hit.id));
  return records.map((r) => r.hit);
}

function printHelp() {
  console.log(`Usage: check-cliches.mjs [options] [file...]

Check Markdown or plain-text prose for AI-writing clichés and punctuation issues.
Reads from stdin when --stdin, -, or no files are given.

Options:
  --stdin, -             Read input from stdin
  --no-style             Skip em-dash, en-dash, and logical-quote checks
  --no-cliches           Skip AI-cliché patterns (vendored and custom)
  --enable <id[,id...]>  Enable pattern ID(s) (e.g. --enable colon-triple)
  --disable <id[,id...]> Disable pattern ID(s) (e.g. --disable logical-quote)
  --json                 Print findings as JSON
  --list-patterns        Print all pattern IDs with default state and exit 0
  -h, --help             Show this help text

Exit codes:
  0  No hits found
  1  One or more hits found
  2  Usage or file error`);
}

function parsePatternList(flag, value) {
  if (!value || value.startsWith("-")) {
    throw new Error(`Missing pattern ID(s) for ${flag}`);
  }
  const ids = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) {
    throw new Error(`Missing pattern ID(s) for ${flag}`);
  }
  return ids;
}

function parseArgs(argv) {
  const options = {
    stdin: false,
    style: true,
    cliches: true,
    enable: [],
    disable: [],
    json: false,
    listPatterns: false,
    help: false,
    files: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--stdin" || arg === "-") {
      options.stdin = true;
    } else if (arg === "--no-style") {
      options.style = false;
    } else if (arg === "--no-cliches") {
      options.cliches = false;
    } else if (arg === "--enable" || arg.startsWith("--enable=")) {
      const value = arg === "--enable" ? argv[++i] : arg.slice("--enable=".length);
      options.enable.push(...parsePatternList("--enable", value));
    } else if (arg === "--disable" || arg.startsWith("--disable=")) {
      const value = arg === "--disable" ? argv[++i] : arg.slice("--disable=".length);
      options.disable.push(...parsePatternList("--disable", value));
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
    if (!options.help && !options.listPatterns) {
      resolveEnabledPatterns(options);
    }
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
      const state = DEFAULT_OFF_PATTERNS.has(p.id) ? "off" : "on ";
      console.log(`cliche  ${state}  ${p.id.padEnd(22)} ${p.name}`);
    }
    for (const p of customClichePatterns) {
      const state = DEFAULT_OFF_PATTERNS.has(p.id) ? "off" : "on ";
      console.log(`cliche  ${state}  ${p.id.padEnd(22)} ${p.name}`);
    }
    for (const p of allStylePatterns) {
      const state = DEFAULT_OFF_PATTERNS.has(p.id) ? "off" : "on ";
      console.log(`style   ${state}  ${p.id.padEnd(22)} ${p.name}`);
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
    hits: checkText(input.content, {
      cliches: options.cliches,
      style: options.style,
      enable: options.enable,
      disable: options.disable,
    }),
  }));

  const allHits = results.flatMap((r) => r.hits);

  if (options.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const result of results) {
      for (const hit of result.hits) {
        const badge = hit.badge ? ` (${hit.badge})` : "";
        const ctx = hit.context ? ` (in ${JSON.stringify(hit.context)})` : "";
        console.log(`${result.file}:${hit.line} [${hit.id}]${badge} ${JSON.stringify(hit.snippet)}${ctx}`);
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

function isMainModule() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isMainModule()) {
  main();
}
