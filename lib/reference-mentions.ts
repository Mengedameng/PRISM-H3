export type ReferenceMentionKind = "Picture" | "Video" | "Audio";
export type ReferenceMentionRange = { start: number; end: number; query: string };

const REFERENCE_LABELS: Record<ReferenceMentionKind, string> = {
  Picture: "图片",
  Video: "视频",
  Audio: "音频",
};

export function compileReferenceMentions(prompt: string) {
  let compiled = prompt;
  for (const [kind, label] of Object.entries(REFERENCE_LABELS) as Array<[ReferenceMentionKind, string]>) {
    compiled = compiled.replace(
      new RegExp(`@${label}\\s*(\\d+)`, "g"),
      (_match, index: string) => `<${kind} ${Number(index)}>`,
    );
  }
  return compiled;
}

export function compilePictureMentions(prompt: string) {
  return compileReferenceMentions(prompt);
}

export function compileSelectedPictureMentions(prompt: string, availableCount: number) {
  const compiled = compilePictureMentions(prompt);
  const globalIndexes: number[] = [];
  for (const match of compiled.matchAll(/<Picture\s+(\d+)>/gi)) {
    const index = Number(match[1]);
    if (!Number.isInteger(index) || index < 1 || index > availableCount) {
      throw new Error(`提示词使用了 @图片${index}，但当前只有${availableCount}张参考图`);
    }
    if (!globalIndexes.includes(index)) globalIndexes.push(index);
  }
  const localIndexByGlobal = new Map(globalIndexes.map((globalIndex, localIndex) => [globalIndex, localIndex + 1]));
  return {
    prompt: compiled.replace(/<Picture\s+(\d+)>/gi, (_match, value: string) => `<Picture ${localIndexByGlobal.get(Number(value))}>`),
    indexes: globalIndexes,
  };
}

export function findReferenceMention(value: string, cursor: number): ReferenceMentionRange | null {
  const safeCursor = Math.max(0, Math.min(value.length, cursor));
  const beforeCursor = value.slice(0, safeCursor);
  const atIndex = beforeCursor.lastIndexOf("@");
  if (atIndex < 0) return null;
  const query = beforeCursor.slice(atIndex + 1);
  if (/[\s<>@]/.test(query)) return null;

  // A completed reference mention is no longer an active search. This matters
  // when the user selects @图片1 at the end of the prompt and immediately
  // continues typing Chinese without inserting a space: "@图片1继续描述" must
  // not reopen the picker and cover the editor.
  const completedMention = query.match(/^(图片|视频|音频)\s*\d+/);
  if (completedMention) return null;

  // Direct @ after Chinese or English prose is valid. Once ASCII text starts
  // after an ASCII identifier, treat it as an email-like token and close the
  // menu; @图片 / @视频 / @音频 remain available without a leading space.
  const previous = atIndex > 0 ? beforeCursor[atIndex - 1] : "";
  const emailLike = query.length > 0 &&
    /[A-Za-z0-9._%+-]/.test(previous) &&
    /^[A-Za-z0-9._%+-]+$/.test(query);
  if (emailLike) return null;
  return { start: atIndex, end: safeCursor, query };
}

export function remapReferenceMentions(
  prompt: string,
  kind: ReferenceMentionKind,
  nextIndexByOldIndex: Array<number | null>,
) {
  const label = REFERENCE_LABELS[kind];
  const replace = (match: string, indexText: string, style: "mention" | "tag") => {
    const oldIndex = Number(indexText);
    if (!Number.isInteger(oldIndex) || oldIndex < 1 || oldIndex > nextIndexByOldIndex.length) return match;
    const nextIndex = nextIndexByOldIndex[oldIndex - 1];
    if (nextIndex === null) return "";
    return style === "mention" ? `@${label}${nextIndex}` : `<${kind} ${nextIndex}>`;
  };

  return prompt
    .replace(new RegExp(`@${label}\\s*(\\d+)`, "g"), (match, index) => replace(match, index, "mention"))
    .replace(new RegExp(`<${kind}\\s+(\\d+)>`, "gi"), (match, index) => replace(match, index, "tag"))
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +\n/g, "\n");
}

export function remapPictureReferences(prompt: string, nextIndexByOldIndex: Array<number | null>) {
  return remapReferenceMentions(prompt, "Picture", nextIndexByOldIndex);
}
