import Link from "next/link";

// 購入者の画面と、会員の入口(ログイン、会員の登録)のレイアウト。URL には (shop) は入らない(Next.js の Route Groups)。
export default function ShopLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      {/* どのページからも、ログインのページへ行けるようにする(SCR-024)。リンクの先は注文の履歴(SCR-029)で、
          ログインしていない人は、そこからログインのページへ移る。見出しでは、ログインしているかを確かめない。
          確かめると、すべてのページが求めのたびに作り直され、表示が遅くなるためである(NFR-017)。 */}
      <header className="border-b border-gray-200">
        <nav className="mx-auto flex w-full max-w-md justify-end px-4 py-3">
          <Link href="/account/orders" className="text-blue-700 underline">
            アカウント
          </Link>
        </nav>
      </header>
      {children}
    </>
  );
}
