import { CheckCircle, Info, Warning, WarningCircle } from "@phosphor-icons/react";

const TONES = { error: ["red", WarningCircle], success: ["green", CheckCircle], warning: ["amber", Warning], info: ["accent", Info] };

export default function Alert({ tone = "error", retryAfter, children }) {
  const [color, Icon] = TONES[tone] || TONES.error;
  return (
    <div role={tone === "error" ? "alert" : "status"} data-tone={color} className="flex gap-3 rounded-xl px-4 py-3 font-medium">
      <Icon size={20} weight="fill" className="shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        {children}
        {retryAfter > 0 && <span className="block">Please try again shortly.</span>}
      </div>
    </div>
  );
}
