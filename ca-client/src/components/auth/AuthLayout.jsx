import { useEffect } from "react";
import { ShieldCheck } from "@phosphor-icons/react";

import { useMeta } from "../../config/MetaProvider.jsx";
import Logo from "../ui/Logo.jsx";
import BrandPanel from "./BrandPanel.jsx";

/* Phones: logo, theme switch, card. From 960px: brand panel on the left, card on the right. */
export default function AuthLayout({ pageTitle, children }) {
  const { productName } = useMeta();
  useEffect(() => { document.title = `${pageTitle} | ${productName}`; }, [pageTitle, productName]);

  return (
    <div className="grid min-h-screen grid-cols-1 split:grid-cols-[minmax(340px,5fr)_7fr]">
      <BrandPanel />
      <div className="safe-area flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 py-3 split:justify-end split:py-5 split:pr-2">
          <span className="min-w-0 split:hidden"><Logo /></span>
        </header>
        <main className="flex flex-1 flex-col items-center justify-start pt-2 sm:justify-center sm:pb-6">
          <div className="card max-w-[520px] px-4 py-6 xs:px-6 sm:px-[34px] sm:pb-6 sm:pt-8">
            {children}
            <p className="mt-6 flex items-center justify-center gap-2 border-t border-line pt-4 text-center text-xs text-muted">
              <ShieldCheck size={15} weight="bold" className="shrink-0" aria-hidden="true" />
              Secured by {productName}
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
