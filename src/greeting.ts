// Western Easter (Gregorian computus). Work in local calendar dates, even across DST.
function easter(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const f = Math.floor((b + 8) / 25);
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - f + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return new Date(year, Math.floor(n / 31) - 1, n % 31 + 1, 12);
}

export function greeting(birthday?: string | null, now = new Date()) {
  const m = now.getMonth() + 1, d = now.getDate();
  const key = [m, d].map(x => String(x).padStart(2, "0")).join("-");
  if (birthday?.slice(5) === key) return "Happy Birthday";
  switch (key) {
    case "12-24": return "Merry Christmas Eve";
    case "12-25": return "Merry Christmas";
    case "12-31": return "Happy New Year’s Eve";
    case "01-01": return "Happy New Year";
  }
  if (m >= 3 && m <= 4) {
    const date = easter(now.getFullYear());
    if (date.getMonth() + 1 === m && date.getDate() === d) return "Happy Easter";
    date.setDate(date.getDate() - 7);
    if (date.getMonth() + 1 === m && date.getDate() === d) return "Blessed Palm Sunday";
  }
  const t = now.getHours();
  return t < 4 ? "Good evening" : t < 12 ? "Good morning" : t < 17 ? "Good afternoon" : "Good evening";
}
