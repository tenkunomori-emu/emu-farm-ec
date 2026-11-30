// 環境変数を読む道具。値がないときは、誤った設定のまま動かないように、エラーにする。
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`環境変数 ${name} が設定されていません`);
  }
  return value;
}
