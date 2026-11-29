import { useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react";

import TextField from "./TextField.jsx";

export default function PasswordField(props) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeSlash : Eye;

  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      autoCapitalize="none"
      spellCheck={false}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-2xl text-muted"
        >
          <Icon size={22} aria-hidden="true" />
        </button>
      }
    />
  );
}
