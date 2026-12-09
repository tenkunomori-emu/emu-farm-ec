// 文字の数を、PostgreSQL の char_length と同じ数え方(Unicode のコードポイントの数)で返す。
// JavaScript の length は UTF-16 の単位で数え、「𠮷」などのサロゲートペアの文字を2と数えるため、データベースの長さの決まり(check)と
// 同じ上限で確かめるときは、こちらを使う。
export function characterLength(value: string): number {
  return Array.from(value).length;
}
