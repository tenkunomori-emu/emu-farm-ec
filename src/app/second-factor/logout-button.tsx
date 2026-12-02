import { submitPendingLogout } from "./actions";

// ログインの途中の人のログアウトのボタン。2段階認証の確認(SCR-025)と、手段の画面(SCR-028)に置く。
export function PendingLogoutButton() {
  return (
    <form action={submitPendingLogout} className="mt-10">
      <button
        type="submit"
        className="w-full rounded border border-gray-400 px-4 py-3 font-semibold"
      >
        ログアウトする
      </button>
    </form>
  );
}
