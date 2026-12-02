// 2段階認証の手段の名前と、認証アプリの行に出る発行者の名前(Issue #254、SCR-004)。
// 認証アプリに届くのは、発行者の名前(issuer)とメールアドレスだけで、サイトの一覧に出す手段の名前は届かない。
// 両方に同じ登録の日時(重なるときは同じ番号も)を入れ、サイトの一覧と認証アプリの行を対応させる。
// otpauth の書式では発行者の名前にコロンを使えず、スラッシュは QR コードの中身の区切りと重なるため、
// 日時はハイフンでつなぐ。

const siteName = "天空の森エミュー牧場";
const namePrefix = "認証アプリ ";
const labelPattern = /^\d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}(?: \(\d+\))?$/;

// 日本時間の「2026-12-02 15-59-37」の形にする。
export function registrationLabel(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}-${parts.minute}-${parts.second}`;
}

// 同じ人の手段で、名前が重なると、Supabase の認証は登録を誤りにする。日時(秒まで)を入れ、
// それでも今の手段の名前と重なるとき(前の手段を登録したのと同じ秒に始めたとき)は、番号を足す。
// 発行者の名前にも、同じ日時と番号を付ける。
export function secondFactorNames(
  now: Date,
  usedNames: ReadonlySet<string>,
): { friendlyName: string; issuer: string } {
  const base = registrationLabel(now);
  let label = base;
  for (let n = 2; usedNames.has(`${namePrefix}${label}`); n += 1) {
    label = `${base} (${n})`;
  }
  return {
    friendlyName: `${namePrefix}${label}`,
    issuer: `${siteName} ${label}`,
  };
}

// 手段の名前から、その手段が認証アプリの行に出している発行者の名前を求める。
// 発行者の名前に日時を入れる前に登録した手段(名前の形が違う)は、認証アプリの行に日時が出ないため、null を返す。
export function authenticatorNameOf(
  friendlyName: string | null,
): string | null {
  if (!friendlyName?.startsWith(namePrefix)) {
    return null;
  }
  const label = friendlyName.slice(namePrefix.length);
  return labelPattern.test(label) ? `${siteName} ${label}` : null;
}
