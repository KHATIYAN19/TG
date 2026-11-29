import { useState } from "react";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";

import { clock, useCountdown } from "../../hooks/useCountdown.js";

function Countdown({ seconds }) {
  const [until] = useState(() => Date.now() + seconds * 1000);
  const left = useCountdown(until);
  return left > 0 ? <span className="block">Try again in {clock(left)}.</span> : null;
}

export default function Alert({ tone = "error", retryAfter, children }) {
  const error = tone === "error";
  const Icon = error ? WarningCircle : CheckCircle;
  return (
    <div
      role={error ? "alert" : "status"}
      className={`flex gap-2.5 rounded-2xl p-3.5 text-sm font-bold ${error ? "bg-danger-soft text-danger" : "bg-mint-soft text-success"}`}
    >
      <Icon size={20} weight="fill" className="shrink-0" aria-hidden="true" />
      <div>
        {children}
        {retryAfter > 0 && <Countdown key={retryAfter} seconds={retryAfter} />}
      </div>
    </div>
  );
}
