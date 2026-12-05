/* One tab per subject that has books, built from the books themselves. Choosing one sets the category filter. */
export default function SubjectTabs({ tabs, value, onChange }) {
  const tab = (id, text) => {
    const on = value === id;
    return (
      <li key={id || "all"} className="shrink-0">
        <button type="button" aria-pressed={on} onClick={() => onChange(id)}
          className={`min-h-11 rounded-full border px-4 font-display text-sm font-semibold transition ${on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:bg-grape-soft"}`}>{text}</button>
      </li>
    );
  };
  return (
    <nav aria-label="Subjects" className="min-w-0">
      <ul className="no-scrollbar flex gap-2 overflow-x-auto py-1 min-[700px]:flex-wrap">{[tab("", "All"), ...tabs.map((t) => tab(t, t))]}</ul>
    </nav>
  );
}
