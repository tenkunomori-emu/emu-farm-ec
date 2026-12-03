import Link from "next/link";

// 購入者の画面(注文の履歴 SCR-029、送り先の住所 SCR-030、退会 SCR-031)のあいだを移るリンク(画面遷移図の「購入者の画面」)。
const LINKS = [
  { href: "/account/orders", label: "注文の履歴" },
  { href: "/account/addresses", label: "送り先の住所" },
  { href: "/account/withdraw", label: "退会" },
] as const;

export function AccountNav({
  current,
}: {
  current: (typeof LINKS)[number]["href"];
}) {
  return (
    <nav aria-label="アカウント" className="mt-4 flex gap-4">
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
