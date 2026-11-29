/* Keeps the price and buy button in thumb reach on phones. It sits just above the bottom menu. */
export default function BuyBar({ children }) {
  return (
    <>
      <div aria-hidden="true" className="h-20 md:hidden" />
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-20 flex items-center gap-3 border-t border-line bg-surface px-4 py-2.5 shadow-soft md:hidden">
        {children}
      </div>
    </>
  );
}
