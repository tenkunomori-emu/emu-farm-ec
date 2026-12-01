import { createHash, createHmac, randomBytes } from "node:crypto";

// ログインの制限(基本設計書の AUTH-026、AUTH-027)で使う値を作る。

// ログインの制限の記録(ENT-031)の鍵。入れられたメールアドレスから、サーバーだけが持つ秘密の値で求める。
// データベースは、メールアドレスを持たない。秘密の値は、リンクの値と同じもの(LINK_TOKEN_SECRET)を使い、
// 頭に用途の名前を付けて、リンクの値と重ならないようにする。メールアドレスは、正規化してから渡す(normalizeEmail)。
export function loginThrottleKey(secret: string, email: string): Buffer {
  return createHmac("sha256", secret)
    .update(`login-throttle:${email}`)
    .digest();
}

// 再設定を終えたブラウザに渡す印(AUTH-027)。推測できない値にする。
export function createResetMarker(): string {
  return randomBytes(32).toString("base64url");
}

// データベースに持つ、印から求めた、元に戻せない値。
export function hashResetMarker(marker: string): Buffer {
  return createHash("sha256").update(marker).digest();
}

// 印は、43文字の base64url である。形の違う値は、印がないものとして扱う。
export function isResetMarker(
  value: string | null | undefined,
): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

// 印を持たせる Cookie。ログインの入口(/login)にだけ送る。期限は、印と同じ1時間である。
export const RESET_MARKER_COOKIE = "password_reset_marker";
export const RESET_MARKER_MAX_AGE_SECONDS = 60 * 60;

// データベースの関数に bytea を渡す形。
export function toByteaHex(value: Buffer): string {
  return `\\x${value.toString("hex")}`;
}
