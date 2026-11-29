import { useState } from "react";
import { CheckCircle, Info, WarningCircle } from "@phosphor-icons/react";

import { clock, useCountdown } from "../../hooks/useCountdown.js";

const TONES = {
  error: { box: "border-danger-line bg-danger-soft text-danger", Icon: WarningCircle, role: "alert" },
  warn: { box: "border-warn-line bg-warn-soft text-warn", Icon: Info, role: "alert" },
  success: { box: "border-soft-line bg-success-soft text-success", Icon: CheckCircle, role: "status" },
};

function Wait({ seconds }) {
  const [until] = useState(() => Date.now() + seconds * 1000);
  const left = useCountdown(until);
  return left > 0 ? <span className="mt-0.5 block font-bold">Try again in {clock(left)}.</span> : null;
}

export default function Alert({ tone = "error", retryAfter, children }) {
  const { box, Icon, role } = TONES[tone];
  return (
    <div role={role} className={`flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-sm leading-snug ${box}`}>
      <Icon size={18} weight="fill" className="mt-px shrink-0" aria-hidden="true" />
      <div className="min-w-0 break-words">
        {children}
        {retryAfter > 0 && <Wait key={retryAfter} seconds={retryAfter} />}
      </div>
    </div>
  );
}

/* The message box for a failed request. Field problems are already shown under their fields. */
export function FailureAlert({ failure }) {
  if (!failure) return null;
  const locked = failure.code === "ACCOUNT_LOCKED";
  return <Alert tone={locked ? "warn" : "error"} retryAfter={failure.retryAfter}>{failure.message}</Alert>;
}
