/**
 * LLM-written SVG goes on a public stream, so it's treated as hostile: anything that can run code,
 * load external resources, or reference other documents is rejected outright (not "cleaned").
 * The stage also loads props via <image>, where browsers already disable scripts and external loads;
 * this is a second, independent layer.
 */
const BANNED = /<\s*(script|foreignObject|iframe|image|use|style|a|animate\w*|set|link|meta)\b|<!|<\?|\bon\w+\s*=|javascript:|data:|@import|url\s*\(|(?:xlink:)?href\s*=/i;
const MAX_CHARS = 12_000;

export function sanitizeSvg(raw: string): string | null {
  let s = raw.trim().replace(/^```(?:svg|xml)?\s*/i, '').replace(/```\s*$/, '');
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < start || BANNED.test(s)) return null;
  s = s.slice(start, end + '</svg>'.length);
  if (s.length > MAX_CHARS || BANNED.test(s)) return null;
  // every opened tag must be closed or self-closing — a cheap well-formedness check
  const opens = (s.match(/<[a-zA-Z][\w:-]*(?:\s[^>]*)?(?<!\/)>/g) ?? []).length;
  const closes = (s.match(/<\/[a-zA-Z]+>/g) ?? []).length;
  if (Math.abs(opens - closes) > 1) return null;
  // normalize the root so every prop has the same coordinate system and no fixed pixel size
  return s.replace(/<svg\b[^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">');
}

const escapeXml = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

/** Fallback when a generated prop is rejected: a TV caption card describing it. */
export function textCardSvg(description: string): string {
  const words = description.toUpperCase().split(/\s+/);
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last && (last + ' ' + w).length <= 16) lines[lines.length - 1] = last + ' ' + w;
    else lines.push(w);
  }
  const shown = lines.slice(0, 6);
  const y0 = 200 - (shown.length - 1) * 22;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#1d3557"/><rect x="16" y="16" width="368" height="368" fill="none" stroke="#f1faee" stroke-width="6" stroke-dasharray="14 10"/>
  ${shown.map((l, i) => `<text x="200" y="${y0 + i * 44}" text-anchor="middle" font-family="Impact, Arial Black, sans-serif" font-size="34" fill="#f1faee">${escapeXml(l)}</text>`).join('\n  ')}
</svg>`;
}
