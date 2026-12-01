"use client";

import { type InputHTMLAttributes, useState } from "react";

// パスワードの入力欄。入れた文字を、見える・見えないで切り替えられるようにする。
// 打ち間違いに、送る前に気づけるようにするためである。最初は、見えない状態にする。
// 入力欄の属性(id、name、autoComplete、value など)は、そのまま渡す。
export function PasswordInput({
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="flex gap-2">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={className}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-controls={props.id}
        aria-pressed={visible}
        className="shrink-0 rounded border border-gray-400 px-3 text-sm"
      >
        {visible ? "隠す" : "表示する"}
      </button>
    </div>
  );
}
