import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Button, Card, Field, Spinner, Toggle, cx, inputClass } from "../arena/ui";
import { rupees } from "../caseFiles/content";
import { offerTitle, quote } from "../caseFiles/pricing";
import { useConfirm } from "./caseAdmin/ui.jsx";

const MUTED = "text-stone-500";
const toPaise = (value) => Math.round((Number(value) || 0) * 100);

/* The price of a case and the "buy more" offer, with a live example of what buyers will pay. */
export default function AdminCaseOffer() {
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const ask = useConfirm();

  const fill = (s) =>
    setForm({
      price: String(s.defaultPricePaise / 100),
      enabled: s.offer.enabled,
      size: String(s.offer.size),
      type: s.offer.type,
      amount: String(s.offer.amountPaise / 100),
      repeat: s.offer.repeat,
    });

  const load = useCallback(() => {
    setError("");
    return api.get("/settings").then(({ data }) => fill(data.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <Card className="p-6 text-center">
        <p className="mb-3 text-sm text-rose-700">{error}</p>
        <Button variant="outline" onClick={load}>Try again</Button>
      </Card>
    );
  }
  if (!form) return <Spinner />;

  const set = (name) => (value) => setForm((f) => ({ ...f, [name]: value }));
  const offer = { enabled: form.enabled, size: Math.trunc(Number(form.size) || 0), type: form.type, amountPaise: toPaise(form.amount), repeat: form.repeat };
  const pricePaise = toPaise(form.price);

  const send = async (what, path, body, message) => {
    setBusy(what);
    try {
      const { data } = await api.put(path, body);
      fill(data.data);
      toast.success(message(data.data));
    } catch (e) {
      toast.error(errMsg(e));
    }
    setBusy("");
  };

  const savePrice = async (applyToAll) => {
    if (applyToAll && !(await ask({ title: `Set every case to ${rupees(pricePaise)}?`, danger: true, confirmLabel: "Change every price", body: <p>Published cases change on the site straight away, and any struck-through regular price is removed.</p> }))) return;
    send(applyToAll ? "all" : "price", "/settings/price", { defaultPricePaise: pricePaise, applyToAll }, (d) =>
      applyToAll ? `Saved. ${d.updated} ${d.updated === 1 ? "case" : "cases"} changed.` : "Saved"
    );
  };

  const examples = offer.size >= 2 && offer.size <= 10 && pricePaise > 0 ? [...new Set([1, offer.size - 1, offer.size, offer.size * 2])].filter((n) => n <= 10) : [];

  return (
    <div className="space-y-4">
      {ask.dialog}
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Price per case</h2>
          <p className={cx("mt-0.5 text-sm", MUTED)}>New cases start at this price. You can still change one case on its own.</p>
        </div>
        <div className="max-w-xs">
          <Field label="Price (₹)" htmlFor="cf-price">
            <input id="cf-price" className={inputClass(false)} type="number" inputMode="decimal" min="1" max="100000" step="0.01" value={form.price} onChange={(e) => set("price")(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy === "price"} disabled={Boolean(busy)} onClick={() => savePrice(false)}>Save price</Button>
          <Button variant="outline" loading={busy === "all"} disabled={Boolean(busy)} onClick={() => savePrice(true)}>Save and set all cases to this</Button>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Buy-more offer</h2>
          <p className={cx("mt-0.5 text-sm", MUTED)}>Shown on the case pages and at checkout. A buyer gets it by putting different cases in one order.</p>
        </div>
        <Toggle checked={form.enabled} onChange={set("enabled")} label="Offer is on" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Cases needed" htmlFor="cf-size">
            <input id="cf-size" className={inputClass(false)} type="number" inputMode="numeric" min="2" max="10" value={form.size} onChange={(e) => set("size")(e.target.value)} />
          </Field>
          <Field label="What they get" htmlFor="cf-type">
            <select id="cf-type" className={inputClass(false)} value={form.type} onChange={(e) => set("type")(e.target.value)}>
              <option value="free">1 case free (the cheapest)</option>
              <option value="amount">A fixed amount off</option>
            </select>
          </Field>
          {form.type === "amount" && (
            <Field label="Amount off (₹)" htmlFor="cf-amount">
              <input id="cf-amount" className={inputClass(false)} type="number" inputMode="decimal" min="1" step="0.01" value={form.amount} onChange={(e) => set("amount")(e.target.value)} />
            </Field>
          )}
        </div>
        <Toggle checked={form.repeat} onChange={set("repeat")} label="Repeat for every group" description="On: twice the cases gets the offer twice. Off: once per order." />

        <div className="rounded-xl bg-stone-50 p-4 text-sm text-stone-800">
          <p className="font-semibold">{offer.enabled ? offerTitle(offer, rupees) : "No offer: buyers pay full price."}</p>
          {examples.length > 0 && (
            <>
              <p className={cx("mt-2 text-xs", MUTED)}>Example if every case costs {rupees(pricePaise)}:</p>
              <ul className="mt-1 space-y-0.5">
                {examples.map((n) => {
                  const q = quote(Array(n).fill(pricePaise), offer);
                  return (
                    <li key={n}>
                      {n} {n === 1 ? "case" : "cases"}: <b>{rupees(q.totalPaise)}</b>
                      {q.discountPaise > 0 && <span className="text-emerald-700"> (saves {rupees(q.discountPaise)})</span>}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
        <Button loading={busy === "offer"} disabled={Boolean(busy)} onClick={() => send("offer", "/settings/offer", offer, () => "Offer saved")}>Save offer</Button>
      </Card>
    </div>
  );
}
