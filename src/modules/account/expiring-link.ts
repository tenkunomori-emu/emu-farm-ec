import { createLinkToken, hashLinkToken } from "./link-token";
import { toByteaHex } from "./login-throttle";

// ほかのモジュールが送る期限のあるリンク(ENT-003)。リンクを出し、確かめるのは「会員とログイン」である(SYS-049)。
// いつ、だれに送るかは、使うモジュールが決め、リンクの記録は、そのモジュールの関数が、出来事と同じ書き込みで作る。

// リンクの期限(AUTH-016、NFR-002)。
export const EXPIRING_LINK_LIFETIME_MS = 60 * 60 * 1000;

export type ExpiringLinkDeps = {
  linkTokenSecret: string;
  now: () => Date;
  newId: () => string;
};

// 記録に渡す値。tokenHash は、リンクの値から求めた、元に戻せない値(AUTH-015)を、データベースの bytea の形で表したもの。
export type IssuedLink = {
  linkId: string;
  tokenHash: string;
  expiresAt: string;
};

export function issueExpiringLink(deps: ExpiringLinkDeps): IssuedLink {
  const linkId = deps.newId();
  return {
    linkId,
    tokenHash: toByteaHex(
      hashLinkToken(createLinkToken(deps.linkTokenSecret, linkId)),
    ),
    expiresAt: new Date(
      deps.now().getTime() + EXPIRING_LINK_LIFETIME_MS,
    ).toISOString(),
  };
}

// メールに入れるリンクの URL。同じ id からは、いつも同じ URL になる(送り直し。IF-105)。
export function expiringLinkUrl(
  deps: { linkTokenSecret: string; siteUrl: string },
  path: string,
  linkId: string,
): string {
  const url = new URL(path, deps.siteUrl);
  url.searchParams.set("token", createLinkToken(deps.linkTokenSecret, linkId));
  return url.toString();
}

// メールのリンクの値(?token=…)から、記録に持つ値(AUTH-015)を、データベースの bytea の形で求める。
// ほかのモジュールが、リンクを開いたページで、その記録を探すときに使う(SYS-049)。形の違う値は、null を返す。
export function expiringLinkTokenHash(token: string): string | null {
  if (!LINK_TOKEN_PATTERN.test(token)) {
    return null;
  }
  return toByteaHex(hashLinkToken(token));
}

// リンクの値は、32バイトの HMAC-SHA256 を base64url にした43文字である(createLinkToken)。
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
