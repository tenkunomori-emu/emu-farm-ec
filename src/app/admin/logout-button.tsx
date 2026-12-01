import { submitAdminLogout } from "./actions";

// 管理者のログアウトのボタン。管理者の画面と、2段階認証の確認のページに置く。
export function AdminLogoutButton() {
  return (
    <form action={submitAdminLogout} className="mt-10">
      <button
        type="submit"
        className="w-full rounded border border-gray-400 px-4 py-3 font-semibold"
      >
        ログアウトする
      </button>
    </form>
  );
}
