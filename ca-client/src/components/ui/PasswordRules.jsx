import { CheckCircle, Circle } from "@phosphor-icons/react";

import { PASSWORD_RULES } from "../../lib/schemas.js";

export default function PasswordRules({ value = "" }) {
  return (
    <ul aria-label="Password rules" className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 xs:grid-cols-2">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(value);
        const Icon = met ? CheckCircle : Circle;
        return (
          <li key={rule.label} className={`flex items-center gap-1.5 text-xs ${met ? "font-bold text-success" : "text-muted"}`}>
            <Icon size={14} weight={met ? "fill" : "regular"} className="shrink-0" aria-hidden="true" />
            {rule.label}
            <span className="sr-only">{met ? " (done)" : " (needed)"}</span>
          </li>
        );
      })}
    </ul>
  );
}
