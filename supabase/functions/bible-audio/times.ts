// Reading the audio service's answers: codes for books, and the moment each verse begins and ends.
export const USFM = ["GEN","EXO","LEV","NUM","DEU","JOS","JDG","RUT","1SA","2SA","1KI","2KI","1CH","2CH","EZR","NEH","EST","JOB","PSA","PRO","ECC","SNG","ISA","JER","LAM","EZK","DAN","HOS","JOL","AMO","OBA","JON","MIC","NAM","HAB","ZEP","HAG","ZEC","MAL","MAT","MRK","LUK","JHN","ACT","ROM","1CO","2CO","GAL","EPH","PHP","COL","1TH","2TH","1TI","2TI","TIT","PHM","HEB","JAS","1PE","2PE","1JN","2JN","3JN","JUD","REV"];
/** Chapters in each book. */
export const CHAPTERS = [50,40,27,36,34,24,21,4,31,24,22,25,29,36,10,13,10,42,150,31,12,8,66,52,5,48,12,14,3,9,1,4,7,3,3,3,2,14,4,28,16,24,21,28,16,16,13,6,6,4,4,5,3,6,4,3,1,13,5,5,3,5,1,1,1,22];

/** Seconds, from 12.3, "12.3", "00:12.3", "00:00:12.300" or "00:00:12,300". */
export function seconds(v: unknown): number {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!/^[\d:.]+$/.test(s)) return NaN;
  return s.split(":").reduce((a, x) => a * 60 + Number(x), 0);
}
/** The first verse a mark names: "GEN.1.3", "GEN.1.3-GEN.1.4", "1:3" or "3". 0 is what's read before verse 1. */
export function verseOf(v: unknown): number {
  const s = String(v ?? "").split("-")[0].trim(), m = /(\d+)\D*$/.exec(s);
  if (!m || /intro|title|\.s\d*$/i.test(s)) return 0;
  // "GEN.1" is the chapter being announced, not its first verse.
  return /^[1-3A-Z]{3}[. ]\d+$/.test(s) ? 0 : Number(m[1]);
}
/** [verse, start, end], in the order they're read, however the service writes them. */
export function times(raw: unknown): [number, number, number][] {
  if (!Array.isArray(raw)) return [];
  const rows = raw.map((t: any): [number, number, number] => [verseOf(t?.verseId), seconds(t?.start), seconds(t?.end)])
    .filter(([v, a]) => v >= 0 && Number.isFinite(a)).sort((a, b) => a[1] - b[1]);
  // No chapter is hours long: numbers that say so are milliseconds.
  const scale = Math.max(0, ...rows.map((r) => r[1])) > 7200 ? 1000 : 1;
  return rows.map(([v, a, z], i) => {
    const next = rows[i + 1]?.[1] ?? z;
    return [v, Math.round((a / scale) * 1000) / 1000, Math.round(((Number.isFinite(z) && z > a ? z : next) / scale) * 1000) / 1000];
  });
}
/** When a link stops working, in milliseconds. Given in seconds, milliseconds or a date; an hour when it isn't said. */
export function until(expires: unknown, now = Date.now()): number {
  const n = Number(expires), t = Number.isFinite(n) ? (n > 1e12 ? n : n > 1e9 ? n * 1000 : NaN) : Date.parse(String(expires ?? ""));
  return Number.isFinite(t) && t > now ? t : now + 3_600_000;
}
