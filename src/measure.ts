// Distance and travel-time math for the map’s measure tool.
export interface WPIn { lon: number; lat: number; name?: string }

const R_MI = 3958.8;
export function miles(a: WPIn, b: WPIn): number {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R_MI * Math.asin(Math.min(1, Math.sqrt(s)));
}
/** Great-circle points between a and b (17 points; index 8 is the midpoint). */
export function arc(a: WPIn, b: WPIn): number[][] {
  const r = Math.PI / 180, toV = (p: WPIn) => [Math.cos(p.lat * r) * Math.cos(p.lon * r), Math.cos(p.lat * r) * Math.sin(p.lon * r), Math.sin(p.lat * r)];
  const A = toV(a), B = toV(b);
  const w = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
  const out: number[][] = [];
  for (let k = 0; k <= 16; k++) {
    const t = k / 16;
    if (w < 1e-9) { out.push([a.lon, a.lat]); continue; }
    const s1 = Math.sin((1 - t) * w) / Math.sin(w), s2 = Math.sin(t * w) / Math.sin(w);
    const x = s1 * A[0] + s2 * B[0], y = s1 * A[1] + s2 * B[1], z = s1 * A[2] + s2 * B[2];
    out.push([Math.atan2(y, x) / r, Math.atan2(z, Math.hypot(x, y)) / r]);
  }
  return out;
}
export const fmtMiles = (mi: number) => `${mi < 10 ? mi.toFixed(1) : Math.round(mi).toLocaleString()} mi`;
export const fmtKm = (mi: number) => { const km = mi * 1.609344; return `${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString()} km`; };
const half = (x: number) => { const r = Math.round(x * 2) / 2; const w = Math.floor(r); return (w ? String(w) : "") + (r % 1 ? "½" : "") || "0"; };
/** Travel time as text: minutes/hours under a day of travel, days (to the half day) beyond. */
export function travelText(mi: number, m: { mpd: number; hpd: number; f: number }): string {
  const days = (mi * m.f) / m.mpd;
  if (days < 1) {
    const hrs = days * m.hpd;
    if (hrs < 1) return `${Math.max(5, Math.round((hrs * 60) / 5) * 5)} min`;
    return `${half(hrs)} hr${hrs >= 1.75 ? "s" : ""}`;
  }
  if (days >= 60) return `${half(days / 30.4)} months`;
  const d = half(days);
  return `${d} day${d === "1" ? "" : "s"}`;
}
