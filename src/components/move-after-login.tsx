"use client";

import { useEffect } from "react";

// ログインの状態を Cookie に置いたあとに、次のページへ移る(ログイン、2段階認証の確認。Issue #284)。
// ルーターの中で移る(Server Actions の redirect())と、ログインの前に読んだ画面の結果をルーターが使い、
// ログインしているのに、ログインのページに戻ることがある。そのため、ページを読み込み直して移る。
// 画面のスクリプトが動く前に送られたときは、読み込み直せないため、次のページへのリンクを示す。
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
