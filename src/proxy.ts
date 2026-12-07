import { type NextRequest, NextResponse } from "next/server";

import { clientIpFrom } from "@/lib/client-ip";
import {
  currentLoginCookieOptions,
  LOGIN_COOKIE,
  needsRefresh,
  refreshLogin,
} from "@/modules/account";

// ページの求めと、Server Actions の求め(そのページへの POST)の前に、ログインの状態のアクセストークンを更新する
// (基本設計書の AUTH-002、AUTH-033、AUTH-047)。ページと Server Actions は、Cookie を書き換えられないことがあるため、ここで行う。
//
// ここでは、ログインの状態を受け付けるかを決めない。決めるのは、ページと Server Actions が求めのたびに行う、
// データベースでの確かめである(AUTH-030)。Next.js の公式ページ「proxy.js」も、認証と認可の確かめを
// proxy だけに任せず、それぞれの Server Function の中で行うよう求めている。
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const accessToken = request.cookies.get(LOGIN_COOKIE.accessToken)?.value;
  const refreshToken = request.cookies.get(LOGIN_COOKIE.refreshToken)?.value;
  if (!refreshToken) {
    return NextResponse.next();
  }
  if (accessToken && !needsRefresh(accessToken, new Date())) {
    return NextResponse.next();
  }

  const result = await refreshLogin(
    refreshToken,
    clientIpFrom(request.headers),
  );
  if (result.status === "unavailable") {
    // Cookie は消さない。次の求めで、もう一度試す。
    return NextResponse.next();
  }

  const options = currentLoginCookieOptions();
  if (result.status === "invalid") {
    // ページと Server Actions が、古い Cookie を読まないよう、求めからも消す。
    request.cookies.delete(LOGIN_COOKIE.accessToken);
    request.cookies.delete(LOGIN_COOKIE.refreshToken);
    const response = NextResponse.next({ request });
    response.cookies.delete({ name: LOGIN_COOKIE.accessToken, path: "/" });
    response.cookies.delete({ name: LOGIN_COOKIE.refreshToken, path: "/" });
    return response;
  }

  // ページと Server Actions が、新しいアクセストークンを読むよう、求めの Cookie も書き換える。
  request.cookies.set(LOGIN_COOKIE.accessToken, result.tokens.accessToken);
  request.cookies.set(LOGIN_COOKIE.refreshToken, result.tokens.refreshToken);
  const response = NextResponse.next({ request });
  response.cookies.set(
    LOGIN_COOKIE.accessToken,
    result.tokens.accessToken,
    options,
  );
  response.cookies.set(
    LOGIN_COOKIE.refreshToken,
    result.tokens.refreshToken,
    options,
  );
  return response;
}

export const config = {
  matcher: [
    // ログインの状態を使わない求め(Next.js の静的なファイル、画像の最適化、Stripe と Resend の知らせと期限で動く処理の入口)
    // では、動かさない。
    "/((?!_next/static|_next/image|favicon.ico|api/).*)",
  ],
};
