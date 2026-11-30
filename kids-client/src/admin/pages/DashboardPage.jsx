import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, ArrowUUpLeft, ChartBar, ChatCircleText, CheckCircle, CurrencyInr, EnvelopeSimple, MapPinLine, Package, Receipt, ShoppingBag, Truck, Trophy, UserPlus, Warning,
} from "@phosphor-icons/react";

import Stars from "../../components/store/Stars.jsx";
import { useAuth } from "../../auth/AuthContext.jsx";
import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import BarChart from "../dashboard/BarChart.jsx";
import { ErrorNote } from "../components/dialogs.jsx";
import { adminApi } from "../lib/api.js";
import { DELIVERY } from "../orders/status.jsx";
import Button from "../ui/Button.jsx";
import { Avatar, Badge, dateTime, Empty, IconTile, PageHeader, Panel, Skeleton, Stat, Thumb, useRowLink } from "../ui/index.jsx";

const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const axisMoney = (paise) => `₹${compact.format(paise / 100)}`;
const dayLabel = (day, options) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", ...options });

const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
};

const ATTENTION = [
  ["parcelProblems", "Parcels need action", "/admin/fulfilment", Truck, "red"],
  ["toPack", "Orders to pack", "/admin/orders?view=pack", Package, "accent"],
  ["toShip", "Packed, to ship", "/admin/orders?view=packed", Truck, "blue"],
  ["awaitingAddress", "Waiting for an address", "/admin/orders?view=address", MapPinLine, "amber"],
  ["returnsToReview", "Return requests to answer", "/admin/returns", ArrowUUpLeft, "amber"],
  ["refundsDue", "Refunds due", "/admin/orders?view=refund", ArrowUUpLeft, "red"],
  ["outOfStock", "Books sold out", "/admin/books?lowStock=true", Warning, "red"],
  ["productsOut", "Products sold out", "/admin/products", Warning, "red"],
  ["emailFailed", "Emails that failed", "/admin/orders?view=email", EnvelopeSimple, "amber"],
];

/* Only cards with work in them are coloured. */
function Attention({ counts }) {
  const total = ATTENTION.reduce((t, [key]) => t + counts[key], 0);
  return (
    <section aria-labelledby="attention">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="attention" className="text-[15px] font-semibold">Needs your attention</h2>
        {total === 0 && <p className="flex items-center gap-1.5 font-medium text-success"><CheckCircle size={18} weight="fill" aria-hidden="true" /> You're all caught up</p>}
      </div>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {ATTENTION.map(([key, label, to, Icon, tone]) => (
          <li key={key}>
            <Link to={to} className={`card group flex h-full flex-col gap-3 p-4 transition-colors hover:!border-primary ${counts[key] ? "" : "opacity-70"}`}>
              <span className="flex items-center justify-between">
                <IconTile Icon={Icon} tone={counts[key] ? tone : "gray"} />
                <ArrowRight size={16} weight="bold" className="text-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
              <span>
                <span className="num block text-2xl font-bold">{counts[key]}</span>
                <span className="block text-[13px] text-muted">{label}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {counts.lowStock > 0 && <p className="mt-2 text-[13px] text-muted">{counts.lowStock} more book{counts.lowStock > 1 ? "s are" : " is"} running low. <Link className="link" to="/admin/books?lowStock=true">See stock</Link></p>}
      {counts.productsLow > 0 && <p className="mt-2 text-[13px] text-muted">{counts.productsLow} product{counts.productsLow > 1 ? "s are" : " is"} running low. <Link className="link" to="/admin/products">See stock</Link></p>}
    </section>
  );
}

function Change({ figure, days }) {
  const { value, previous } = figure;
  if (!previous) return <span>{value ? `Nothing in the ${days} days before` : `No change from the ${days} days before`}</span>;
  const percent = Math.round(((value - previous) / previous) * 100);
  const Icon = percent >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span data-tone={percent > 0 ? "green" : percent < 0 ? "red" : "gray"} className="num inline-flex items-center gap-0.5 rounded-full px-1.5 text-xs font-bold leading-5"><Icon size={12} weight="bold" aria-hidden="true" />{percent > 0 ? "+" : ""}{percent}%</span>
      than the {days} days before
    </span>
  );
}

function Revenue({ data }) {
  const [table, setTable] = useState(false);
  const points = data.series.map((d) => ({
    key: d.day, value: d.revenuePaise, name: dayLabel(d.day, { weekday: "short", day: "numeric", month: "short" }),
    tick: dayLabel(d.day, { day: "numeric", month: "short" }), note: `${d.orders} order${d.orders === 1 ? "" : "s"}`,
  }));
  const total = data.figures.revenuePaise.value;
  const printed = total ? Math.round((data.printedPaise / total) * 100) : 0;
  return (
    <Panel icon={ChartBar} title="Revenue by day" text="Money paid, less completed refunds"
      actions={<Button type="button" variant="outline" size="sm" aria-pressed={table} onClick={() => setTable(!table)}>{table ? "Show chart" : "Show table"}</Button>}>
      {total === 0 ? <Empty icon={ChartBar} title="No sales in this period" text="Paid orders appear here as they come in." />
        : table ? (
          <div className="max-h-72 overflow-auto rounded-lg border border-line">
            <table className="table">
              <thead><tr><th>Day</th><th className="!text-right">Orders</th><th className="!text-right">Revenue</th></tr></thead>
              <tbody>{[...points].reverse().map((p) => <tr key={p.key}><td data-label="Day">{p.name}</td><td data-label="Orders" className="num text-right">{p.note.split(" ")[0]}</td><td data-label="Revenue" className="num text-right font-semibold">{rupees(p.value)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <div className="pt-10"><BarChart label="Revenue by day" data={points} format={rupees} axisFormat={axisMoney} /></div>}
      {total > 0 && (
        <p className="num mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3 text-muted">
          <span>Printed books <strong className="text-ink">{rupees(data.printedPaise)}</strong> ({printed}%)</span>
          <span>Download orders <strong className="text-ink">{rupees(total - data.printedPaise)}</strong> ({100 - printed}%)</span>
        </p>
      )}
    </Panel>
  );
}

const BestSellers = ({ books }) => {
  const most = Math.max(1, ...books.map((b) => b.units));
  return (
    <Panel icon={Trophy} title="Best sellers" text="By copies sold">
      {books.length === 0 ? <Empty icon={Trophy} title="Nothing sold yet" /> : (
        <ol className="space-y-4">
          {books.map((b) => (
            <li key={b.bookId} className="flex items-center gap-3">
              <Thumb cover={b.cover} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="flex justify-between gap-3"><Link to={b.kind === "bundle" ? "/admin/bundles" : `/admin/${b.kind === "product" ? "products" : "books"}/${b.bookId}`} className="truncate font-semibold hover:text-primary">{b.title}</Link><span className="num shrink-0 font-semibold">{b.units} sold</span></p>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-primary" style={{ width: `${(b.units / most) * 100}%` }} /></span>
                <p className="num mt-1 text-xs text-muted">{rupees(b.revenuePaise)} before coupons</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
};

function Recent({ orders }) {
  const row = useRowLink();
  return (
    <Panel icon={Receipt} title="Recent orders" text="The latest paid orders" flush actions={<Button to="/admin/orders" variant="outline" size="sm">All orders</Button>}>
      {orders.length === 0 ? <Empty icon={ShoppingBag} title="No paid orders yet" /> : (
        <div className="overflow-x-auto border-t border-line">
          <table className="table">
            <thead><tr><th>Order</th><th>Buyer</th><th>State</th><th className="!text-right">Total</th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.orderId} {...row(`/admin/orders/${o.orderId}`)}>
                  <td data-label="Order"><span className="flex items-center gap-3 text-left"><Thumb cover={o.cover} size="sm" /><span className="min-w-0"><Link to={`/admin/orders/${o.orderId}`} className="block max-w-56 truncate font-semibold">{o.title}</Link><span className="block text-xs text-muted">{dateTime(o.paidAt)}</span></span></span></td>
                  <td data-label="Buyer">{o.name}</td>
                  <td data-label="State"><span className="inline-flex flex-wrap gap-1">{o.delivery ? <Badge tone={DELIVERY[o.delivery][1]}>{DELIVERY[o.delivery][0]}</Badge> : <Badge tone="green">Paid</Badge>}{o.mode === "test" && <Badge tone="purple">Test</Badge>}</span></td>
                  <td data-label="Total" className="num text-right font-semibold">{o.amountPaise ? rupees(o.amountPaise) : "Free"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

const Reviews = ({ reviews }) => (
  <Panel icon={ChatCircleText} title="Latest reviews" actions={<Button to="/admin/reviews" variant="outline" size="sm">All reviews</Button>}>
    {reviews.length === 0 ? <Empty icon={ChatCircleText} title="No reviews yet" /> : (
      <ul className="space-y-4">
        {reviews.map((r) => (
          <li key={r.id} className="flex gap-3">
            <Avatar name={r.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2"><strong>{r.name}</strong><Stars value={r.rating} size={13} />{r.hidden && <Badge tone="red">Hidden</Badge>}</p>
              <p className="truncate text-[13px] text-muted">{r.bookId ? <Link className="hover:text-primary" to={`/admin/reviews?book=${r.bookId}`}>{r.book}</Link> : r.book}</p>
              {r.comment && <p className="line-clamp-2 break-words">{r.comment}</p>}
            </div>
          </li>
        ))}
      </ul>
    )}
  </Panel>
);

const Segmented = ({ label, value, onChange, options }) => (
  <div role="group" aria-label={label} className="inline-flex rounded-lg border border-field-line bg-surface p-0.5 shadow-sm">
    {options.map(([id, text]) => (
      <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`h-8 rounded-md px-3 text-[13px] font-semibold ${value === id ? "bg-sky-soft text-primary" : "text-muted hover:text-ink"}`}>{text}</button>
    ))}
  </div>
);

export default function DashboardPage() {
  const { user } = useAuth();
  const [days, setDays] = useState("30");
  const [mode, setMode] = useState("live");
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const request = useRef(0);
  const chosen = useRef(false); // the admin picked live or test themselves

  const load = useCallback(() => {
    const mine = ++request.current;
    setFailure(null);
    adminApi.dashboard({ days, mode }).then((r) => {
      if (mine !== request.current) return;
      // A store that has only taken test payments opens on those, clearly labelled.
      if (!chosen.current && mode === "live" && !r.hasLive && r.hasTest) { chosen.current = true; setMode("test"); return; }
      setData(r);
    }, (e) => mine === request.current && setFailure(e));
  }, [days, mode]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { document.title = `Dashboard | ${PRODUCT.name} admin`; }, []);

  const stale = data && (String(data.days) !== days || data.mode !== mode);

  return (
    <div className="space-y-6">
      <PageHeader title={`${greeting()}, ${String(user?.name || "").split(" ")[0]}`} text={new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        actions={<>
          <Segmented label="Period" value={days} onChange={setDays} options={[["7", "7 days"], ["30", "30 days"], ["90", "90 days"]]} />
          <Segmented label="Payments counted" value={mode} onChange={(m) => { chosen.current = true; setMode(m); }} options={[["live", "Live"], ["test", "Test"]]} />
        </>} />

      {failure && <div className="space-y-2"><ErrorNote error={failure} /><Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button></div>}
      {!data && !failure && (
        <div role="status" className="space-y-6">
          <span className="sr-only">Loading the dashboard</span>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-32 !rounded-xl" />)}</div>
          <Skeleton className="h-80 !rounded-xl" />
        </div>
      )}

      {data && (
        <div className={`space-y-6 transition-opacity ${stale ? "opacity-60" : ""}`} aria-busy={stale || undefined}>
          <Attention counts={data.attention} />
          {data.mode === "test" && <p data-tone="purple" className="rounded-xl px-4 py-2.5 font-semibold">Showing test payments. None of this is real money.</p>}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon={CurrencyInr} iconTone="green" label="Revenue" value={rupees(data.figures.revenuePaise.value)} hint={<Change figure={data.figures.revenuePaise} days={data.days} />} />
            <Stat icon={ShoppingBag} label="Paid orders" value={data.figures.orders.value.toLocaleString("en-IN")} hint={<Change figure={data.figures.orders} days={data.days} />} />
            <Stat icon={Receipt} iconTone="blue" label="Average order" value={rupees(data.figures.averagePaise.value)} hint={<Change figure={data.figures.averagePaise} days={data.days} />} />
            <Stat icon={UserPlus} iconTone="purple" label="New accounts" value={data.figures.newUsers.value.toLocaleString("en-IN")} hint={<Change figure={data.figures.newUsers} days={data.days} />} />
          </div>
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Revenue data={data} />
            <BestSellers books={data.bestSellers} />
          </div>
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Recent orders={data.recentOrders} />
            <Reviews reviews={data.latestReviews} />
          </div>
        </div>
      )}
    </div>
  );
}
