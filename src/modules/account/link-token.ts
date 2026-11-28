import { createHash, createHmac } from "node:crypto";

// 期限のあるリンクの値を、サーバーだけが持つ秘密の値と、リンクの記録の id から作る(HMAC-SHA256)。
// 同じ id からは、いつも同じ値になるため、送れなかったメールを送り直すときに、同じリンクを作り直せる(IF-105)。
// 秘密の値がなければ、データベースの中身が漏れても、リンクを作れない。
export function createLinkToken(secret: string, linkId: string): string {
  return createHmac("sha256", secret).update(linkId).digest("base64url");
}

// データベースに持つ、リンクの値から求めた、元に戻せない値(AUTH-015)。
export function hashLinkToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

// 秘密の値は、32文字以上にする(openssl rand -base64 32 で作る)。短い値は、推測されるおそれがある。
export function assertLinkTokenSecret(secret: string): void {
  if (secret.length < 32) {
    throw new Error("LINK_TOKEN_SECRET は32文字以上にしてください");
  }
}
