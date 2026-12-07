// ログインの状態を持たせる Cookie と、ログインのあとの移り先(基本設計書の AUTH-002、AUTH-033、SCR-024、SCR-029)。
// ブラウザでも、proxy(src/proxy.ts)でも動くよう、Node.js だけの道具を使わない。

// Supabase の認証のアクセストークンと、リフレッシュトークンを、別の Cookie に持たせる。
export const LOGIN_COOKIE = {
  accessToken: "login_access_token",
  refreshToken: "login_refresh_token",
} as const;

// ログインの状態に期限は設けない(AUTH-033)。Cookie は、ブラウザが許す最長の400日とし、更新のたびに延ばす。
// 400日のあいだサイトを開かなかった人だけが、ログアウトした状態になる。
export const LOGIN_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

// アクセストークンの期限が、これより近ければ、更新する。
// 期限の直前に送られた求めが、データベースに届く前に期限を過ぎないようにするためである。
const REFRESH_MARGIN_MS = 60 * 1000;

// ログインのあとの移り先。画面遷移図のとおり、購入者の画面の注文の履歴(SCR-029)である。
export const AFTER_LOGIN_PATH = "/account/orders";

export const LOGIN_PATH = "/login";

// 管理者の入口(SCR-044)と、管理者の画面の最初の画面(SCR-046)の URL。
// 管理者の入口は、会員が使うページからリンクしない(SCR-044)。
export const ADMIN_LOGIN_PATH = "/admin/login";
export const ADMIN_HOME_PATH = "/admin";

// 2段階認証の確認(SCR-025)と、2段階認証の手段(SCR-028)の URL。会員と管理者が同じページを使う。
export const SECOND_FACTOR_PATH = "/second-factor";
export const SECOND_FACTOR_METHODS_PATH = "/second-factor/methods";

// 生産者の画面の入口の URL。生産者の画面の最初の画面(SCR-033)ができるまでは、ここを最初の画面とする。2段階認証の手段(SCR-028)の「サイトに戻る」の先に使う(AUTH-046)。
export const PRODUCER_HOME_PATH = "/producer";

export type LoginCookieEnv = { appEnv: string | undefined; onVercel: boolean };

export type LoginCookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
};

// Cookie は、ブラウザのスクリプトから読めず(HttpOnly)、HTTPS でだけ送る(Secure)。
// ほかのサイトからの POST には付けない(SameSite=Lax)。ほかのサイトからリンクで移ったときには付く。
// 知らせのメールのリンクから、ログインしたまま開けるようにするためである(AUTH-002)。
// Secure を外すのは、ローカルと CI(APP_ENV が development で、Vercel の上でない)の、http で動かすときだけである。
// そのほかは、APP_ENV がないときも含めて、Secure を付ける(src/lib/bot-check.ts と同じ考え方)。
export function loginCookieOptions(env: LoginCookieEnv): LoginCookieOptions {
  return {
    httpOnly: true,
    secure: !(env.appEnv === "development" && !env.onVercel),
    sameSite: "lax",
    path: "/",
    maxAge: LOGIN_COOKIE_MAX_AGE_SECONDS,
  };
}

// アクセストークンの中身を読む。署名は、ここでは確かめない。
// 署名と期限を確かめるのは、データベースの口(Supabase)であり、受け付けるかを決めるのは、データベースの記録である(AUTH-030)。
// ここで読むのは、更新する時期を決めるためと、記録したログインの状態の ID を知るためだけである。
function readClaims(accessToken: string): Record<string, unknown> | null {
  const parts = accessToken.split(".");
  if (parts.length !== 3) {
    return null;
  }
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)),
    );
    const claims: unknown = JSON.parse(json);
    return typeof claims === "object" && claims !== null
      ? (claims as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// アクセストークンの session_id(Supabase の認証のログインの状態の ID)を返す。読めないときは、null を返す。
export function sessionIdOf(accessToken: string): string | null {
  const sessionId = readClaims(accessToken)?.session_id;
  return typeof sessionId === "string" && sessionId !== "" ? sessionId : null;
}

// アクセストークンの sub(Supabase の認証のアカウントの ID)を返す。読めないときは、null を返す。
// 受け付けるかは決めない。画面の出し分けと、Supabase の認証から受け取った直後のトークンの持ち主を見るためだけに使う。
export function authUserIdOf(accessToken: string): string | null {
  const sub = readClaims(accessToken)?.sub;
  return typeof sub === "string" && sub !== "" ? sub : null;
}

// アクセストークンを更新するときかを返す。期限が近いとき、過ぎたとき、読めないときに、true を返す。
export function needsRefresh(accessToken: string, now: Date): boolean {
  const exp = readClaims(accessToken)?.exp;
  if (typeof exp !== "number") {
    return true;
  }
  return exp * 1000 - now.getTime() <= REFRESH_MARGIN_MS;
}

// ログインのあとに戻る先を決める。ログインの前に開こうとした、このサイトの中のパスだけを受け付ける。
// ほかのサイトへ移すこと(オープンリダイレクト)を防ぐため、「/」で始まり、「//」と「/\」で始まらないものに限る。
// 受け付けないときと、ログインのページ自身のときは、注文の履歴に移る。
export function safeNextPath(value: string | null | undefined): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\") ||
    // 改行などの制御文字を含むものは、受け付けない
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return AFTER_LOGIN_PATH;
  }
  const path = value.split(/[?#]/, 1)[0];
  if (path === LOGIN_PATH || path.startsWith(`${LOGIN_PATH}/`)) {
    return AFTER_LOGIN_PATH;
  }
  return value;
}

// 移り先の URL に、戻るページ(next)を付ける。戻るページがないときは、何も付けない。
// 受け付けるかどうかは、受け取る画面が safeNextPath で確かめる(AUTH-046)。
export function withNextPath(
  path: string,
  next: string | null | undefined,
): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}
