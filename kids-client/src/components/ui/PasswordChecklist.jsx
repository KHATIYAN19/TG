import { CheckCircle, Circle } from "@phosphor-icons/react";

import { PASSWORD_RULES } from "../../config/validation.js";

export default function PasswordChecklist({ value }) {
  return (
    <ul className="grid grid-cols-1 gap-x-3 gap-y-1 text-sm min-[360px]:grid-cols-2 [&_svg]:shrink-0">
      {PASSWORD_RULES.map(({ label, test }) => {
        const done = test(value);
        return (
          <li key={label} className={`flex items-center gap-1.5 ${done ? "font-bold text-success" : "text-muted"}`}>
            {done ? <CheckCircle size={18} weight="fill" aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
            {label}
            <span className="sr-only">{done ? "(done)" : "(needed)"}</span>
          </li>
        );
      })}
    </ul>
  );
}
