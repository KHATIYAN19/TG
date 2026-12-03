import { useCallback, useEffect, useState } from "react";
import { ArrowsClockwise, ArrowUUpLeft, CreditCard, Database, EnvelopeSimple, Package, ShoppingCart, Storefront } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { humanize, Select, Switch, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import { CancellationSettings, CartSettings, ReturnSettings, cartForm, cartPayload, cartProblems } from "../settings/CartSettings.jsx";
import { Group, Row } from "../settings/layout.jsx";
import StorageSettings from "../settings/StorageSettings.jsx";
import MailServiceSettings from "../settings/MailServiceSettings.jsx";
import ParcelSettings, { parcelForm, parcelPayload, parcelProblems } from "../settings/ParcelSettings.jsx";
import Button from "../ui/Button.jsx";
import { Badge, PageHeader, Spinner } from "../ui/index.jsx";

const toForm = (s) => ({ digitalSalesEnabled: s.digitalSalesEnabled, physicalSalesEnabled: s.physicalSalesEnabled, storage: { ...s.storage }, email: { ...s.email }, ...cartForm(s), ...parcelForm(s) });

const SECTIONS = [["selling", "Selling", Storefront], ["cart", "Cart & delivery", ShoppingCart], ["cancellation", "Cancellation", ArrowUUpLeft], ["returns", "Returns", ArrowsClockwise], ["parcels", "Parcels", Package], ["email", "Email", EnvelopeSimple], ["storage", "File storage", Database], ["payments", "Payments", CreditCard]];

export default function SettingsPage() {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const { busy, errors, failure, run } = useSubmit();

  const load = useCallback(() => {
    setLoadError(null);
    adminApi.settings().then((r) => { setSaved(r.settings); setForm(toForm(r.settings)); }, setLoadError);
  }, []);
  useEffect(() => { document.title = `Settings | ${PRODUCT.name} admin`; load(); }, [load]);

  if (loadError) return <div className="mx-auto max-w-md space-y-3 py-8"><ErrorNote error={loadError} /><Button type="button" block onClick={load}>Try again</Button></div>;
  if (!form) return <Spinner full label="Loading settings" />;

  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(saved));
  const set = (changes) => setForm((f) => ({ ...f, ...changes }));
  const email = (changes) => setForm((f) => ({ ...f, email: { ...f.email, ...changes } }));
  const e = form.email;
  const server = saved.server;

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      const r = await adminApi.saveSettings({
        digitalSalesEnabled: form.digitalSalesEnabled, physicalSalesEnabled: form.physicalSalesEnabled,
        ...(server.storage ? { storage: form.storage } : {}),
        email: { ...e, supportEmail: e.supportEmail.trim() }, ...cartPayload(form), ...parcelPayload(form),
      });
      setSaved(r.settings);
      setForm(toForm(r.settings));
    }, { ...cartProblems(form), ...parcelProblems(form) });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4 pb-20">
      <PageHeader title="Settings" text="How the store sells, emails, stores files and takes payment." />
      {failure && <ErrorNote error={failure} />}

      <div className="grid items-start gap-4 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="lg:sticky lg:top-20">
          <ul className="flex gap-1 overflow-x-auto lg:flex-col">
            {SECTIONS.filter(([id]) => id !== "storage" || server.storage).map(([id, label, Icon]) => (
              <li key={id}>
                <button type="button" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" })} className="flex h-9 w-full items-center gap-2 rounded-md px-3 text-left font-semibold hover:bg-surface-2">
                  <Icon size={16} aria-hidden="true" /> {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="max-w-3xl space-y-4">
          <Group icon={Storefront} id="selling" title="Selling" text="Switching a format off stops new orders. Earlier orders carry on as before.">
            <Row title="Printable books" text="Buyers who already paid can still download.">
              <Switch label="Sell printable books" checked={form.digitalSalesEnabled} onChange={(v) => set({ digitalSalesEnabled: v })} />
            </Row>
            <Row title="Printed books and products" text="Paid orders can still add an address and be sent.">
              <Switch label="Take orders for things we deliver" checked={form.physicalSalesEnabled} onChange={(v) => set({ physicalSalesEnabled: v })} />
            </Row>
          </Group>

          <CartSettings form={form} set={set} errors={errors} />
          <CancellationSettings form={form} set={set} errors={errors} />
          <ReturnSettings form={form} set={set} errors={errors} />
          <ParcelSettings form={form} set={set} errors={errors} />

          <Group icon={EnvelopeSimple} id="email" title="Email" text="Printed orders are always emailed. These settings cover download orders.">
            <Row title="After a download purchase" text="Sent automatically from purchases@thedoodle.in once payment is confirmed. To email an earlier order, open it and press Send email.">
              <Switch label="Send an email after each purchase" checked={e.sendAfterPurchase} onChange={(v) => email({ sendAfterPurchase: v })} />
            </Row>
            <Row title="Attachments" text="An emailed copy can be forwarded, and download limits don't apply to it.">
              <Switch label="Attach a copy of the book" hint="Off = the email only links to the buyer's library." checked={e.attachFiles} onChange={(v) => email({ attachFiles: v })} />
              {e.attachFiles && (
                <Select label="Most attachments in one email" value={String(e.maxAttachmentMb)} onChange={(v) => email({ maxAttachmentMb: Number(v) })} error={errors["email.maxAttachmentMb"]}
                  options={[...new Set([3, 5, 7, 10, 15, 20, e.maxAttachmentMb])].sort((a, b) => a - b).map((n) => [String(n), `${n} MB`])}
                  hint="Each order gets one email. As many files as fit are attached; every file, of any size, is on the download page the email links to. Many inboxes refuse more than 15 to 20 MB." />
              )}
            </Row>
            <Row title="Support address" text="Buyers' replies go here.">
              <TextField label="Support email" optional type="email" inputMode="email" autoCapitalize="none" value={e.supportEmail} onChange={(v) => email({ supportEmail: v })} error={errors["email.supportEmail"]} />
            </Row>
            <MailServiceSettings email={e} setEmail={email} saved={saved} mail={server.mail} logging={server.logging} error={errors["email.provider"]} />
            <Row title="Delivery of email">
              <p>Email queue (Amazon SQS): <Badge tone={server.emailQueue ? "green" : "amber"}>{server.emailQueue ? "Set up" : "Not set up: sent directly"}</Badge></p>
            </Row>
          </Group>

          {server.storage && <StorageSettings form={form} set={set} saved={saved} options={server.storage} error={errors["storage.provider"]} />}

          <Group icon={CreditCard} id="payments" title="Payments" text="Set in the server's environment. Keys are never shown here, so they can't be changed from this page.">
            {server.gateways.map((g) => (
              <Row key={g.id} title={humanize(g.id)}>
                <p className="flex flex-wrap gap-2">
                  {g.configured ? <Badge tone={g.mode === "live" ? "green" : "purple"}>{g.mode === "live" ? "Live: real money" : "Test mode"}</Badge> : <Badge tone="red">No keys</Badge>}
                  {server.gateway === g.id && <Badge tone="blue">Server default</Badge>}
                </p>
              </Row>
            ))}
            <Row title="Which one the website uses"><p className="text-muted">The website may ask for either gateway (VITE_PAYMENT_GATEWAY).</p></Row>
          </Group>
        </div>
      </div>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface lg:left-[15.5rem]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <p role="status" className="font-medium text-muted">{dirty ? "You have unsaved changes." : "All changes saved."}</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={!dirty || busy} onClick={() => setForm(toForm(saved))}>Discard</Button>
            <Button busy={busy} disabled={!dirty}>Save settings</Button>
          </div>
        </div>
      </div>
    </form>
  );
}
