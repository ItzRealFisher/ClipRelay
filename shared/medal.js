// Only accept Medal clip paths, never arbitrary redirect destinations.
export function parseMedal(input) {
  if (typeof input !== 'string' || input.length > 2048) return null;
  let url;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || !['medal.tv', 'www.medal.tv'].includes(url.hostname) ||
      url.username || url.password || url.port) return null;
  const match = url.pathname.match(/^\/(?:games\/[A-Za-z0-9_-]+\/)?clips\/([A-Za-z0-9_-]{4,128})\/?$/);
  if (!match) return null;
  url.hostname = 'medal.tv';
  url.hash = '';
  // Preserve access-related parameters and their order; remove only known marketing tags.
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key)) url.searchParams.delete(key);
  }
  return { key: match[1] + url.search, destination: url.href };
}
export function isAlias(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{3,32}$/.test(value) &&
    !['api', 'health', 'favicon', 'robots'].includes(value.toLowerCase());
}
export function findMedalLinks(text) {
  const candidates = text.match(/https:\/\/[^\s<>"`]+/gi) ?? [];
  return [...new Set(candidates.map(s => s.replace(/[.,!?;:)\]]+$/, '')).filter(s => parseMedal(s)))];
}
