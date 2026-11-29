import { ArrowLeft } from "@phosphor-icons/react";

export default function BackButton({ onClick, children = "Back" }) {
  return (
    <button type="button" onClick={onClick} className="link inline-flex min-h-9 items-center gap-1.5 justify-self-start text-sm !no-underline">
      <ArrowLeft size={14} weight="bold" aria-hidden="true" />
      {children}
    </button>
  );
}
