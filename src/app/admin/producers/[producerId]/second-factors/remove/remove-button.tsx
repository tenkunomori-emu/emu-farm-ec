"use client";

import { useFormStatus } from "react-dom";

// 手段の登録をすべて消すボタン(FR-234)。送信の間は押せなくし、続けて2回送られないようにする。
// 2回送られても、2回目は消す手段がなく、記録と知らせは増えない(データベースの関数 account_admin_remove_second_factors)。
export function RemoveButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded bg-red-700 px-4 py-3 font-semibold text-white disabled:opacity-50"
    >
      手段の登録をすべて消す
    </button>
  );
}
