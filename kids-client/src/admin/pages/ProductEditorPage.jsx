/* Add or edit a physical product: pictures, videos, price, stock, delivery, cancellation and every detail. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowsClockwise, CheckCircle, ClockCounterClockwise, CurrencyInr, Images, ListBullets, Plus, PuzzlePiece, ShieldCheck, Storefront, Trash, Truck } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees, toPaise } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { useCatalogMeta } from "../AdminLayout.jsx";
import { StatusPill, StockPill } from "../components/Badges.jsx";
import { DeleteDialog, ErrorNote, HistoryDialog, StockDialog } from "../components/dialogs.jsx";
import { InternalLinkButton, InternalLinkField } from "../components/InternalLink.jsx";
import { Card, Grid, MoneyField, NumberField, Select, Switch, TagInput, TextArea, TextField } from "../components/fields.jsx";
import ReturnFields from "../components/ReturnFields.jsx";
import { Gallery, IconButton, ImageSlot, UploadTracker } from "../components/uploads.jsx";
import VideoManager from "../components/VideoManager.jsx";
import { adminApi } from "../lib/api.js";
import { formFromProduct, productProblems, toProductPayload } from "../lib/productForm.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";
import { PageHeader, Spinner } from "../ui/index.jsx";

const setIn = (object, [key, ...rest], value) => ({
  ...object,
  [key]: rest.length ? setIn(object[key], rest, value) : typeof value === "function" ? value(object[key]) : value,
});
const videoMap = (product) => Object.fromEntries((product?.media.videos || []).map((v) => [v.id, v]));

function Specifications({ value, onChange, max, error }) {
  const change = (i, field, text) => onChange(value.map((row, n) => (n === i ? { ...row, [field]: text } : row)));
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold">Extra details <span className="font-normal text-muted">(shown as a table, e.g. Number of cards: 52)</span></p>
      {value.map((row, i) => (
        <div key={i} className="flex gap-2">
          <input className="field w-2/5" aria-label={`Detail ${i + 1} name`} placeholder="Name" maxLength={60} value={row.name} onChange={(e) => change(i, "name", e.target.value)} />
          <input className="field min-w-0 flex-1" aria-label={`Detail ${i + 1} value`} placeholder="Value" maxLength={200} value={row.value} onChange={(e) => change(i, "value", e.target.value)} />
          <IconButton label={`Remove detail ${i + 1}`} Icon={Trash} onClick={() => onChange(value.filter((_, n) => n !== i))} />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={value.length >= max} onClick={() => onChange([...value, { name: "", value: "" }])}><Plus size={14} weight="bold" aria-hidden="true" /> Add a detail</Button>
      {error && <p className="text-sm font-bold text-danger">{error}</p>}
    </div>
  );
}

function Editor({ id }) {
  const meta = useCatalogMeta();
  const navigate = useNavigate();
  const location = useLocation();
  const [product, setProduct] = useState(null);
  const [form, setForm] = useState(() => (id ? null : formFromProduct()));
  const [initial, setInitial] = useState(() => formFromProduct());
  const [videos, setVideos] = useState({});
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(location.state?.failure || null);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState("");
  const [uploading, setUploading] = useState(0);
  const [dialog, setDialog] = useState(null);
  const leaving = useRef(false);

  const adopt = useCallback((next) => {
    const values = formFromProduct(next);
    setProduct(next);
    setForm(values);
    setInitial(values);
    setVideos(videoMap(next));
    setErrors({});
  }, []);
  const load = useCallback(() => { setLoadError(null); return adminApi.product(id).then((r) => adopt(r.product), setLoadError); }, [id, adopt]);
  useEffect(() => { if (id) load(); }, [id, load]);
  useEffect(() => { document.title = `${id ? form?.title || "Product" : "Add a product"} | ${PRODUCT.name} admin`; }, [id, form?.title]);

  const dirty = useMemo(() => Boolean(form) && JSON.stringify(toProductPayload(form, { create: !id })) !== JSON.stringify(toProductPayload(initial, { create: !id })), [form, initial, id]);

  /* Don't lose typing or uploads by leaving. */
  const unsafe = dirty || uploading > 0;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !leaving.current && unsafe && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!unsafe) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsafe]);

  const track = useCallback(() => { setUploading((n) => n + 1); return () => setUploading((n) => n - 1); }, []);
  const set = useCallback((path) => (value) => {
    setForm((current) => setIn(current, path.split("."), value));
    const apiPath = path === "price" || path === "mrp" ? `${path}Paise` : path;
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([k]) => k !== apiPath && !k.startsWith(`${apiPath}.`))));
  }, []);
  const err = (path) => errors[path] || Object.entries(errors).find(([k]) => k.startsWith(`${path}.`))?.[1];

  const showFailure = (error) => {
    setFailure(error);
    setErrors(Object.fromEntries((error.issues || []).filter((i) => i.path).map((i) => [i.path, i.message])));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const save = async (publish) => {
    const problems = productProblems(form);
    setFailure(null);
    setErrors(problems);
    if (Object.keys(problems).length) { showFailure({ message: "Fix these first.", issues: Object.entries(problems).map(([path, message]) => ({ path, message: `${humanize(path.split(".").pop())}: ${message}` })) }); return; }
    setBusy(publish ? "publish" : "save");
    try {
      if (!id) {
        const created = (await adminApi.createProduct(toProductPayload(form, { create: true }))).product;
        const state = {};
        if (publish) {
          try { await adminApi.productAction(created.id, "publish"); }
          catch (error) { state.failure = { message: error.message, issues: error.issues }; }
        }
        leaving.current = true;
        navigate(`/admin/products/${created.id}`, { replace: true, state });
        return;
      }
      if (dirty) adopt((await adminApi.updateProduct(id, { ...toProductPayload(form), version: product.version })).product);
      if (publish) adopt((await adminApi.productAction(id, "publish")).product);
    } catch (error) {
      showFailure(error);
    } finally {
      setBusy("");
    }
  };

  const unpublish = async () => {
    setFailure(null);
    try { adopt((await adminApi.productAction(id, "unpublish")).product); } catch (error) { showFailure(error); }
  };
  const restore = async () => {
    try { adopt((await adminApi.productAction(id, "restore")).product); } catch (error) { showFailure(error); }
  };
  // A video finished converting: only the checklist needs refreshing.
  const refreshChecklist = useCallback(() => {
    if (id) adminApi.product(id).then((r) => setProduct((p) => p && { ...p, publishIssues: r.product.publishIssues }), () => {});
  }, [id]);

  if (loadError) {
    return <div className="mx-auto max-w-md space-y-3 py-10"><ErrorNote error={loadError} /><Button type="button" block onClick={load}>Try again</Button><Button to="/admin/products" variant="outline" block>Back to products</Button></div>;
  }
  if (!form || !meta || (id && !product)) return <Spinner full label="Loading product" />;

  const trashed = Boolean(product?.deletedAt);
  const live = product?.status === "published" && !trashed;
  const locked = Boolean(busy) || uploading > 0;
  const price = toPaise(form.price);
  const mrp = toPaise(form.mrp);
  const fee = form.cancellation;
  const issues = product?.publishIssues || [];

  return (
    <UploadTracker.Provider value={track}>
      <div className="space-y-4 pb-24">
        <PageHeader back="/admin/products" backLabel="Physical products" title={id ? product.title : "Add a product"} badges={<StatusPill status={trashed ? "trash" : product?.status || "draft"} />}
          actions={id && (
            <>
              <InternalLinkButton link={product.internalLink} />
              {live && <Button to={`/shop/${product.slug}`} variant="outline" size="sm" target="_blank">View in shop</Button>}
              <Button type="button" variant="outline" size="sm" onClick={() => setDialog("history")}><ClockCounterClockwise size={14} aria-hidden="true" /> History</Button>
              <Button type="button" variant="dangerOutline" size="sm" disabled={uploading > 0} onClick={() => setDialog("delete")}><Trash size={14} aria-hidden="true" /> Delete</Button>
            </>
          )} />
        {failure && <ErrorNote error={failure} />}
        {failure?.code === "VERSION_CONFLICT" && <Button type="button" variant="outline" block onClick={() => { setFailure(null); load(); }}>Load the latest version (your unsaved changes will be lost)</Button>}
        {trashed && <Alert>This product is in the trash. <button type="button" className="underline" onClick={restore}>Restore it</button> to edit.</Alert>}

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_17rem]">
          <form noValidate onSubmit={(e) => e.preventDefault()}>
            <fieldset disabled={trashed} className="min-w-0 space-y-4">
              <Card icon={PuzzlePiece} title="Basics">
                <TextField label="Title" required maxLength={160} value={form.title} onChange={set("title")} error={err("title")} />
                <Grid>
                  <Select label="Kind" value={form.productType} onChange={set("productType")} options={meta.productTypes} />
                  <TextField label="Brand" optional maxLength={120} value={form.brand} onChange={set("brand")} error={err("brand")} />
                </Grid>
                <TextArea label="Short description" rows={2} max={300} value={form.shortDescription} onChange={set("shortDescription")} error={err("shortDescription")} />
                <TextArea label="Full description (30 characters or more to publish)" rows={6} max={10000} value={form.description} onChange={set("description")} error={err("description")} />
                <TagInput label="Categories" values={form.categories} onChange={set("categories")} suggestions={meta.inUse.productCategories} max={10} error={err("categories")} />
                <TagInput label="Highlights" values={form.highlights} onChange={set("highlights")} commas={false} max={12} hint="Short selling points. Press Enter after each." error={err("highlights")} />
                <TagInput label="Search words (tags)" values={form.tags} onChange={set("tags")} error={err("tags")} />
              </Card>

              <Card icon={Images} title="Photos and videos" text="The main picture shows in the shop and cart.">
                <ImageSlot label="Main picture" value={form.media.cover} onChange={set("media.cover")} rules={meta.uploads} error={err("media.cover")} />
                <Gallery value={form.media.gallery} onChange={set("media.gallery")} onMakeCover={(i) => { const next = [...form.media.gallery]; const [picked] = next.splice(i, 1); if (form.media.cover) next.splice(i, 0, form.media.cover); set("media.cover")(picked); set("media.gallery")(next); }} rules={meta.uploads} max={meta.limits.maxGallery} />
                <VideoManager value={form.media.videos} onChange={set("media.videos")} details={videos} setDetails={setVideos} rules={meta.video} max={meta.limits.maxVideos} onSettled={refreshChecklist} error={err("media.videos")} />
                <TextField label="External video link" optional type="url" placeholder="https://…" value={form.media.videoUrl} onChange={set("media.videoUrl")} error={err("media.videoUrl")} />
              </Card>

              <Card icon={CurrencyInr} title="Price and stock" text="Prices include GST.">
                <Grid three>
                  <MoneyField label="MRP" value={form.mrp} onChange={set("mrp")} error={err("mrpPaise")} />
                  <MoneyField label="Selling price" value={form.price} onChange={set("price")} error={err("pricePaise")} hint={mrp > price && price > 0 ? `${Math.round(((mrp - price) * 100) / mrp)}% off` : undefined} />
                  <TextField label="SKU" autoCapitalize="characters" maxLength={40} value={form.sku} onChange={(v) => set("sku")(v.toUpperCase())} error={err("sku")} />
                </Grid>
                <Switch label="Count stock" hint="Off = it can always be ordered." checked={form.trackStock} onChange={set("trackStock")} />
                {form.trackStock && (
                  <>
                    <Grid>
                      {id ? (
                        <div>
                          <p className="mb-1.5 text-[13px] font-semibold">Quantity in stock</p>
                          <div className="flex flex-wrap items-center gap-3"><StockPill state={product.stockState} count={product.stock} /><Button type="button" size="sm" variant="outline" disabled={trashed} onClick={() => setDialog("stock")}>Update stock</Button></div>
                        </div>
                      ) : <NumberField label="Quantity in stock" value={form.stock} onChange={set("stock")} error={err("stock")} />}
                      <NumberField label="Warn me when this many are left" value={form.lowStockAt} onChange={set("lowStockAt")} error={err("lowStockAt")} />
                    </Grid>
                    <Switch label="Take orders when sold out (backorder)" checked={form.allowBackorder} onChange={set("allowBackorder")} />
                  </>
                )}
                <NumberField label="Most one buyer can order" value={form.maxPerOrder} onChange={set("maxPerOrder")} error={err("maxPerOrder")} />
              </Card>

              <Card icon={Truck} title="Delivery and cancellation" text="The delivery charge and free-delivery amount are set in Settings → Cart & delivery.">
                <Switch label="Ships free" hint="The cart is delivery-free when every item in it ships free." checked={form.freeShipping} onChange={set("freeShipping")} />
                <Grid>
                  <NumberField label="Days to dispatch" value={form.dispatchDays} onChange={set("dispatchDays")} error={err("dispatchDays")} />
                  <NumberField label="Weight (grams)" value={form.weightGrams} onChange={set("weightGrams")} error={err("weightGrams")} />
                </Grid>
                <Grid three>
                  <NumberField label="Length (mm)" value={form.lengthMm} onChange={set("lengthMm")} error={err("dimensions")} />
                  <NumberField label="Width (mm)" value={form.widthMm} onChange={set("widthMm")} />
                  <NumberField label="Height (mm)" value={form.heightMm} onChange={set("heightMm")} />
                </Grid>
                <Switch label="Buyers can cancel this item" hint="You can always cancel it from the order page." checked={fee.allowed} onChange={set("cancellation.allowed")} />
                {fee.allowed && (
                  <Grid>
                    <Select label="Cancellation fee" value={fee.feeType} onChange={(v) => { set("cancellation.feeType")(v); set("cancellation.feeValue")(""); }}
                      options={[["default", "Use the store's rule"], ["none", "No fee"], ["flat", "Fixed amount per item"], ["percent", "Percent of the item's price"]]} />
                    {fee.feeType === "flat" && <MoneyField label="Fee per item" value={fee.feeValue} onChange={set("cancellation.feeValue")} error={err("cancellation.feeValue")} hint={price > 0 ? `Never more than ${rupees(price)}` : undefined} />}
                    {fee.feeType === "percent" && <NumberField label="Fee (%)" value={fee.feeValue} onChange={set("cancellation.feeValue")} error={err("cancellation.feeValue")} />}
                  </Grid>
                )}
                <p className="text-[13px] text-muted">A change here applies to new orders. Earlier orders keep the fee the buyer agreed to.</p>
              </Card>

              <Card icon={ArrowsClockwise} title="Refunds and replacements">
                <ReturnFields value={form.returns} set={(field) => set(`returns.${field}`)} err={(field) => err(`returns.${field}`)} />
              </Card>

              <Card icon={ListBullets} title="Details">
                <Grid three>
                  <NumberField label="Youngest age" value={form.audience.ageMin} onChange={set("audience.ageMin")} error={err("audience.ageMin")} />
                  <NumberField label="Oldest age" value={form.audience.ageMax} onChange={set("audience.ageMax")} error={err("audience.ageMax")} />
                  <NumberField label="Play time (minutes)" value={form.audience.playTimeMinutes} onChange={set("audience.playTimeMinutes")} error={err("audience.playTimeMinutes")} />
                  <NumberField label="Fewest players" value={form.audience.playersMin} onChange={set("audience.playersMin")} error={err("audience.playersMin")} />
                  <NumberField label="Most players" value={form.audience.playersMax} onChange={set("audience.playersMax")} error={err("audience.playersMax")} />
                  <TextField label="Material" optional maxLength={200} value={form.material} onChange={set("material")} />
                </Grid>
                <TagInput label="Skills it helps build" values={form.audience.skills} onChange={set("audience.skills")} max={20} />
                <TagInput label="What's in the box" values={form.boxContents} onChange={set("boxContents")} commas={false} max={40} />
                <TextArea label="How to play or use" rows={4} max={5000} value={form.howToUse} onChange={set("howToUse")} />
                <Specifications value={form.specifications} onChange={set("specifications")} max={meta.limits.maxSpecs} error={err("specifications")} />
              </Card>

              <Card icon={ShieldCheck} title="Safety, tax and legal">
                <Switch label="Contains small parts (choking hazard)" checked={form.safety.hasSmallParts} onChange={set("safety.hasSmallParts")} />
                <Switch label="Needs batteries" checked={form.safety.batteryRequired} onChange={set("safety.batteryRequired")} />
                <TextArea label="Warnings" rows={2} max={500} value={form.safety.warnings} onChange={set("safety.warnings")} />
                <TagInput label="Safety certifications" values={form.safety.certifications} onChange={set("safety.certifications")} max={10} hint="Only list certificates you actually hold." />
                <Grid three>
                  <TextField label="Country of origin" maxLength={60} value={form.compliance.countryOfOrigin} onChange={set("compliance.countryOfOrigin")} error={err("compliance.countryOfOrigin")} />
                  <TextField label="HSN code" optional inputMode="numeric" maxLength={8} value={form.compliance.hsnCode} onChange={set("compliance.hsnCode")} error={err("compliance.hsnCode")} />
                  <Select label="GST" value={String(form.compliance.gstPercent)} onChange={set("compliance.gstPercent")} options={meta.gstRates.map((r) => [String(r), `${r}%`])} />
                </Grid>
                <TextArea label="Maker, packer or importer (name and address)" rows={2} max={300} value={form.compliance.manufacturer} onChange={set("compliance.manufacturer")} error={err("compliance.manufacturer")} />
              </Card>

              <Card icon={Storefront} title="In the shop">
                <Grid>
                  <TextField label="Badge" optional maxLength={30} placeholder="e.g. Bestseller" value={form.merchandising.badge} onChange={set("merchandising.badge")} />
                  <NumberField label="Position (lower shows first)" value={form.merchandising.position} onChange={set("merchandising.position")} error={err("merchandising.position")} />
                </Grid>
                <Switch label="Featured" checked={form.merchandising.isFeatured} onChange={set("merchandising.isFeatured")} />
                <Switch label="New arrival" checked={form.merchandising.isNewArrival} onChange={set("merchandising.isNewArrival")} />
                <Switch label="Show written reviews" hint="The rating and count always show once there are ratings." checked={form.merchandising.showReviews} onChange={set("merchandising.showReviews")} />
                {form.merchandising.showReviews && <NumberField label="How many reviews to show" value={form.merchandising.reviewsShown} onChange={set("merchandising.reviewsShown")} error={err("merchandising.reviewsShown")} />}
                <TextField label="Web address (slug)" optional autoCapitalize="none" maxLength={90} placeholder="made from the title" value={form.slug} onChange={set("slug")} error={err("slug")} />
                <TextField label="Search title" optional maxLength={70} value={form.seo.metaTitle} onChange={set("seo.metaTitle")} />
                <TextArea label="Search description" rows={2} max={170} value={form.seo.metaDescription} onChange={set("seo.metaDescription")} />
                <InternalLinkField value={form.internalLink} onChange={set("internalLink")} error={err("internalLink")} />
                <TextArea label="Private notes (admins only)" rows={2} max={2000} value={form.internalNotes} onChange={set("internalNotes")} />
              </Card>
            </fieldset>
          </form>

          <aside className="card p-5 xl:sticky xl:top-20" aria-label="Ready to publish">
            <h2 className="text-[15px] font-semibold">Ready to publish</h2>
            {!id ? <p className="mt-2 text-[13px] text-muted">Only a title is needed to save a draft. Save it to see what is still missing.</p>
              : issues.length ? (
                <>
                  <p className="mt-1 text-[13px] text-muted">{dirty ? "As last saved. Save to check again." : "Still to finish:"}</p>
                  <ul className="mt-2 space-y-1.5">{issues.map((i) => <li key={`${i.path}${i.message}`} className="flex gap-2 text-sm"><span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-coral" />{i.message}</li>)}</ul>
                </>
              ) : <p data-tone="green" className="mt-3 flex items-center gap-2 rounded-lg px-3 py-2 font-semibold"><CheckCircle size={18} weight="fill" aria-hidden="true" /> {live ? "Live in the shop" : "Everything needed is filled in"}</p>}
          </aside>
        </div>
      </div>

      {!trashed && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface lg:left-[15.5rem]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
            <p role="status" className="font-medium text-muted">{uploading > 0 ? "Uploading… keep this page open." : dirty ? "You have unsaved changes." : id ? "All changes saved." : "Not saved yet."}</p>
            <div className="ml-auto flex gap-2">
              <Button type="button" variant="outline" busy={busy === "save"} disabled={locked || (Boolean(id) && !dirty)} onClick={() => save(false)}>{id && product.status !== "draft" ? "Save changes" : "Save draft"}</Button>
              {live
                ? <Button type="button" variant="dangerOutline" disabled={locked || dirty} onClick={unpublish}>Unpublish</Button>
                : <Button type="button" busy={busy === "publish"} disabled={locked} onClick={() => save(true)}>{dirty || !id ? "Save & publish" : "Publish"}</Button>}
            </div>
          </div>
        </div>
      )}

      {dialog === "delete" && <DeleteDialog book={product} remove={adminApi.deleteProduct} onClose={() => setDialog(null)}
        onDone={() => { leaving.current = true; navigate("/admin/products", { replace: true }); }} />}
      {dialog === "history" && <HistoryDialog book={product} history={adminApi.productHistory} onClose={() => setDialog(null)} />}
      {dialog === "stock" && (
        <StockDialog book={product} current={product.stock} save={adminApi.setProductStock} onClose={() => setDialog(null)}
          onDone={async () => {
            // Stock is saved on its own; other unsaved typing stays.
            const fresh = (await adminApi.product(id)).product;
            setProduct(fresh);
          }} />
      )}
      {blocker.state === "blocked" && (
        <Modal title="Leave without saving?" onClose={() => blocker.reset()}>
          <p className="text-muted">{uploading > 0 ? "An upload is still running and will be cancelled." : "Your unsaved changes will be lost."}</p>
          <div className="mt-5 flex gap-3">
            <Button type="button" variant="outline" block onClick={() => blocker.reset()}>Stay</Button>
            <Button type="button" block onClick={() => blocker.proceed()}>Leave</Button>
          </div>
        </Modal>
      )}
    </UploadTracker.Provider>
  );
}

/* A different product (or "new") is a fresh editor. */
export default function ProductEditorPage() {
  const { id } = useParams();
  return <Editor key={id || "new"} id={id} />;
}
