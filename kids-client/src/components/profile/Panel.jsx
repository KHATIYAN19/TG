/* One titled card on the account page. */
export default function Panel({ title, Icon, action, children }) {
  return (
    <section aria-label={title} className="card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Icon size={22} weight="duotone" className="text-primary" aria-hidden="true" /> {title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
