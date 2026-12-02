import { createHmac } from "node:crypto";

// 認証アプリと同じ、時間で変わるコード(TOTP。RFC 6238)を作る。2段階認証のテストで、認証アプリの代わりに使う。
// Supabase の認証の設定(30秒ごと、6桁、SHA-1)に合わせる(基本設計書の AUTH-022)。

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(secret: string): Buffer {
  const clean = secret.replace(/=+$/, "").toUpperCase();
  let bits = "";
  for (const char of clean) {
    const value = BASE32.indexOf(char);
    if (value < 0) {
      throw new Error(`base32 ではない文字があります: ${char}`);
    }
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function totpCode(secret: string, now: Date = new Date()): string {
  const counter = Math.floor(now.getTime() / 1000 / 30);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", decodeBase32(secret))
    .update(message)
    .digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
  return (binary % 1_000_000).toString().padStart(6, "0");
}

// 正しいコードと違う6桁のコード。
export function wrongTotpCode(secret: string, now: Date = new Date()): string {
  const code = totpCode(secret, now);
  return ((Number(code) + 500_000) % 1_000_000).toString().padStart(6, "0");
}
