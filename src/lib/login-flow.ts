import "server-only";

import type { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";

import {
  ADMIN_HOME_PATH,
  ADMIN_LOGIN_PATH,
  AFTER_LOGIN_PATH,
  currentLoginCookieOptions,
  LOGIN_COOKIE,
  LOGIN_PATH,
  type LoginResult,
  type LoginTokens,
  PRODUCER_HOME_PATH,
  RESET_MARKER_COOKIE,
  safeNextPath,
  SECOND_FACTOR_PATH,
} from "@/modules/account";
import { sendNotification } from "@/modules/notification";

// ログインの入口(会員の入口、管理者の入口、手段を登録するためのリンクを開いた画面)と、2段階認証の画面が、
// 同じ決まりで、Cookie を置き、知らせを送り、移り先を決めるための道具(基本設計書の AUTH-002、AUTH-023、AUTH-027)。

type CookieStore = Awaited<ReturnType<typeof cookies>>;

// この画面のログインの状態のトークンを読む。どちらかがないときは、null を返す。
export function readLoginTokens(cookieStore: CookieStore): LoginTokens | null {
  const accessToken = cookieStore.get(LOGIN_COOKIE.accessToken)?.value;
  const refreshToken = cookieStore.get(LOGIN_COOKIE.refreshToken)?.value;
  return accessToken && refreshToken ? { accessToken, refreshToken } : null;
}

// ログインの状態を Cookie に持たせる(AUTH-002)。
export function setLoginCookies(
  cookieStore: CookieStore,
  tokens: LoginTokens,
): void {
  const options = currentLoginCookieOptions();
  cookieStore.set(LOGIN_COOKIE.accessToken, tokens.accessToken, options);
  cookieStore.set(LOGIN_COOKIE.refreshToken, tokens.refreshToken, options);
}

// 2段階目を終えたときに、再設定のあとの印の Cookie を消す(AUTH-027)。印は、会員の入口か管理者の入口のパスで
// 渡している(src/app/password-reset/confirm/actions.ts)。2段階認証の画面には届かないため、両方のパスで消す。
export function deleteResetMarkerCookies(cookieStore: CookieStore): void {
  cookieStore.delete({ name: RESET_MARKER_COOKIE, path: LOGIN_PATH });
  cookieStore.delete({ name: RESET_MARKER_COOKIE, path: ADMIN_LOGIN_PATH });
}

// 知らせを、応答を返したあとに送る。送れなかった知らせは、定期実行の処理が送り直す(IF-105)。
export function sendAfterResponse(notificationIds: readonly string[]): void {
  if (notificationIds.length === 0) {
    return;
  }
  after(async () => {
    for (const id of notificationIds) {
      // sendNotification は、送れなくても例外を投げない。
      await sendNotification(id);
    }
  });
}

// パスワードを確かめたあとの移り先(AUTH-023、FR-236)。
// 2段階認証が要らない人は finishedPath へ、要る人は2段階認証の確認(SCR-025)へ移る。
// 手段を登録するためのリンクを記録できなかったときは、SCR-025 に、その旨を示す。
// next は、2段階目を終えたあとに戻るページである(会員の入口だけ)。
export function pathAfterPassword(
  result: Extract<LoginResult, { status: "logged_in" }>,
  finishedPath: string,
  next?: string,
): string {
  if (result.secondFactor === "none") {
    return finishedPath;
  }
  const params = new URLSearchParams();
  if (next) {
    params.set("next", next);
  }
  if (result.enrollmentLink?.status === "failed") {
    params.set("link", "failed");
  }
  const query = params.toString();
  return query ? `${SECOND_FACTOR_PATH}?${query}` : SECOND_FACTOR_PATH;
}

// 2段階目を終えたあとの移り先。管理者は管理者の画面(SCR-046)、会員は戻るページか注文の履歴(SCR-029)である。
export function pathAfterSecondFactor(
  accountKind: "member" | "admin",
  next?: string,
): string {
  return accountKind === "admin"
    ? ADMIN_HOME_PATH
    : next
      ? safeNextPath(next)
      : AFTER_LOGIN_PATH;
}

// 2段階認証の手段(SCR-028)の「サイトに戻る」の先(AUTH-046)。管理者は、管理者の画面(SCR-046)である。
// 手段を持つ会員は、生産者の画面である。手段を持つ会員は、生産者の役割を持つ会員だけである(AUTH-013)。
// Stripe の求めの知らせ(IF-083)のリンクから来た生産者が、最初の手段を登録したあと、生産者の画面に戻れるようにする。
// 手段を持たない会員(2段階認証が要らない会員)は、生産者の画面を使えないため、注文の履歴(SCR-029)である。
export function pathAfterMethods(
  accountKind: "member" | "admin",
  hasMethods: boolean,
): string {
  if (accountKind === "admin") {
    return ADMIN_HOME_PATH;
  }
  return hasMethods ? PRODUCER_HOME_PATH : AFTER_LOGIN_PATH;
}

// ログインの状態を Cookie に置いたあとの移り方を決める(Issue #284)。
// 画面のスクリプトが動いてから送られたフォーム(scripted=1。src/components/move-after-login.tsx)には、移り先を返す。
// フォームが、ページを読み込み直して移る。ルーターの中で移ると、ログインの前に読んだ画面の結果が使われることがあるためである。
// スクリプトが動く前に送られたフォームは、ブラウザーがページを読み込んで移るため、redirect() で移す。
export function moveAfterLogin(formData: FormData, to: string): string {
  if (formData.get("scripted") !== "1") {
    redirect(to);
  }
  return to;
}
