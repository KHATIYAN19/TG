import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChatCircleText, CurrencyInr, DeviceMobile, IdentificationCard, PencilSimple, Receipt, ShoppingBag, SignOut } from "@phosphor-icons/react";

import Stars from "../../components/store/Stars.jsx";
import { buyerNameError } from "../../config/buyer.js";
import { DIAL_COUNTRIES } from "../../config/dialCodes.js";
import { PRODUCT } from "../../config/product.js";
import { emailError, onlyErrors } from "../../config/validation.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { ConfirmDialog, ErrorNote } from "../components/dialogs.jsx";
import { Select, Switch, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import { DELIVERY, REFUND, amount, KindBadge, ModeBadge } from "../orders/status.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { Avatar, Badge, date, dateTime, Empty, Facts, PageHeader, Panel, Spinner, Stat, Tabs, Toast, useRowLink } from "../ui/index.jsx";
import { UserBadges } from "../users/parts.jsx";

const DIALS = [...new Set(DIAL_COUNTRIES.map((c) => c.dial))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

function EditUser({ user, onSaved, onClose }) {
  const [form, setForm] = useState({
    name: user.name, email: user.email, countryCode: user.countryCode || "+91", mobile: user.mobile || "",
    role: user.role, status: user.status, emailVerified: Boolean(user.emailVerifiedAt),
  });
  const { busy, errors, failure, run } = useSubmit();
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  const emailChanged = form.email.trim().toLowerCase() !== user.email;
  const locked = user.isSelf;

  const submit = (event) => {
    event.preventDefault();
    const now = { ...form, name: form.name.trim(), email: form.email.trim().toLowerCase() };
    const before = { name: user.name, email: user.email, countryCode: user.countryCode || "+91", mobile: user.mobile || "", role: user.role, status: user.status, emailVerified: Boolean(user.emailVerifiedAt) };
    // A new email starts unverified unless the admin says otherwise.
    const body = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== before[k] || (emailChanged && k === "emailVerified")));
    if (!Object.keys(body).length) { onClose(); return; }
    run(async () => { onSaved(await adminApi.updateUser(user.id, body)); onClose(); },
      onlyErrors({ name: "name" in body ? buyerNameError(now.name) : "", email: "email" in body ? emailError(now.email) : "" }));
  };

  return (
    <Modal drawer title="Edit user" text={user.email} onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-3">
        <TextField label="Name" maxLength={80} value={form.name} onChange={set("name")} error={errors.name} />
        <TextField label="Email" type="email" autoCapitalize="none" readOnly={locked} value={form.email}
          onChange={(v) => setForm((f) => ({ ...f, email: v, emailVerified: v.trim().toLowerCase() === user.email && Boolean(user.emailVerifiedAt) }))} error={errors.email} />
        <div className="grid grid-cols-[7rem_1fr] gap-3">
          <Select label="Code" value={form.countryCode} onChange={set("countryCode")} options={[...new Set([form.countryCode, ...DIALS])].map((d) => [d, d])} error={errors.countryCode} />
          <TextField label="Mobile" optional inputMode="numeric" maxLength={15} value={form.mobile} onChange={(v) => set("mobile")(v.replace(/\D/g, ""))} error={errors.mobile} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {locked ? <p className="text-muted sm:col-span-2">You can't change your own role, status or email.</p> : (
            <>
              <Select label="Role" value={form.role} onChange={set("role")} options={[["normal", "Parent"], ["admin", "Admin (full access)"]]} />
              <Select label="Status" value={form.status} onChange={set("status")} options={[["active", "Active"], ["blocked", "Blocked"]]} />
            </>
          )}
        </div>
        <Switch label="Email verified" hint="Verified accounts see orders made with this email without logging in." disabled={locked} checked={form.emailVerified} onChange={set("emailVerified")} />
        {form.role === "admin" && user.role !== "admin" && <Alert tone="warning">An admin can see every customer, refund money and delete orders. Admins sign in with a password, not Google.</Alert>}
        {emailChanged && <Alert tone="warning">Changing the email removes any Google sign-in link. Mark it verified only if you know this person owns it: they will then see that email's orders. A Google-only account must use “Forgot password” to get in.</Alert>}
        {(emailChanged || form.role !== user.role || form.status !== user.status) && <p className="text-[13px] text-muted">Saving signs this user out on every device.</p>}
        {failure && <ErrorNote error={failure} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          <Button busy={busy}>Save user</Button>
        </div>
      </form>
    </Modal>
  );
}

const orderState = (o) =>
  o.delivery ? DELIVERY[o.delivery] : o.cancelled ? ["Cancelled", "red"] : o.status === "paid" ? ["Paid", "green"] : o.status === "failed" ? ["Failed", "red"] : ["Unpaid", "amber"];

function Orders({ orders }) {
  const row = useRowLink();
  if (!orders.length) return <Empty icon={Receipt} title="No orders yet" text="Orders made with this account or its email show here." />;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead><tr><th>Order</th><th>Items</th><th className="!text-right">Total</th><th>State</th></tr></thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.orderId} {...row(`/admin/orders/${o.orderId}`)}>
              <td data-label="Order"><span><Link to={`/admin/orders/${o.orderId}`} className="link break-all">{o.orderId}</Link><span className="block text-xs text-muted">{date(o.createdAt)}{!o.linked && " · made without logging in"}</span></span></td>
              <td data-label="Items"><span><span className="block">{o.title}{o.kind === "physical" ? ` × ${o.quantity}` : ""}</span><KindBadge kind={o.kind} /></span></td>
              <td data-label="Total" className="text-right font-semibold tabular-nums">{amount(o.amountPaise)}</td>
              <td data-label="State"><span className="flex flex-wrap justify-end gap-1 md:justify-start"><Badge tone={orderState(o)[1]}>{orderState(o)[0]}</Badge>{o.refund && <Badge tone={REFUND[o.refund][1]}>{REFUND[o.refund][0]}</Badge>}<ModeBadge mode={o.mode} /></span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function UserPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState("");
  const [tab, setTab] = useState("orders");

  const load = useCallback(() => adminApi.user(id).then((r) => { setData(r); setFailure(null); }, setFailure), [id]);
  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => { if (data) document.title = `${data.user.name} | ${PRODUCT.name} admin`; }, [data]);

  const saved = (r) => { setData(r); setNotice(r.message); };

  if (!data) {
    return failure
      ? <div className="mx-auto max-w-md space-y-3 py-10"><ErrorNote error={failure} /><Button to="/admin/users" variant="outline" block>Back to users</Button></div>
      : <Spinner full label="Loading the user" />;
  }
  const { user, stats, orders, reviews, sessions } = data;

  return (
    <div className="space-y-5">
      <PageHeader back="/admin/users" backLabel="All users" title="User profile" />

      <section aria-label="Profile" className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <Avatar name={user.name} size="lg" />
          <div className="min-w-0">
            <h2 className="break-words text-xl font-bold leading-7">{user.name}</h2>
            <p className="break-all text-muted">{user.email}</p>
            <div className="mt-2 flex flex-wrap gap-1.5"><UserBadges user={user} /></div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!user.isSelf && sessions.length > 0 && <Button type="button" variant="outline" onClick={() => setDialog("signout")}><SignOut size={16} aria-hidden="true" /> Sign out everywhere</Button>}
          <Button type="button" onClick={() => setDialog("edit")}><PencilSimple size={16} aria-hidden="true" /> Edit user</Button>
        </div>
      </section>

      <Toast message={notice} onClose={() => setNotice("")} />
      {failure && <ErrorNote error={failure} />}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat icon={Receipt} label="Orders" value={stats.orders} />
        <Stat icon={ShoppingBag} iconTone="blue" label="Paid orders" value={stats.paidOrders} />
        <Stat icon={CurrencyInr} iconTone="green" label="Total spent" value={rupees(stats.spentPaise)} hint="After refunds, test payments left out" />
        <Stat icon={ChatCircleText} iconTone="purple" label="Reviews" value={reviews.length} />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <Tabs label="User records" value={tab} onChange={setTab} items={[["orders", "Orders", orders.length], ["reviews", "Reviews", reviews.length], ["devices", "Signed-in devices", sessions.length]]} />
          {tab === "orders" && <Orders orders={orders} />}
          {tab === "reviews" && (reviews.length ? (
            <ul className="divide-y divide-line">
              {reviews.map((r) => (
                <li key={r.id} className="px-4 py-3">
                  <p className="flex flex-wrap items-center gap-2"><Stars value={r.rating} size={15} /><strong>{r.book}</strong>{r.hidden && <Badge tone="red">Hidden</Badge>}<span className="ml-auto text-xs text-muted">{date(r.date)}</span></p>
                  {r.comment && <p className="mt-1 whitespace-pre-line break-words">{r.comment}</p>}
                </li>
              ))}
            </ul>
          ) : <Empty icon={ChatCircleText} title="No reviews yet" />)}
          {tab === "devices" && (sessions.length ? (
            <ul className="divide-y divide-line">
              {sessions.map((s) => (
                <li key={`${s.createdAt}${s.lastActiveAt}`} className="flex flex-wrap justify-between gap-2 px-4 py-3">
                  <span><strong>{[s.browser, s.os].filter(Boolean).join(" on ") || "Unknown device"}</strong><span className="block text-xs text-muted">{s.ip || "No IP recorded"}</span></span>
                  <span className="text-muted">Last used {dateTime(s.lastActiveAt)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty icon={DeviceMobile} title="Not signed in anywhere" />)}
        </section>

        <Panel icon={IdentificationCard} title="Account details">
          <Facts rows={[
            ["Mobile", user.mobile ? `${user.countryCode || ""} ${user.mobile}` : "Not given"],
            ["Role", user.role === "admin" ? "Admin" : "Parent"],
            ["Email", user.emailVerifiedAt ? `Verified ${date(user.emailVerifiedAt)}` : "Not verified"],
            ["Sign-in", [user.hasPassword && "Password", user.googleLinked && "Google"].filter(Boolean).join(" and ") || "—"],
            ["Last sign-in", dateTime(user.lastLoginAt)],
            ["Joined", dateTime(user.createdAt)],
          ]} />
        </Panel>
      </div>

      {dialog === "edit" && <EditUser user={user} onSaved={saved} onClose={() => setDialog("")} />}
      {dialog === "signout" && <ConfirmDialog title="Sign out everywhere?" text={`${user.name} will need to sign in again on every device.`} confirmLabel="Sign out" onClose={() => setDialog("")} onConfirm={async () => saved(await adminApi.signOutUser(user.id))} />}
    </div>
  );
}
