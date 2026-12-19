// Repo-local custom patterns kept separate from scripts/vendor-patterns.mjs
// so upstream refreshes from simonw/tools stay a clean overwrite.
//
// Each pattern: { id, group: "cliche" | "style", name, description, find(text) -> [{ start, end }] }

function findRegex(re) {
  return (text) => {
    const hits = [];
    for (const match of text.matchAll(re)) {
      hits.push({ start: match.index, end: match.index + match[0].length });
    }
    return hits;
  };
}

export const customPatterns = [
  {
    id: "predate",
    group: "cliche",
    name: "“Predates” deflection",
    description:
      "Avoid using “predate(s/d)” to hand-wave existing issues. State directly what existed before or what caused it.",
    find: findRegex(/\bpredat(?:e|es|ed|ing)\b/gi),
  },
];
