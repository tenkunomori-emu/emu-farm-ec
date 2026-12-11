import type { InputHTMLAttributes } from "react";

// ファイルを選ぶ入力欄。ブラウザーの既定の見た目では、「ファイルを選択」が押せる場所だと分からないため、
// ボタンの部分を、ほかのボタンと同じ枠付きの見た目にする。選んだファイルの名前は、ブラウザーがボタンの横に示す。
// ブラウザーの入力欄をそのまま使い、キーボードの操作、ラベルの読み上げ、必須の確かめは、ブラウザーに任せる。
// 入力欄の属性(id、name、accept、required など)は、そのまま渡す。
export function FileInput({
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <input
      {...props}
      type="file"
      className={`file:mr-3 file:cursor-pointer file:rounded file:border file:border-gray-900 file:bg-white file:px-4 file:py-2 file:font-semibold ${className ?? ""}`}
    />
  );
}
