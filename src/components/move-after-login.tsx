"use client";

import { useEffect, useSyncExternalStore } from "react";

// ログインの状態を Cookie に置いたあとに、次のページへ移るための部品(ログイン、2段階認証の確認。Issue #284)。
// ルーターの中で移る(Server Actions の redirect())と、ログインの前に読んだ画面の結果をルーターが使い、
// ログインしているのに、ログインのページに戻ることがある。そのため、ページを読み込み直して移る。
//
// 画面のスクリプトが動いてから送ったフォームだけが、ルーターを通る。動く前に送ったフォームは、ブラウザーがそのまま送り、
// サーバーの redirect() で、ページを読み込んで移る(ルーターを通らない)。どちらで送られたかは、ScriptedMarker で伝える。

const subscribe = () => () => {};

// フォームの中に置く。画面のスクリプトが動いたあとは、scripted=1 を一緒に送る。
// サーバー(src/lib/login-flow.ts の moveAfterLogin)は、これがあるときだけ、移り先を返す。
export function ScriptedMarker() {
  const scripted = useSyncExternalStore(
    subscribe,
    () => "1",
    () => "",
  );
  return <input type="hidden" name="scripted" value={scripted} />;
}

// 入口が返した移り先へ、ページを読み込み直して移る。移るまでの間は、移り先へのリンクを示す。
export function MoveAfterLogin({ to }: { to: string }) {
  useEffect(() => {
    window.location.assign(to);
  }, [to]);

  return (
    <p className="mt-6">
      {/* ルーターの中で移らないよう、Link ではなく a を使う */}
      <a href={to} className="text-blue-700 underline">
        次のページへ進む
      </a>
    </p>
  );
}
