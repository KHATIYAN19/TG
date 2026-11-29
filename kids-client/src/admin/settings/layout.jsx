import { IconTile } from "../ui/index.jsx";

/* One setting: what it is on the left, the control on the right. */
export const Row = ({ title, text, children }) => (
  <div className="grid gap-3 px-5 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] md:gap-6">
    <div><h3 className="font-bold">{title}</h3>{text && <p className="text-[13px] text-muted">{text}</p>}</div>
    <div className="space-y-3">{children}</div>
  </div>
);

export const Group = ({ id, title, text, icon, children }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="card scroll-mt-20">
    <div className="flex items-center gap-3 border-b border-line px-5 py-4">
      <IconTile Icon={icon} size="lg" />
      <div>
        <h2 id={`${id}-title`} className="text-base font-semibold">{title}</h2>
        <p className="text-[13px] text-muted">{text}</p>
      </div>
    </div>
    <div className="divide-y divide-line">{children}</div>
  </section>
);
