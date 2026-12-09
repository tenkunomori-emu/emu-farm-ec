import Link from "next/link";

// 生産者の画面のあいだを移るリンクと、購入者の画面と2段階認証の手段へのリンク(画面遷移図の「生産者」)。
// 生産者の画面の最初の画面(注文の一覧。SCR-033)は「注文と仮押さえ」で作る。それまでは、入口(/producer)を最初の画面とする。
const LINKS = [
  { href: "/producer", label: "生産者の画面" },
  { href: "/producer/onboarding", label: "受け取りの登録" },
  { href: "/producer/settings", label: "受け取りの設定" },
  { href: "/producer/profile", label: "生産者の情報" },
  { href: "/second-factor/methods", label: "2段階認証の手段" },
  { href: "/account/orders", label: "注文の履歴(購入者の画面)" },
] as const;

export type ProducerNavPath = (typeof LINKS)[number]["href"];

export function ProducerNav({ current }: { current: ProducerNavPath }) {
  return (
    <nav
      aria-label="生産者の画面"
      className="mt-4 flex flex-wrap gap-x-4 gap-y-2"
    >
      {LINKS.map((link) =>
        link.href === current ? (
          <span key={link.href} aria-current="page" className="font-semibold">
            {link.label}
          </span>
        ) : (
          <Link
            key={link.href}
            href={link.href}
            className="text-blue-700 underline"
          >
            {link.label}
          </Link>
        ),
      )}
    </nav>
  );
}
