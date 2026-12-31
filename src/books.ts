import structure from "./data/structure.json";

export const BOOK_NAMES = [
  "Genesis","Exodus","Leviticus","Numbers","Deuteronomy","Joshua","Judges","Ruth","1 Samuel","2 Samuel",
  "1 Kings","2 Kings","1 Chronicles","2 Chronicles","Ezra","Nehemiah","Esther","Job","Psalms","Proverbs",
  "Ecclesiastes","Song of Songs","Isaiah","Jeremiah","Lamentations","Ezekiel","Daniel","Hosea","Joel","Amos",
  "Obadiah","Jonah","Micah","Nahum","Habakkuk","Zephaniah","Haggai","Zechariah","Malachi",
  "Matthew","Mark","Luke","John","Acts","Romans","1 Corinthians","2 Corinthians","Galatians","Ephesians",
  "Philippians","Colossians","1 Thessalonians","2 Thessalonians","1 Timothy","2 Timothy","Titus","Philemon",
  "Hebrews","James","1 Peter","2 Peter","1 John","2 John","3 John","Jude","Revelation",
];

const ALIASES: Record<string, number> = {};
BOOK_NAMES.forEach((n, i) => {
  const key = n.toLowerCase().replace(/\s+/g, "");
  ALIASES[key] = i + 1;
});
const extra: Record<string, string> = {
  gen:"genesis",ge:"genesis",gn:"genesis",ex:"exodus",exo:"exodus",exod:"exodus",lev:"leviticus",lv:"leviticus",
  num:"numbers",nu:"numbers",deut:"deuteronomy",dt:"deuteronomy",deu:"deuteronomy",josh:"joshua",jos:"joshua",
  judg:"judges",jdg:"judges",ru:"ruth",rut:"ruth","1sam":"1samuel","2sam":"2samuel","1sa":"1samuel","2sa":"2samuel",
  "1kgs":"1kings","2kgs":"2kings","1ki":"1kings","2ki":"2kings","1chr":"1chronicles","2chr":"2chronicles",
  "1ch":"1chronicles","2ch":"2chronicles",ezr:"ezra",neh:"nehemiah",est:"esther",esth:"esther",jb:"job",
  ps:"psalms",psa:"psalms",psalm:"psalms",pss:"psalms",prov:"proverbs",pr:"proverbs",pro:"proverbs",
  eccl:"ecclesiastes",ecc:"ecclesiastes",qoh:"ecclesiastes",song:"songofsongs",sos:"songofsongs",
  songofsolomon:"songofsongs",sng:"songofsongs",isa:"isaiah",is:"isaiah",jer:"jeremiah",lam:"lamentations",
  ezek:"ezekiel",eze:"ezekiel",ezk:"ezekiel",dan:"daniel",dn:"daniel",hos:"hosea",joe:"joel",jl:"joel",
  amo:"amos",am:"amos",obad:"obadiah",ob:"obadiah",jon:"jonah",jnh:"jonah",mic:"micah",nah:"nahum",
  hab:"habakkuk",zeph:"zephaniah",zep:"zephaniah",hag:"haggai",zech:"zechariah",zec:"zechariah",mal:"malachi",
  mt:"matthew",matt:"matthew",mat:"matthew",mk:"mark",mrk:"mark",mar:"mark",lk:"luke",luk:"luke",
  jn:"john",jhn:"john",joh:"john",act:"acts",ac:"acts",rom:"romans",ro:"romans",
  "1cor":"1corinthians","2cor":"2corinthians","1co":"1corinthians","2co":"2corinthians",gal:"galatians",
  eph:"ephesians",phil:"philippians",php:"philippians",col:"colossians","1thess":"1thessalonians",
  "2thess":"2thessalonians","1th":"1thessalonians","2th":"2thessalonians","1tim":"1timothy","2tim":"2timothy",
  "1ti":"1timothy","2ti":"2timothy",tit:"titus",phlm:"philemon",phm:"philemon",philem:"philemon",heb:"hebrews",
  jas:"james",jam:"james","1pet":"1peter","2pet":"2peter","1pe":"1peter","2pe":"2peter","1jn":"1john",
  "2jn":"2john","3jn":"3john","1jo":"1john","2jo":"2john","3jo":"3john",jud:"jude",jude:"jude",rev:"revelation",re:"revelation",
};
for (const [k, v] of Object.entries(extra)) ALIASES[k] = ALIASES[v];

export const CHAPTERS: number[][] = (structure as { chapters: number[][] }).chapters;
export const OMITTED = new Set<number>((structure as { omitted: number[] }).omitted);

export const vid = (b: number, c: number, v: number) => b * 1_000_000 + c * 1000 + v;
export const splitId = (id: number) => ({ b: Math.floor(id / 1_000_000), c: Math.floor(id / 1000) % 1000, v: id % 1000 });
export const isOT = (b: number) => b <= 39;

export function lastVerse(b: number, c: number) { return CHAPTERS[b - 1]?.[c - 1] ?? 0; }

/** The chapter before or after, running on from one book into the next. */
export function stepChapter({ b, c }: { b: number; c: number }, d: 1 | -1): { b: number; c: number } | null {
  if (CHAPTERS[b - 1]?.[c - 1 + d]) return { b, c: c + d };
  const o = CHAPTERS[b - 1 + d];
  return o ? { b: b + d, c: d > 0 ? 1 : o.length } : null;
}

const JOHN15 = 64001015, REV12_18 = 66012018;
/** Verses other editions have that the NIV 1984 leaves out or counts differently. */
const MORE: Record<string, Set<number>> = { niv11: new Set([JOHN15]), nasb95: new Set([...OMITTED, JOHN15]), nlt: new Set([JOHN15, REV12_18]), csb: new Set([JOHN15, REV12_18]), kjv: OMITTED, esv: new Set([JOHN15]) };
/** The NLT runs these census verses together with the one before each (Numbers 1:20–21, 2:3–4 and so on). */
const JOINED = [21, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 43].map((v) => 4001000 + v).concat([4, 6, 8, 11, 13, 15, 19, 21, 23, 26, 28, 30].map((v) => 4002000 + v));
/** Verses the NIV 1984 has that others don't. The CSB ends 2 Corinthians at 13:13, with the same words. */
const LESS: Record<string, Set<number>> = { nlt: new Set(JOINED), csb: new Set([47013014]) };
export const versesIn = (version = "niv84") => 31086 + (MORE[version]?.size ?? 0) - (LESS[version]?.size ?? 0);
/** Where a range really ends in this version: 3 John has a fifteenth verse in some, and Revelation 12 an eighteenth. */
export const endIn = (e: number, version = "niv84") => { const { b, c, v } = splitId(e); return v === lastVerse(b, c) && MORE[version]?.has(e + 1) ? e + 1 : e; };
/** A verse's number as this version prints it: "20–21" where two are one. */
export const numberIn = (id: number, version = "niv84") => { const v = splitId(id).v; return version === "nlt" && LESS.nlt.has(id + 1) ? `${v}–${v + 1}` : String(v); };

/** All verse ids in an inclusive range, from the bundled structure (numbers only). */
export function verseIdsInRange(s: number, e: number, version = "niv84"): number[] {
  const out: number[] = [], more = MORE[version], less = LESS[version];
  const a = splitId(s), z = splitId(e);
  for (let b = a.b; b <= z.b; b++) {
    const chs = CHAPTERS[b - 1];
    const c0 = b === a.b ? a.c : 1, c1 = b === z.b ? z.c : chs.length;
    for (let c = c0; c <= c1; c++) {
      const v0 = b === a.b && c === a.c ? a.v : 1, v1 = b === z.b && c === z.c ? z.v : chs[c - 1];
      for (let v = v0; v <= v1; v++) { const id = vid(b, c, v); if ((!OMITTED.has(id) || more?.has(id)) && !less?.has(id)) out.push(id); }
      if (v1 === chs[c - 1] && more?.has(vid(b, c, v1 + 1))) out.push(vid(b, c, v1 + 1));
    }
  }
  if (endIn(e, version) !== e) out.push(e + 1);
  return out;
}

export function formatId(id: number) { const { b, c, v } = splitId(id); return `${BOOK_NAMES[b - 1]} ${c}:${v}`; }

export function formatRange(s: number, e: number): string {
  const a = splitId(s), z = splitId(e);
  const name = BOOK_NAMES[a.b - 1];
  if (s === e) return `${name} ${a.c}:${a.v}`;
  if (a.b !== z.b) return `${formatId(s)} – ${formatId(e)}`;
  const wholeChapters = a.v === 1 && z.v === lastVerse(z.b, z.c);
  if (wholeChapters) return a.c === z.c ? `${name} ${a.c}` : `${name} ${a.c}–${z.c}`;
  if (a.c === z.c) return `${name} ${a.c}:${a.v}–${z.v}`;
  return `${name} ${a.c}:${a.v}–${z.c}:${z.v}`;
}

export interface Ref { s: number; e: number }

/** Parse "Gen 1:1-3; John 1; 1 Cor 13:4-7, 13; Ps 23–24". Returns null for invalid input. */
export function parseRefs(input: string): Ref[] | null {
  const out: Ref[] = [];
  let book = 0, chap = 0;
  for (const partRaw of input.split(/[;,]/)) {
    const part = partRaw.trim().replace(/[–—]/g, "-");
    if (!part) continue;
    const m = part.match(/^((?:[1-3]\s*)?[A-Za-z][A-Za-z\s.]*?)?\s*(\d+)?(?::(\d+))?(?:\s*-\s*(\d+)(?::(\d+))?)?$/);
    if (!m) return null;
    const [, bk, n1, v1, n2, v2] = m;
    if (bk) {
      const key = bk.toLowerCase().replace(/[\s.]/g, "");
      book = ALIASES[key] ?? 0;
      if (!book) return null;
      chap = 0;
    }
    if (!book) return null;
    const chs = CHAPTERS[book - 1];
    let s: number, e: number;
    if (!n1) { s = vid(book, 1, 1); e = vid(book, chs.length, chs[chs.length - 1]); }
    else if (bk || v1 || !chap) {
      // n1 is a chapter
      const c1 = +n1;
      if (v1) {
        chap = c1;
        s = vid(book, c1, +v1);
        if (n2 && v2) { e = vid(book, +n2, +v2); chap = +n2; }
        else if (n2) e = vid(book, c1, +n2);
        else e = s;
      } else {
        const c2 = n2 ? +n2 : c1;
        s = vid(book, c1, 1); e = vid(book, c2, lastVerse(book, c2));
        chap = 0;
      }
    } else {
      // bare verse number(s) after "Gen 1:3, 5-7"
      s = vid(book, chap, +n1); e = n2 ? vid(book, chap, +n2) : s;
    }
    const sp = splitId(s), ep = splitId(e);
    if (e < s || sp.c < 1 || sp.c > chs.length || ep.c > chs.length || sp.v < 1 || sp.v > lastVerse(book, sp.c) || ep.v > lastVerse(book, ep.c)) return null;
    out.push({ s, e });
  }
  return out.length ? out : null;
}

export const overlaps = (a: Ref, b: Ref) => a.s <= b.e && b.s <= a.e;

export interface RefHit { start: number; end: number; refs: Ref[] }
// "Romans 8:28", "1 Cor 13:4-7", "Ps. 23", "Song of Songs 2:1-4", "John 3:16–18". The book must start with a capital
// letter or a number so ordinary words ("is 3") are not mistaken for books.
const REF_IN_TEXT = /(?:^|[^\w])((?:[1-3]\s?)?[A-Z][a-z]+\.?(?:\s(?:of\s)?(?:Songs|Solomon))?\s+\d{1,3}(?::\d{1,3}(?:\s?[-–]\s?\d{1,3}(?::\d{1,3})?)?)?(?:\s?[-–]\s?\d{1,3}(?!:))?)(?![\d:])/g;
/** Scripture references written in ordinary text, with their positions. */
export function findRefs(text: string): RefHit[] {
  const out: RefHit[] = [];
  const re = new RegExp(REF_IN_TEXT.source, "g");
  for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
    const raw = m[1];
    const clean = raw.replace(/\.(?=\s)/, "");
    let refs = parseRefs(clean);
    // One-chapter books (Jude 9, Obadiah 2): the number is a verse.
    const one = /^(.*?)\s+(\d{1,3})(?:\s?[-–]\s?(\d{1,3}))?$/.exec(clean);
    if (one && !clean.includes(":")) {
      const r = parseRefs(`${one[1]} 1:${one[2]}${one[3] ? "-" + one[3] : ""}`);
      if (r && CHAPTERS[splitId(r[0].s).b - 1].length === 1) refs = r;
    }
    // Not a reference ("See 1" in "See 1 Corinthians 1:1"): look again one character later, so the
    // number that belongs to the next book isn't swallowed.
    if (!refs) { re.lastIndex = m.index + 1; continue; }
    const start = m.index + m[0].length - raw.length;
    out.push({ start, end: start + raw.length, refs });
  }
  return out;
}
