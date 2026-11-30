// 開発と検証の環境からは、設定で決めた宛先のほかに、メールを送らない(基本設計書の OPS-011)。
// APP_ENV が production のときだけ、どの宛先にも送る。APP_ENV がないときや、ほかの値のときは、送ってよい宛先にだけ送る。
// 設定を誤ったときに、送らない側に倒すためである。

export type RecipientPolicy = {
  appEnv: string | undefined;
  allowedRecipients: readonly string[];
};

// MAIL_ALLOWED_RECIPIENTS の値(コンマ区切り)を、宛先の一覧にする。
export function parseAllowedRecipients(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((address) => normalize(address))
    .filter((address) => address !== "");
}

export function isAllowedRecipient(
  policy: RecipientPolicy,
  to: string,
): boolean {
  if (policy.appEnv === "production") {
    return true;
  }
  return policy.allowedRecipients.includes(normalize(to));
}

function normalize(address: string): string {
  return address.trim().toLowerCase();
}
