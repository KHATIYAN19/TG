/*
  The six parts of the book form. Each gets:
    form      current values            set(path)  returns a setter (value or updater function)
    err(path) message for an API path   meta       choices and limits from the server
*/
import { useEffect, useState } from "react";
import { Baby, BookOpen, Check, CurrencyInr, DeviceMobile, FilmStrip, FilePdf, Files, Images, Key, MagnifyingGlass, NotePencil, Package, Receipt, Ruler, ShieldCheck, Storefront, Star, Truck, UsersThree, X } from "@phosphor-icons/react";

import Checkbox from "../../components/ui/Checkbox.jsx";
import Button from "../ui/Button.jsx";
import { Badge } from "../ui/index.jsx";
import { StockPill } from "../components/Badges.jsx";
import { InternalLinkField } from "../components/InternalLink.jsx";
import { Card, Grid, MoneyField, NumberField, Select, Switch, TagInput, TextArea, TextField } from "../components/fields.jsx";
import { DigitalFiles, Gallery, ImageSlot, PreviewSlot } from "../components/uploads.jsx";
import ReturnFields from "../components/ReturnFields.jsx";
import VideoManager from "../components/VideoManager.jsx";
import { adminApi } from "../lib/api.js";
import { discountPercent, toPaise } from "../../lib/money.js";

const AGES = [["", "Choose"], ...Array.from({ length: 19 }, (_, i) => [String(i), `${i}`])];

export function Basics({ form, set, err, meta }) {
  const text = (path, label, props = {}) => (
    <TextField label={label} value={path.split(".").reduce((o, k) => o[k], form)} onChange={set(path)} error={err(path)} {...props} />
  );
  return (
    <div className="space-y-4">
      <Card icon={BookOpen} title="About the book">
        {text("title", "Title", { required: true, met: form.title.trim().length >= 2, maxLength: 160, placeholder: "e.g. Moon Adventures" })}
        {text("subtitle", "Subtitle", { maxLength: 200, optional: true })}
        <TextArea label="Short description" max={300} rows={2} value={form.shortDescription} onChange={set("shortDescription")} error={err("shortDescription")} hint="One or two lines for book cards." />
        <TextArea label="Full description" max={10000} rows={7} value={form.description} onChange={set("description")} error={err("description")} required met={form.description.trim().length >= 30} hint="At least 30 characters to publish." />
        <Grid>
          <Select label="Type of book" value={form.bookType} onChange={set("bookType")} options={meta.bookTypes} error={err("bookType")} />
          <TagInput required label="Categories" values={form.categories} onChange={set("categories")} suggestions={meta.inUse.categories} max={10} error={err("categories")} />
        </Grid>
        <TagInput label="Highlights (one point at a time)" commas={false} max={12} values={form.highlights} onChange={set("highlights")} error={err("highlights")} />
        <TagInput label="Table of contents" commas={false} max={60} values={form.tableOfContents} onChange={set("tableOfContents")} />
      </Card>
      <Card icon={UsersThree} title="People and publishing">
        <Grid>
          <TagInput label="Authors" max={10} values={form.authors} onChange={set("authors")} error={err("authors")} />
          <TagInput label="Illustrators" max={10} values={form.illustrators} onChange={set("illustrators")} />
          <TagInput label="Translators" max={10} values={form.translators} onChange={set("translators")} />
          <TagInput label="Languages" max={10} values={form.languages} onChange={set("languages")} suggestions={[...new Set([...meta.inUse.languages, "English", "Hindi"])]} error={err("languages")} />
          {text("publisher", "Publisher", { maxLength: 120 })}
          {text("imprint", "Imprint", { maxLength: 120, optional: true })}
          {text("edition", "Edition", { maxLength: 60, optional: true })}
          {text("publicationDate", "Publication date", { type: "date", optional: true })}
          {text("isbn13", "ISBN-13", { optional: true, inputMode: "numeric", placeholder: "978…" })}
          {text("isbn10", "ISBN-10", { optional: true })}
          <NumberField label="Number of pages" optional value={form.pageCount} onChange={set("pageCount")} error={err("pageCount")} />
        </Grid>
      </Card>
    </div>
  );
}

export function Audience({ form, set, err, meta }) {
  const a = form.audience;
  return (
    <Card icon={Baby} title="Audience" text="Shoppers filter by these.">
      <Grid>
        <Select required label="Youngest age" value={a.ageMin} onChange={set("audience.ageMin")} options={AGES} error={err("audience.ageMin")} />
        <Select required label="Oldest age" value={a.ageMax} onChange={set("audience.ageMax")} options={AGES} error={err("audience.ageMax")} />
        <Select label="Reading level" value={a.readingLevel} onChange={set("audience.readingLevel")} options={meta.readingLevels} />
        <NumberField label="Reading time (minutes)" optional value={a.readingTimeMinutes} onChange={set("audience.readingTimeMinutes")} error={err("audience.readingTimeMinutes")} />
      </Grid>
      <TagInput label="School grades" max={15} values={a.gradeLevels} onChange={set("audience.gradeLevels")} suggestions={["Nursery", "KG", "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5"]} />
      <TagInput label="Skills it builds" max={20} values={a.skills} onChange={set("audience.skills")} suggestions={["Vocabulary", "Phonics", "Counting", "Listening", "Creativity", "Motor skills"]} />
      <TagInput label="Themes" max={20} values={a.themes} onChange={set("audience.themes")} />
      <TagInput label="Search tags" max={30} values={form.tags} onChange={set("tags")} />
    </Card>
  );
}

export function Media({ form, set, err, meta, videos, setVideos, onVideoSettled }) {
  const m = form.media;
  return (
    <div className="space-y-4">
      <Card icon={Images} title="Covers">
        <Grid>
          <ImageSlot required label="Front cover" hint="Needed to publish. JPG, PNG or WebP." value={m.cover} onChange={set("media.cover")} rules={meta.uploads} error={err("media.cover")} />
          <ImageSlot label="Back cover" value={m.backCover} onChange={set("media.backCover")} rules={meta.uploads} error={err("media.backCover")} />
        </Grid>
      </Card>
      <Card icon={Images} title="Photo gallery" text="Inside pages and the book in real life. Say what each picture shows: the shop picks the cover and the inside pages by that, not by order. Tap the star on any photo to make it the cover (the old cover takes its place).">
        <Gallery value={m.gallery} onChange={set("media.gallery")} onMakeCover={(i) => { const next = [...m.gallery]; const [picked] = next.splice(i, 1); if (m.cover) next.splice(i, 0, m.cover); set("media.cover")({ ...picked, role: "cover" }); set("media.gallery")(next.map((a) => (a === m.cover ? { ...a, role: a.role === "cover" ? "lifestyle" : a.role } : a))); }} rules={meta.uploads} max={meta.limits.maxGallery} />
        {err("media.gallery") && <p className="text-sm font-bold text-danger">{err("media.gallery")}</p>}
      </Card>
      <Card icon={Images} title="Real photos" text="Printed books show only pictures marked “Real photo of the product”. If a book's pictures are illustrations, hide it until real photos are uploaded.">
        <Switch label="Hide this book until a real photo is uploaded" hint="On = the book is out of the shop and its page shows “not found” until a picture is marked as a real photo" checked={m.hideUntilPhotos} onChange={set("media.hideUntilPhotos")} />
      </Card>
      <Card icon={FilmStrip} title="Videos" text="Prepared in several qualities so they play smoothly. All must be ready before publishing.">
        <VideoManager value={m.videos} onChange={set("media.videos")} details={videos} setDetails={setVideos} rules={meta.video} max={meta.limits.maxVideos} onSettled={onVideoSettled} error={err("media.videos")} />
        <TextField label="External video link" optional type="url" placeholder="https://…" value={m.videoUrl} onChange={set("media.videoUrl")} error={err("media.videoUrl")} />
      </Card>
      <Card icon={FilePdf} title="Free sample" text="Optional. A book can be published without one.">
        <Switch label="Let shoppers read a free sample" hint="Off = no sample button on the book page" checked={m.showSample} onChange={set("media.showSample")} />
        {m.showSample ? (
          <>
            <PreviewSlot value={m.preview} onChange={set("media.preview")} rules={meta.uploads} />
            <p role="status" className={`rounded-lg p-3 text-sm font-bold ${m.preview ? "bg-mint-soft text-success" : "bg-sun-soft"}`}>
              {m.preview
                ? "Shoppers will see “Read a free sample” on this book once your changes are saved and the book is published."
                : "No sample file yet, so shoppers won't see the button. Upload a PDF to show it."}
            </p>
          </>
        ) : (
          m.preview && <p className="text-sm text-muted">Your uploaded sample is kept. Switch this on to show it again.</p>
        )}
        {err("media.preview") && <p className="text-sm font-bold text-danger">{err("media.preview")}</p>}
      </Card>
    </div>
  );
}

const Discount = ({ mrp, price }) => {
  const percent = discountPercent(toPaise(mrp) || 0, toPaise(price) || 0);
  return percent > 0 && toPaise(price) > 0 ? <Badge tone="green">{percent}% off MRP</Badge> : null;
};

const FormatCard = ({ Icon, label, hint, checked, onChange }) => (
  <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
    className={`flex items-center gap-3 rounded-xl border-2 p-4 text-left transition-colors ${checked ? "border-primary bg-sky-soft" : "border-line hover:border-field-line"}`}>
    <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${checked ? "bg-primary text-on-primary" : "bg-surface-2 text-muted"}`}><Icon size={22} weight="duotone" aria-hidden="true" /></span>
    <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{label}</span><span className="block text-[13px] text-muted">{hint}</span></span>
    <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${checked ? "border-primary bg-primary text-on-primary" : "border-field-line"}`}>{checked && <Check size={12} weight="bold" />}</span>
  </button>
);

export function Formats({ form, set, err, meta, book, onDownload, onStock }) {
  const p = form.formats.physical;
  const d = form.formats.digital;
  const money = (path, label, value, required) => <MoneyField label={label} value={value} required={required} met={required ? toPaise(value) > 0 : undefined} onChange={set(`formats.${path.form}`)} error={err(`formats.${path.api}`)} />;
  const number = (scope, key, label, hint, required) => (
    <NumberField label={label} hint={hint} required={required} value={form.formats[scope][key]} onChange={set(`formats.${scope}.${key}`)} error={err(`formats.${scope}.${key}`)} />
  );

  return (
    <div className="space-y-4">
      <Card icon={Storefront} title="How is it sold?" text="Switch on the printed book, the printable book, or both.">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormatCard Icon={BookOpen} label="Printed book" hint="A physical book we ship" checked={p.enabled} onChange={set("formats.physical.enabled")} />
          <FormatCard Icon={DeviceMobile} label="Printable book" hint="A download to print: PDF, EPUB or audio" checked={d.enabled} onChange={set("formats.digital.enabled")} />
        </div>
        {err("formats") && <p className="text-sm font-bold text-danger">{err("formats")}</p>}
        {!p.enabled && !d.enabled && <p className="text-sm text-muted">With both off, the book can be saved as a draft but not published.</p>}
      </Card>

      {p.enabled && (
        <>
          <Card icon={CurrencyInr} title="Printed book: price" text="Prices include tax." aside={<Discount mrp={p.mrp} price={p.price} />}>
            <Grid>
              {money({ form: "physical.mrp", api: "physical.mrpPaise" }, "MRP", p.mrp, true)}
              {money({ form: "physical.price", api: "physical.pricePaise" }, "Selling price", p.price, true)}
            </Grid>
          </Card>
          <Card icon={Package} title="Stock" aside={book && <StockPill state={book.formats.physical.stockState} count={book.formats.physical.stock} />}>
            <Grid>
              <TextField required label="SKU (your stock code)" autoCapitalize="characters" maxLength={40} value={p.sku} onChange={set("formats.physical.sku")} error={err("formats.physical.sku")} />
              {book ? (
                <div>
                  <p className="mb-1.5 text-sm font-bold">Copies in stock</p>
                  <div className="flex items-center gap-3">
                    <span className="text-2xl font-bold">{p.stock}</span>
                    <Button type="button" variant="outline" size="sm" onClick={onStock}>Update stock</Button>
                  </div>
                </div>
              ) : number("physical", "stock", "Opening stock")}
              {number("physical", "lowStockAt", "Warn me when stock reaches")}
              {number("physical", "maxPerOrder", "Most copies per order")}
            </Grid>
            <Switch label="Track stock" checked={p.trackStock} onChange={set("formats.physical.trackStock")} />
            <Switch label="Allow orders when out of stock" checked={p.allowBackorder} onChange={set("formats.physical.allowBackorder")} />
          </Card>
          <Card icon={Ruler} title="The printed book">
            <Grid>
              <Select label="Binding" value={p.binding} onChange={set("formats.physical.binding")} options={meta.bindings} />
              <TextField label="Paper" optional maxLength={80} placeholder="e.g. 170 gsm art paper" value={p.paperType} onChange={set("formats.physical.paperType")} />
              {number("physical", "weightGrams", "Weight (grams)", "Needed for shipping", true)}
            </Grid>
            <fieldset>
              <legend className="mb-1.5 text-sm font-bold">Size in millimetres</legend>
              <div className="grid grid-cols-3 gap-2">
                {[["lengthMm", "Length"], ["widthMm", "Width"], ["heightMm", "Thickness"]].map(([k, label]) => (
                  <NumberField key={k} label={label} value={p[k]} onChange={set(`formats.physical.${k}`)} error={err(`formats.physical.dimensions.${k}`)} />
                ))}
              </div>
              {err("formats.physical.dimensions") && <p className="mt-1 text-sm font-bold text-danger">{err("formats.physical.dimensions")}</p>}
            </fieldset>
            <Switch label="Colour printing" checked={p.isColorPrint} onChange={set("formats.physical.isColorPrint")} />
          </Card>
          <Card icon={Truck} title="Delivery and cancellation" text="Changes apply to new orders. The delivery charge here is used by “Order printed book”; cart orders use Settings. Cash on delivery is not built yet.">
            <Switch label="Free shipping" checked={p.freeShipping} onChange={set("formats.physical.freeShipping")} />
            <Grid>
              {!p.freeShipping && money({ form: "physical.shippingCharge", api: "physical.shippingChargePaise" }, "Shipping charge", p.shippingCharge)}
              {number("physical", "dispatchDays", "Ships in (days)")}
            </Grid>
            <Switch label="Buyers can cancel this book" hint="You can always cancel it from a cart order's page." checked={p.cancellable} onChange={set("formats.physical.cancellable")} />
            {p.cancellable && (
              <Grid>
                <Select label="Cancellation fee" value={p.cancellationFeeType} onChange={set("formats.physical.cancellationFeeType")}
                  options={[["default", "Amount below; empty = store rule (cart)"], ["none", "No fee"], ["flat", "Fixed amount per copy"], ["percent", "Percent of the price"]]} />
                {["default", "flat"].includes(p.cancellationFeeType) && money({ form: "physical.cancellationFee", api: "physical.cancellationFeePaise" }, "Fee per copy", p.cancellationFee)}
                {p.cancellationFeeType === "percent" && number("physical", "cancellationFeePercent", "Fee (%)")}
              </Grid>
            )}
            <p className="text-sm text-muted">The fee is kept from the refund when a buyer cancels a paid order. Printable books can never be cancelled.</p>
            <Switch label="Cash on delivery" checked={p.codAllowed} onChange={set("formats.physical.codAllowed")} />
          </Card>
          <Card icon={Truck} title="Refunds and replacements">
            <ReturnFields value={p} set={(field) => set(`formats.physical.${field}`)} err={(field) => err(`formats.physical.${field}`)} />
          </Card>
        </>
      )}

      {d.enabled && (
        <>
          <Card icon={CurrencyInr} title="Printable book: price" aside={!d.isFree && <Discount mrp={d.mrp} price={d.price} />}>
            <Switch label="Free download" checked={d.isFree} onChange={set("formats.digital.isFree")} />
            <Grid>
              {money({ form: "digital.mrp", api: "digital.mrpPaise" }, "MRP", d.mrp)}
              {!d.isFree && money({ form: "digital.price", api: "digital.pricePaise" }, "Selling price", d.price, true)}
            </Grid>
          </Card>
          <Card icon={Files} title="Printable files">
            <DigitalFiles required value={d.files} onChange={set("formats.digital.files")} rules={meta.uploads} max={meta.limits.maxDigitalFiles} error={err("formats.digital.files")} onDownload={book ? onDownload : undefined} />
          </Card>
          <Card icon={Key} title="Buyer access" text="Applied to new orders.">
            <Grid>
              {number("digital", "accessDays", "Access for (days)", "0 = for ever")}
              {number("digital", "maxDownloads", "Downloads allowed", "0 = unlimited")}
            </Grid>
            <Switch label="Allow reading online" checked={d.allowOnlineReading} onChange={set("formats.digital.allowOnlineReading")} />
          </Card>
          <p className="rounded-lg bg-surface-2 p-3 text-[13px] text-muted">Printable books can't be cancelled, returned or refunded by buyers. The book page and checkout say so.</p>
        </>
      )}
    </div>
  );
}

export function Legal({ form, set, err, meta }) {
  const c = form.compliance;
  return (
    <div className="space-y-4">
      <Card icon={Receipt} title="Tax and listing details" text="Check GST and HSN with your accountant.">
        <Grid>
          <TextField required={form.formats.physical.enabled} label="Country of origin" value={c.countryOfOrigin} maxLength={60} onChange={set("compliance.countryOfOrigin")} error={err("compliance.countryOfOrigin")} />
          <TextField label="HSN code" inputMode="numeric" maxLength={8} value={c.hsnCode} onChange={set("compliance.hsnCode")} error={err("compliance.hsnCode")} />
          <Select label="GST rate" value={c.gstPercent} onChange={set("compliance.gstPercent")} options={meta.gstRates.map((r) => [String(r), `${r}%`])} error={err("compliance.gstPercent")} />
        </Grid>
        <TextArea required={form.formats.physical.enabled} label="Printer or packer: name and address" max={300} rows={2} value={c.manufacturer} onChange={set("compliance.manufacturer")} error={err("compliance.manufacturer")} />
      </Card>
      <Card icon={ShieldCheck} title="Child safety">
        <Checkbox checked={form.safety.hasSmallParts} onChange={set("safety.hasSmallParts")}>Includes small parts (choking hazard)</Checkbox>
        <TextArea label="Safety warnings" max={500} value={form.safety.warnings} onChange={set("safety.warnings")} />
        <TextArea label="Content notes for parents" max={500} value={form.safety.contentNotes} onChange={set("safety.contentNotes")} />
      </Card>
    </div>
  );
}

function RelatedBooks({ value, onChange, currentId, error }) {
  const [all, setAll] = useState([]);
  useEffect(() => { adminApi.books({ limit: 100, sort: "title" }).then((r) => setAll(r.books), () => {}); }, []);
  const title = (id) => all.find((b) => b.id === id)?.title || "A book";
  const options = all.filter((b) => b.id !== currentId && !value.includes(b.id));

  return (
    <div>
      {value.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {value.map((id) => (
            <li key={id} className="flex items-center gap-1 rounded-full bg-surface-2 py-1 pl-3 pr-1 text-sm font-bold">
              {title(id)}
              <button type="button" aria-label={`Remove ${title(id)}`} onClick={() => onChange((v) => v.filter((x) => x !== id))} className="grid h-7 w-7 place-items-center"><X size={14} weight="bold" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      <Select
        label="Related books" value="" met={value.length > 0} error={error}
        onChange={(id) => id && onChange((v) => [...v, id].slice(0, 12))}
        options={[["", options.length ? "Add a related book" : "No other books to add"], ...options.map((b) => [b.id, b.title])]}
      />
    </div>
  );
}

export function Store({ form, set, err, book }) {
  const m = form.merchandising;
  return (
    <div className="space-y-4">
      <Card icon={Storefront} title="In the shop">
        <Switch label="Featured" hint="Highlight this book" checked={m.isFeatured} onChange={set("merchandising.isFeatured")} />
        <Switch label="New arrival" checked={m.isNewArrival} onChange={set("merchandising.isNewArrival")} />
        <Switch label="Sold on its own" hint="Off = only inside bundles" checked={m.soldIndividually} onChange={set("merchandising.soldIndividually")} />
        <Grid>
          <TextField label="Badge" optional maxLength={30} placeholder="e.g. New" value={m.badge} onChange={set("merchandising.badge")} />
          <NumberField label="Display position" hint="Lower shows first" value={m.position} onChange={set("merchandising.position")} error={err("merchandising.position")} />
        </Grid>
        <RelatedBooks value={m.relatedBooks} onChange={set("merchandising.relatedBooks")} currentId={book?.id} error={err("merchandising.relatedBooks")} />
      </Card>
      <Card icon={Star} title="Reviews on the book page" text="The star rating and the number of ratings always show. Only buyers can write reviews.">
        <Switch label="Show written reviews" hint="Lists them one by one under the book" checked={m.showReviews} onChange={set("merchandising.showReviews")} />
        {m.showReviews && (
          <NumberField label="How many reviews to show" hint="The newest ones, from 1 to 50" maxLength={2} value={m.reviewsShown} onChange={set("merchandising.reviewsShown")} error={err("merchandising.reviewsShown")} />
        )}
      </Card>
      <Card icon={MagnifyingGlass} title="Search and link">
        <TextField label="Link name (slug)" optional autoCapitalize="none" spellCheck={false} maxLength={90} value={form.slug} onChange={set("slug")} error={err("slug")} hint={book?.publishedAt ? "Careful: changing this breaks links already shared." : "Leave empty to make it from the title."} />
        <TextField label="Search title" optional maxLength={70} value={form.seo.metaTitle} onChange={set("seo.metaTitle")} error={err("seo.metaTitle")} />
        <TextArea label="Search description" max={170} rows={2} value={form.seo.metaDescription} onChange={set("seo.metaDescription")} error={err("seo.metaDescription")} />
      </Card>
      <Card icon={NotePencil} title="Private notes" text="Only admins see these.">
        <InternalLinkField value={form.internalLink} onChange={set("internalLink")} error={err("internalLink")} />
        <TextArea label="Internal notes" max={2000} value={form.internalNotes} onChange={set("internalNotes")} />
      </Card>
    </div>
  );
}
