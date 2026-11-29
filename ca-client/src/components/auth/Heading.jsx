export default function Heading({ title, children }) {
  return (
    <div>
      <h1 className="text-2xl font-extrabold leading-tight tracking-[-0.01em] sm:text-[26px]">{title}</h1>
      {children && <p className="mt-2 text-sm leading-relaxed text-muted [&_b]:break-all [&_b]:text-ink">{children}</p>}
    </div>
  );
}
