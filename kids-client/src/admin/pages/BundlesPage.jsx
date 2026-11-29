import { useCallback, useEffect, useState } from "react";

import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { Badge, Empty, PageHeader, Spinner, TableSkeleton, Thumb, Toast } from "../ui/index.jsx";
import { Package, Plus } from "@phosphor-icons/react";
import { PRODUCT } from "../../config/product.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees, toPaise, toRupeeText } from "../../lib/money.js";
import { useCatalogMeta } from "../AdminLayout.jsx";
import { StatusPill } from "../components/Badges.jsx";
import { ErrorNote } from "../components/dialogs.jsx";
import { MoneyField, NumberField, Switch, TextArea, TextField } from "../components/fields.jsx";
import { ImageSlot } from "../components/uploads.jsx";
import { adminApi } from "../lib/api.js";

const EMPTY = { title: "", description: "", badge: "", price: "", sku: "", maxPerOrder: "3", freeShipping: false, books: [], cover: null };

const toForm = (b) => ({
  title: b.title, description: b.description || "", badge: b.merchandising?.badge || "",
  price: toRupeeText(b.formats.physical.pricePaise), books: b.books.map((x) => x.id),
  sku: b.formats.physical.sku || "", maxPerOrder: String(b.formats.physical.maxPerOrder || 3), freeShipping: Boolean(b.formats.physical.freeShipping),
  cover: b.media.cover ? { ...b.media.cover, alt: b.media.cover.alt || "", fileName: b.media.cover.fileName || "" } : null,
});

/* Printed bundles: pick the books, set one price, add a cover, publish. Stock comes from the books. */
function Editor({ bundle, onSaved, onClose }) {
  const meta = useCatalogMeta();
  const [form, setForm] = useState(bundle ? toForm(bundle) : EMPTY);
  const [books, setBooks] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const { busy, errors, failure, run } = useSubmit();
  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: typeof value === "function" ? value(f[field]) : value }));

  useEffect(() => { adminApi.books({ status: "published", format: "physical", limit: 100, sort: "title" }).then((r) => setBooks(r.books), setLoadError); }, []);

  const chosen = (books || []).filter((b) => form.books.includes(b.id));
  const separate = chosen.reduce((t, b) => t + (b.physical?.pricePaise ?? 0), 0);

  const save = (publish) => {
    const pricePaise = toPaise(form.price);
    run(async () => {
      const cover = form.cover ? { key: form.cover.key, fileName: form.cover.fileName, alt: form.cover.alt } : null;
      const body = {
        title: form.title.trim(), description: form.description.trim(), books: form.books,
        media: { cover }, merchandising: { badge: form.badge.trim() },
        formats: {
          physical: { enabled: true, pricePaise, sku: form.sku.trim().toUpperCase() || null, maxPerOrder: Number(form.maxPerOrder) || 1, freeShipping: form.freeShipping },
          digital: { enabled: false },
        },
      };
      let saved = bundle
        ? (await adminApi.updateBundle(bundle.id, { ...body, version: bundle.version })).bundle
        : (await adminApi.createBundle(body)).bundle;
      onSaved(saved, "Bundle saved.", true);
      if (publish && saved.status !== "published") {
        saved = (await adminApi.bundleAction(saved.id, "publish")).bundle;
        onSaved(saved, "Bundle published. It is now in the shop.", true);
      }
      onClose();
    }, {
      ...(form.title.trim() ? {} : { title: "Add a title" }),
      ...(pricePaise === null ? { price: "Enter a valid price" } : {}),
      ...(form.books.length >= 2 ? {} : { books: "Choose at least 2 books" }),
      ...(/^\d*$/.test(form.maxPerOrder) && Number(form.maxPerOrder) >= 1 && Number(form.maxPerOrder) <= 100 ? {} : { maxPerOrder: "A whole number from 1 to 100" }),
    });
  };

  return (
    <Modal drawer title={bundle ? "Edit bundle" : "New bundle"} text="Printed books sold together as one set" onClose={onClose}>
      <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(false); }}>
        <TextField label="Title" maxLength={160} value={form.title} onChange={set("title")} error={errors.title} />
        <TextArea label="Description" rows={4} max={5000} value={form.description} onChange={set("description")} error={errors.description} hint="At least 30 characters to publish." />

        <fieldset>
          <legend className="mb-1.5 text-sm font-bold">Books in this bundle ({form.books.length})</legend>
          {loadError && <ErrorNote error={loadError} />}
          {!books && !loadError && <Spinner label="Loading books" />}
          {books?.length === 0 && <p className="text-sm text-muted">Publish at least two books with a printed copy first.</p>}
          <ul className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
            {books?.map((b) => (
              <li key={b.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-surface-2">
                  <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--primary))]" checked={form.books.includes(b.id)}
                    onChange={(e) => set("books")((list) => (e.target.checked ? [...list, b.id] : list.filter((x) => x !== b.id)))} />
                  <span className="text-sm font-bold">{b.title}</span>
                </label>
              </li>
            ))}
          </ul>
          {errors.books && <p className="mt-1 text-sm font-bold text-danger">{errors.books}</p>}
        </fieldset>

        <MoneyField label="Bundle price" value={form.price} onChange={set("price")} error={errors.price || errors["formats.physical.pricePaise"]}
          hint={separate ? `Bought one by one: ${rupees(separate)}` : "One price for all the books."} />
        <TextField label="SKU (your stock code, needed to publish)" autoCapitalize="characters" maxLength={40} value={form.sku} onChange={(v) => set("sku")(v.toUpperCase())} error={errors.sku || errors["formats.physical.sku"]} />
        <NumberField label="Most sets one buyer can order" value={form.maxPerOrder} onChange={set("maxPerOrder")} error={errors.maxPerOrder} />
        <Switch label="Ships free" hint="The cart is delivery-free when every item in it ships free." checked={form.freeShipping} onChange={set("freeShipping")} />
        <p className="text-[13px] text-muted">Stock is the scarcest of the books. Cancellation fees and refund or replacement days follow the books: a set offers only what every book in it offers, within the shortest time. A set is cancelled or returned whole.</p>
        <TextField label="Badge" optional maxLength={30} value={form.badge} onChange={set("badge")} />
        <ImageSlot label="Bundle cover" hint="Needed to publish. JPG, PNG or WebP." value={form.cover} onChange={set("cover")} rules={meta.uploads} error={errors["media.cover"]} />

        {failure && <ErrorNote error={failure} />}
        <div className="grid grid-cols-2 gap-3">
          <Button type="submit" variant="outline" busy={busy}>Save</Button>
          <Button type="button" busy={busy} onClick={() => save(true)}>{bundle?.status === "published" ? "Save changes" : "Save and publish"}</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function BundlesPage() {
  const [bundles, setBundles] = useState(null);
  const [failure, setFailure] = useState(null);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(null); // null = closed, {} = new

  const load = useCallback(() => { adminApi.bundles().then((r) => { setBundles(r.bundles); setFailure(null); }, setFailure); }, []);
  useEffect(() => { document.title = `Bundles | ${PRODUCT.name} admin`; load(); }, [load]);

  const act = async (work, message) => {
    setNotice(""); setFailure(null);
    try { await work(); setNotice(message); load(); } catch (error) { setFailure(error); window.scrollTo(0, 0); }
  };
  const open = (id) => adminApi.bundle(id).then((r) => setEditing({ bundle: r.bundle }), setFailure);

  return (
    <div className="space-y-5">
      <PageHeader title="Bundles" text="Two or more printed books sold together as one set." actions={<Button type="button" onClick={() => setEditing({})}><Plus size={16} weight="bold" aria-hidden="true" /> New bundle</Button>} />
      <Toast message={notice} onClose={() => setNotice("")} />
      {failure && <ErrorNote error={failure} />}
      <section className="card overflow-hidden">
        {!bundles && !failure && <TableSkeleton rows={4} />}
        {bundles?.length === 0 && <Empty icon={Package} title="No bundles yet" text="Choose two or more books and sell them for one price." />}
        {bundles?.length > 0 && (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Bundle</th><th>Status</th><th className="!text-right">Price</th><th className="!text-right">Actions</th></tr></thead>
              <tbody>
                {bundles.map((b) => (
                  <tr key={b.id}>
                    <td data-label="Bundle"><span className="flex items-center gap-4 text-left"><Thumb cover={b.cover} size="lg" /><span className="min-w-0"><strong className="block break-words text-[15px] font-semibold">{b.title}</strong><span className="block text-[13px] text-muted">{b.bookCount} books: {b.bookTitles.join(", ")}</span>{b.needsAttention && <span className="mt-1 block"><Badge tone="red">Needs attention: open to fix</Badge></span>}</span></span></td>
                    <td data-label="Status"><StatusPill status={b.status} /></td>
                    <td data-label="Price" className="num text-right text-[15px] font-bold">{rupees(b.pricing.physical.pricePaise)}</td>
                    <td data-label="Actions">
                      <span className="flex flex-wrap justify-end gap-1.5">
                        <Button type="button" size="sm" variant="outline" onClick={() => open(b.id)}>Edit</Button>
                        {b.status === "published"
                          ? <Button type="button" size="sm" variant="outline" onClick={() => act(() => adminApi.bundleAction(b.id, "unpublish"), "Bundle taken out of the shop.")}>Unpublish</Button>
                          : <Button type="button" size="sm" onClick={() => act(() => adminApi.bundleAction(b.id, "publish"), "Bundle published.")}>Publish</Button>}
                        <Button type="button" size="sm" variant="dangerOutline" onClick={() => window.confirm(`Move "${b.title}" to the trash?`) && act(() => adminApi.trashBundle(b.id), "Bundle moved to the trash.")}>Trash</Button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {editing && (
        <Editor key={editing.bundle?.id || "new"} bundle={editing.bundle} onClose={() => setEditing(null)}
          onSaved={(saved, message) => { setNotice(message); load(); setEditing((e) => e && { bundle: saved }); }} />
      )}
    </div>
  );
}
