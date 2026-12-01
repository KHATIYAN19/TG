/* One bundle: its kind (a printed set or a printable one), the books in it, one price, and how it shows in the shop. */
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowSquareOut, BookOpen, Books, CurrencyInr, Image, Printer, Storefront, TextAlignLeft } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees, toPaise, toRupeeText } from "../../lib/money.js";
import { useCatalogMeta } from "../AdminLayout.jsx";
import { StatusPill } from "../components/Badges.jsx";
import { BookPicker, ChosenBooks, KIND_NAME, cannotJoin } from "../components/BundleBooks.jsx";
import { ErrorNote } from "../components/dialogs.jsx";
import { Card, Grid, MoneyField, NumberField, Switch, TagInput, TextArea, TextField } from "../components/fields.jsx";
import { ImageSlot } from "../components/uploads.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { Facts, PageHeader, Spinner } from "../ui/index.jsx";

const MAX_BOOKS = 20;

/* <input type="datetime-local"> works in the admin's own time; the server keeps the exact moment. */
const toLocal = (iso) => (iso ? new Date(new Date(iso) - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (value) => (value ? new Date(value).toISOString() : null);

const EMPTY = {
  kind: "physical", title: "", subtitle: "", description: "", highlights: [], books: [], price: "", sku: "", maxPerOrder: "3", freeShipping: false,
  badge: "", isFeatured: false, position: "", startsAt: "", endsAt: "", cover: null, metaTitle: "", metaDescription: "", internalNotes: "",
};

const toForm = (b) => {
  const kind = !b.formats.physical.enabled && b.formats.digital.enabled ? "digital" : "physical";
  return {
    kind, title: b.title, subtitle: b.subtitle || "", description: b.description || "", highlights: b.highlights || [], books: b.books,
    price: toRupeeText(b.formats[kind].pricePaise), sku: b.formats.physical.sku || "", maxPerOrder: String(b.formats.physical.maxPerOrder || 3),
    freeShipping: Boolean(b.formats.physical.freeShipping), badge: b.merchandising.badge || "", isFeatured: Boolean(b.merchandising.isFeatured),
    position: b.merchandising.position && b.merchandising.position !== 9999 ? String(b.merchandising.position) : "",
    startsAt: toLocal(b.offer?.startsAt), endsAt: toLocal(b.offer?.endsAt),
    cover: b.media.cover ? { ...b.media.cover, alt: b.media.cover.alt || "", fileName: b.media.cover.fileName || "" } : null,
    metaTitle: b.seo?.metaTitle || "", metaDescription: b.seo?.metaDescription || "", internalNotes: b.internalNotes || "",
  };
};

const toBody = (f, pricePaise) => ({
  title: f.title.trim(), subtitle: f.subtitle.trim(), description: f.description.trim(), highlights: f.highlights, books: f.books.map((b) => b.id),
  media: { cover: f.cover ? { key: f.cover.key, fileName: f.cover.fileName, alt: f.cover.alt } : null },
  // The other kind is switched off; what was set for it is kept in case the admin switches back.
  formats: f.kind === "physical"
    ? { physical: { enabled: true, pricePaise, sku: f.sku.trim().toUpperCase() || null, maxPerOrder: Number(f.maxPerOrder), freeShipping: f.freeShipping }, digital: { enabled: false } }
    : { physical: { enabled: false }, digital: { enabled: true, pricePaise } },
  offer: { startsAt: fromLocal(f.startsAt), endsAt: fromLocal(f.endsAt) },
  merchandising: { badge: f.badge.trim(), isFeatured: f.isFeatured, position: Number(f.position) || 9999 },
  seo: { metaTitle: f.metaTitle.trim(), metaDescription: f.metaDescription.trim() },
  internalNotes: f.internalNotes.trim(),
});

/* Both kinds, side by side. */
function KindChoice({ value, onChange }) {
  const options = [
    ["physical", BookOpen, "Printed set", "Real books, sent in one parcel. Added to the cart."],
    ["digital", Printer, "Printable set", "PDF downloads of every book. Bought with one payment."],
  ];
  return (
    <div role="radiogroup" aria-label="Kind of bundle" className="grid gap-3 sm:grid-cols-2">
      {options.map(([id, Icon, label, hint]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}
          className={`flex gap-3 rounded-xl border-2 p-4 text-left ${value === id ? "border-primary bg-sky-soft" : "border-line hover:border-primary"}`}>
          <Icon size={28} weight="duotone" className="shrink-0 text-primary" aria-hidden="true" />
          <span><span className="block text-[15px] font-semibold">{label}</span><span className="block text-[13px] text-muted">{hint}</span></span>
        </button>
      ))}
    </div>
  );
}

/* What the books cost one by one, worked out as the admin picks them. */
function figures(books, kind) {
  const usable = books.filter((b) => !cannotJoin(b, kind));
  const sum = (pick) => usable.reduce((t, b) => t + pick(b[kind]), 0);
  const counted = kind === "physical" ? usable.filter((b) => !["not_tracked", "backorder"].includes(b.physical.stockState)) : [];
  return {
    separate: sum((d) => d.pricePaise),
    mrp: sum((d) => Math.max(d.mrpPaise || 0, d.pricePaise)),
    // The book with the fewest copies decides how many sets there are.
    scarcest: counted.length ? counted.reduce((a, b) => (b.physical.stock < a.physical.stock ? b : a)) : null,
  };
}

function Editor({ bundle, onSaved }) {
  const meta = useCatalogMeta();
  const navigate = useNavigate();
  const { state: arrived } = useLocation(); // why publishing failed right after the first save
  const [form, setForm] = useState(bundle ? toForm(bundle) : EMPTY);
  const [clean, setClean] = useState(true);
  const { busy, errors, failure, run } = useSubmit();
  const set = (field) => (value) => {
    setClean(false);
    setForm((f) => ({ ...f, [field]: typeof value === "function" ? value(f[field]) : value }));
  };

  useEffect(() => {
    if (clean) return undefined;
    const warn = (e) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [clean]);

  const { kind } = form;
  const { separate, mrp, scarcest } = figures(form.books, kind);
  const pricePaise = toPaise(form.price);
  const saving = pricePaise > 0 && separate > 0 ? separate - pricePaise : 0;
  const published = bundle?.status === "published";

  const switchKind = (next) => {
    if (next === kind) return;
    // Each kind keeps its own price.
    setClean(false);
    setForm((f) => ({ ...f, kind: next, price: toRupeeText(bundle?.formats[next].pricePaise) }));
  };

  const save = (publish) => {
    const whole = (v, low, high) => /^\d+$/.test(v) && Number(v) >= low && Number(v) <= high;
    run(async () => {
      const body = toBody(form, pricePaise);
      let saved = bundle
        ? (await adminApi.updateBundle(bundle.id, { ...body, version: bundle.version })).bundle
        : (await adminApi.createBundle(body)).bundle;
      let refused = null;
      if (publish && saved.status !== "published") {
        try {
          saved = (await adminApi.bundleAction(saved.id, "publish")).bundle;
        } catch (error) {
          refused = error;
        }
      }
      setClean(true);
      // A new bundle gets its own address, so trying again updates it instead of making another.
      if (!bundle) {
        navigate(`/admin/bundles/${saved.id}`, { replace: true, state: refused ? { failure: { message: `Saved as a draft. ${refused.message}`, issues: refused.issues } } : null });
        return;
      }
      onSaved(saved);
      setForm(toForm(saved));
      if (refused) throw refused;
    }, {
      ...(form.title.trim().length >= 2 ? {} : { title: "Add a title" }),
      ...(pricePaise === null ? { price: "Enter a valid price" } : {}),
      ...(form.books.length || !publish ? {} : { books: "Choose at least 2 books" }),
      ...(kind === "digital" || whole(form.maxPerOrder, 1, 100) ? {} : { maxPerOrder: "A whole number from 1 to 100" }),
      ...(form.position === "" || whole(form.position, 1, 9999) ? {} : { position: "A whole number from 1 to 9999" }),
      ...(form.startsAt && form.endsAt && form.startsAt >= form.endsAt ? { "offer.endsAt": "The offer must end after it starts" } : {}),
    });
  };

  const shownFailure = failure || (clean ? arrived?.failure : null);
  const priceError = errors.price || errors[`formats.${kind}.pricePaise`];

  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); save(false); }}>
      <PageHeader
        back="/admin/bundles" backLabel="Bundles" title={bundle ? bundle.title : "New bundle"}
        badges={bundle && <StatusPill status={bundle.status} />}
        actions={published && <a href={`/bundles/${bundle.slug}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-field-line bg-surface px-4 text-sm font-semibold shadow-sm hover:bg-surface-2"><ArrowSquareOut size={16} aria-hidden="true" /> View in shop</a>}
      />

      {published && bundle.publishIssues.length > 0 && (
        <ErrorNote error={{ message: "This live bundle needs attention.", issues: bundle.publishIssues }} />
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          <Card title="Kind of bundle" text="All books in a bundle are sold the same way." icon={Books}>
            <KindChoice value={kind} onChange={switchKind} />
            {errors.formats && <p className="text-sm font-bold text-danger">{errors.formats}</p>}
          </Card>

          <Card title={`Books in this bundle (${form.books.length})`} text="At least 2. Shoppers see them in this order." icon={BookOpen}>
            <ChosenBooks books={form.books} kind={kind} onChange={set("books")} />
            {(errors.books || errors[`formats.${kind}.enabled`]) && <p className="text-sm font-bold text-danger">{errors.books || errors[`formats.${kind}.enabled`]}</p>}
            <h3 className="border-t border-line pt-4 text-[15px] font-semibold">Add books</h3>
            <BookPicker chosen={form.books} kind={kind} max={MAX_BOOKS}
              onAdd={(book) => set("books")((list) => (list.some((b) => b.id === book.id) ? list : [...list, book]))}
              onRemove={(id) => set("books")((list) => list.filter((b) => b.id !== id))} />
          </Card>

          <Card title="What shoppers read" icon={TextAlignLeft}>
            <TextField label="Title" maxLength={160} value={form.title} onChange={set("title")} error={errors.title} />
            <TextField label="Subtitle" optional maxLength={200} value={form.subtitle} onChange={set("subtitle")} />
            <TextArea label="Description" rows={5} max={10000} value={form.description} onChange={set("description")} error={errors.description} hint="At least 30 characters to publish." />
            <TagInput label="Highlights" values={form.highlights} onChange={set("highlights")} commas={false} max={12} hint="Short points, one at a time. Press Enter to add each." />
          </Card>

          <Card title="Picture" icon={Image}>
            <ImageSlot label="Bundle cover" hint="Needed to publish. JPG, PNG or WebP." value={form.cover} onChange={set("cover")} rules={meta.uploads} error={errors["media.cover"]} />
          </Card>

          <Card title="In the shop" text="Published bundles also show on the page of every book in them." icon={Storefront}>
            <Switch label="Featured" hint="Featured bundles are listed first." checked={form.isFeatured} onChange={set("isFeatured")} />
            <Grid>
              <TextField label="Badge" optional maxLength={30} placeholder="e.g. Best value" value={form.badge} onChange={set("badge")} />
              <NumberField label="Position" optional value={form.position} onChange={set("position")} error={errors.position} hint="1 shows first." />
              <TextField label="Offer starts" optional type="datetime-local" value={form.startsAt} onChange={set("startsAt")} hint="Empty = as soon as published." />
              <TextField label="Offer ends" optional type="datetime-local" value={form.endsAt} onChange={set("endsAt")} error={errors["offer.endsAt"]} hint="Empty = no end." />
            </Grid>
            <TextField label="Search title" optional maxLength={70} value={form.metaTitle} onChange={set("metaTitle")} error={errors["seo.metaTitle"]} />
            <TextArea label="Search description" max={170} value={form.metaDescription} onChange={set("metaDescription")} error={errors["seo.metaDescription"]} />
            <TextArea label="Private notes (never shown to shoppers)" max={2000} value={form.internalNotes} onChange={set("internalNotes")} />
          </Card>
        </div>

        <div className="space-y-5 xl:sticky xl:top-20">
          <Card title="Price" icon={CurrencyInr}>
            <Facts rows={[
              ["Bought one by one", separate ? rupees(separate) : "—"],
              ["Total MRP", mrp ? rupees(mrp) : null],
              ["Shopper saves", saving > 0 && <span className="text-success">{rupees(saving)} ({Math.round((saving * 100) / separate)}%)</span>],
              ["Sets in stock", kind === "physical" && form.books.length > 0 && (scarcest ? `${scarcest.physical.stock} (limited by “${scarcest.title}”)` : "No limit")],
            ]} />
            <MoneyField label={`${KIND_NAME[kind] === "printed" ? "Printed" : "Printable"} set price`} value={form.price} onChange={set("price")} error={priceError} />
            {separate > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] text-muted">Quick discount:</span>
                {[10, 15, 20, 25].map((off) => (
                  <Button key={off} type="button" size="sm" variant="outline" onClick={() => set("price")(toRupeeText(Math.floor((separate * (100 - off)) / 10000) * 100))}>{off}% off</Button>
                ))}
              </div>
            )}
            {saving < 0 && <p role="alert" className="text-[13px] font-semibold text-danger">This costs more than buying the books one by one, so it can't be published.</p>}

            {kind === "physical" ? (
              <>
                <div className="space-y-2">
                  <TextField label="SKU (your stock code, needed to publish)" autoCapitalize="characters" maxLength={40} value={form.sku} onChange={(v) => set("sku")(v.toUpperCase())} error={errors.sku || errors["formats.physical.sku"]} />
                  {!form.sku && <Button type="button" size="sm" variant="ghost" onClick={() => set("sku")(`SET-${Date.now().toString(36).toUpperCase()}`)}>Make one for me</Button>}
                </div>
                <NumberField label="Most sets one buyer can order" value={form.maxPerOrder} onChange={set("maxPerOrder")} error={errors.maxPerOrder} />
                <Switch label="Ships free" hint="The cart is delivery-free when everything in it ships free." checked={form.freeShipping} onChange={set("freeShipping")} />
                <p className="text-[13px] text-muted">Cancellation fees and refund or replacement days follow the books: a set offers only what every book offers, within the shortest time. It is cancelled or returned whole.</p>
              </>
            ) : (
              <p className="text-[13px] text-muted">Buyers download every book's files right after paying. Download limits and access days follow each book. Printable books can't be cancelled, returned or refunded.</p>
            )}
          </Card>

          <div className="card space-y-3 p-4">
            {shownFailure && <ErrorNote error={shownFailure} />}
            {Object.keys(errors).length > 0 && !shownFailure && <p role="alert" className="text-sm font-bold text-danger">Check the fields marked in red.</p>}
            <div className="grid grid-cols-2 gap-3">
              <Button type="submit" variant={published ? "primary" : "outline"} className={published ? "col-span-2" : ""} busy={busy}>{published ? "Save changes" : "Save draft"}</Button>
              {!published && bundle?.status !== "archived" && <Button type="button" busy={busy} onClick={() => save(true)}>Save and publish</Button>}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

export default function BundleEditorPage() {
  const { id } = useParams();
  const [state, setState] = useState({ loading: Boolean(id) });
  useEffect(() => { document.title = `${id ? "Edit bundle" : "New bundle"} | ${PRODUCT.name} admin`; }, [id]);

  const load = useCallback(() => {
    if (!id) return;
    setState({ loading: true });
    adminApi.bundle(id).then((r) => setState({ bundle: r.bundle }), (error) => setState({ error }));
  }, [id]);
  useEffect(load, [load]);

  if (state.loading) return <Spinner full label="Loading the bundle" />;
  if (state.error) return <div className="space-y-3"><ErrorNote error={state.error} /><Button type="button" onClick={load}>Try again</Button></div>;
  if (state.bundle?.deletedAt) return <div className="space-y-3"><PageHeader back="/admin/bundles" backLabel="Bundles" title={state.bundle.title} text="This bundle is in the trash. Restore it from the list to edit it." /></div>;
  return <Editor key={id || "new"} bundle={state.bundle} onSaved={(bundle) => setState({ bundle })} />;
}
