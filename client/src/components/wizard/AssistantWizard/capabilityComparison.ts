/** Read only the unambiguous flat Capabilities section written by Leadwright. */
function previousCapabilities(markdown: string): string[] | null {
  const lines = markdown.split(/\r?\n/);
  const capabilities: string[] = [];
  let inSection = false;
  let seen = false;
  let fence: string | undefined;
  let comment = false;
  for (const line of lines) {
    if (comment || line.includes("<!--")) {
      if (inSection) return null;
      comment = !line.includes("-->");
      continue;
    }
    const code = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (code) {
      if (inSection) return null;
      if (!fence) fence = code;
      else if (code[0] === fence[0] && code.length >= fence.length) fence = undefined;
      continue;
    }
    if (fence) continue;
    if (/^##\s+Capabilities\s*$/.test(line)) {
      if (seen) return null;
      seen = true;
      inSection = true;
      continue;
    }
    if (/^#{1,2}\s+/.test(line)) { inSection = false; continue; }
    if (!inSection || !line.trim()) continue;
    const text = /^-\s+(.+)$/.exec(line)?.[1].trim();
    if (!text || capabilities.includes(text)) return null;
    capabilities.push(text);
  }
  return capabilities.length ? capabilities : null;
}

/** Exact wording only. A differently worded capability is not a claimed semantic match or removal. */
export function compareCapabilities(before: string, proposed: string[]) {
  const previous = previousCapabilities(before);
  if (!previous || new Set(proposed).size !== proposed.length) return null;
  return {
    unchanged: proposed.filter(text => previous.includes(text)),
    newOrRephrased: proposed.filter(text => !previous.includes(text)),
    previousWording: previous.filter(text => !proposed.includes(text)),
  };
}
