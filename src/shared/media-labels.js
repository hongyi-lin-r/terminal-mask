export function collapseWhitespace(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

export function compactUriLabel(text) {
  const clean = collapseWhitespace(text);
  if (!clean) return '';
  if (/^https?:\/\/\S+$/i.test(clean)) {
    try {
      const u = new URL(clean);
      const host = u.hostname.replace(/^www\./i, '');
      const seg = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '';
      const combined = seg ? `${host}${seg}` : host;
      return combined.length > 34 ? combined.slice(0, 31) + '...' : combined;
    } catch (_) {
      return clean.length > 34 ? clean.slice(0, 31) + '...' : clean;
    }
  }
  return clean;
}

export function cleanMediaName(raw) {
  let desc = collapseWhitespace(raw);
  if (!desc) return '';
  desc = desc.replace(/^\d+px-/i, '');
  desc = desc.replace(/\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov)$/i, '');
  desc = desc.replace(/[_]+/g, ' ').trim();
  if (desc.length > 28) desc = desc.slice(0, 25) + '...';
  return desc;
}

export function extractDisplayName(alt, src) {
  const cleanedAlt = collapseWhitespace(alt);
  if (cleanedAlt) return cleanedAlt.length > 48 ? cleanedAlt.slice(0, 45) + '...' : cleanedAlt;
  if (src) {
    try {
      const clean = src.split('?')[0].split('#')[0];
      const seg = clean.substring(clean.lastIndexOf('/') + 1);
      if (seg && !seg.startsWith('data:')) {
        const decoded = decodeURIComponent(seg);
        return decoded.length > 48 ? decoded.slice(0, 45) + '...' : decoded;
      }
    } catch (_) {
      // Ignore malformed URI
    }
  }
  return 'image';
}

export function formatMediaLabel(tagName, alt, src) {
  const kind = tagName === 'VIDEO' ? 'VID' : tagName === 'IFRAME' ? 'EMBED' : tagName === 'SVG' ? 'SVG' : 'IMG';
  let desc = cleanMediaName(alt);
  if (!desc && src) {
    try {
      const clean = src.split('?')[0].split('#')[0];
      const seg = clean.substring(clean.lastIndexOf('/') + 1);
      if (seg && seg.length <= 64 && !seg.startsWith('data:')) {
        desc = cleanMediaName(decodeURIComponent(seg));
      }
    } catch (_) {
      // Ignore malformed URI
    }
  }
  if (!desc) desc = kind === 'VID' ? 'video' : kind.toLowerCase();
  return `[${kind}: ${desc}]`;
}
