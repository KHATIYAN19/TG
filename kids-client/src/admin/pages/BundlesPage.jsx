/* Bundles: printed or printable sets of books sold for one price. */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, ArrowSquareOut, ArrowUUpLeft, Copy, Eye, EyeSlash, Package, PencilSimple, Plus, Star, Trash } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { StatusPill } from "../components/Badges.jsx";
import { KIND_NAME } from "../components/BundleBooks.jsx";
import { ConfirmDialog, DeleteDialog, ErrorNote } from "../components/dialogs.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { Badge, Empty, Menu, MenuDivider, MenuItem, PageHeader, Pagination, SearchInput, TableSkeleton, Tabs, Thumb, date, useRowLink } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const TABS = [["", "All"], ["published", "Published"], ["draft", "Drafts"], ["archived", "Archived"], ["trash", "Trash"]];

const fetcher = ({ tab, search, format, page }) =>
  adminApi.bundles({ search, format, page, sort: "updated", ...(tab === "trash" ? { trash: "true" } : { status: tab }) });

/* A published bundle with offer dates may not be on show today. */
const offerBadge = ({ status, offer }) => {
  const now = Date.now();
  if (offer?.endsAt && new Date(offer.endsAt) <= now) return <Badge tone="red">Offer ended {date(offer.endsAt)}</Badge>;
  if (offer?.startsAt && new Date(offer.startsAt) > now) return <Badge tone="blue">Starts {date(offer.startsAt)}</Badge>;
  return offer?.endsAt && status === "published" ? <Badge tone="amber">Ends {date(offer.endsAt)}</Badge> : null;
};

const setsLeft = (b) => (b.kind === "digital" ? "Download" : b.pricing.physical.stock === null ? "No limit" : b.pricing.physical.stock);

export default function BundlesPage() {
  const list = useList(fetcher, { tab: "", search: "", format: "", page: 1 });
  const { query, data, loading, failure } = list;
  const rowLink = useRowLink();
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null);
  useEffect(() => { document.title = `Bundles | ${PRODUCT.name} admin`; }, []);

  const act = useCallback(async (task) => {
    setError(null);
    try { await task(); await list.load(); } catch (e) { setError(e); window.scrollTo(0, 0); }
  }, [list]);

  const bundles = data?.bundles || [];

  return (
    <div className="space-y-5">
      <PageHeader title="Bundles" text="Two or more books sold together for one price: a printed set or a printable one."
        actions={<Button to="/admin/bundles/new"><Plus size={16} weight="bold" aria-hidden="true" /> New bundle</Button>} />
      {(failure || error) && <ErrorNote error={failure || error} />}

      <section className="card overflow-hidden">
        <Tabs label="Status" value={query.tab} onChange={(tab) => list.filter({ tab })} items={TABS} />
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchInput label="Search bundles" placeholder="Search title or SKU" value={list.search} onChange={list.setSearch} className="min-w-56 flex-1" />
          <select aria-label="Kind" className="field !w-auto" value={query.format} onChange={(e) => list.filter({ format: e.target.value })}>
            <option value="">All kinds</option>
            <option value="physical">Printed sets</option>
            <option value="digital">Printable sets</option>
          </select>
        </div>

        {loading && !data && <TableSkeleton rows={4} />}
        {!loading && !failure && bundles.length === 0 && (
          <Empty icon={Package} title="No bundles here" text="Choose two or more books and sell them for one price.">
            <Button to="/admin/bundles/new" size="sm">New bundle</Button>
          </Empty>
        )}
        {bundles.length > 0 && (
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <table className="table">
              <thead><tr><th>Bundle</th><th>Kind</th><th>Status</th><th className="!text-right">Price</th><th>Sets</th><th className="!text-right">Sold</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {bundles.map((b) => {
                  const price = b.pricing[b.kind];
                  const trashed = Boolean(b.deletedAt);
                  return (
                    <tr key={b.id} {...(trashed ? {} : rowLink(`/admin/bundles/${b.id}`))}>
                      <td data-label="Bundle">
                        <span className="flex items-start gap-3 text-left">
                          <Thumb cover={b.cover} size="lg" />
                          <span className="min-w-0">
                            {trashed
                              ? <strong className="block break-words text-[15px] font-semibold">{b.title}</strong>
                              : <Link to={`/admin/bundles/${b.id}`} className="block break-words text-[15px] font-semibold hover:text-primary">{b.isFeatured && <Star size={13} weight="fill" className="mr-1 inline text-primary" aria-label="Featured" />}{b.title}</Link>}
                            <span className="block text-xs text-muted">{b.bookCount} books: {b.bookTitles.join(", ")}</span>
                            <span className="mt-1.5 flex gap-1">{b.bookCovers.map((x) => <span key={x.id} title={x.title}><Thumb cover={x.cover} size="sm" /></span>)}</span>
                            {b.needsAttention && <span className="mt-1.5 block"><Badge tone="red">Needs attention: open to fix</Badge></span>}
                          </span>
                        </span>
                      </td>
                      <td data-label="Kind"><Badge tone={b.kind === "digital" ? "purple" : "blue"}>{KIND_NAME[b.kind] === "printed" ? "Printed" : "Printable"}</Badge></td>
                      <td data-label="Status"><span className="flex flex-wrap gap-1.5"><StatusPill status={trashed ? "trash" : b.status} />{!trashed && offerBadge(b)}</span></td>
                      <td data-label="Price" className="num text-right"><span><strong>{rupees(price.pricePaise)}</strong>{price.savingsPaise > 0 && <span className="block text-xs text-success">Saves {price.savingsPercent}%</span>}</span></td>
                      <td data-label="Sets" className="num">{setsLeft(b)}</td>
                      <td data-label="Sold" className="num text-right">{b.unitsSold}</td>
                      <td data-label="Actions" className="text-right">
                        <Menu label={`Actions for ${b.title}`}>
                          {trashed ? (
                            <>
                              <MenuItem Icon={ArrowUUpLeft} onClick={() => act(() => adminApi.bundleAction(b.id, "restore"))}>Restore</MenuItem>
                              <MenuItem Icon={Trash} danger onClick={() => setDialog({ type: "delete", bundle: b })}>Delete permanently</MenuItem>
                            </>
                          ) : (
                            <>
                              <MenuItem Icon={PencilSimple} to={`/admin/bundles/${b.id}`}>Edit</MenuItem>
                              {b.status === "published"
                                ? <MenuItem Icon={EyeSlash} onClick={() => act(() => adminApi.bundleAction(b.id, "unpublish"))}>Unpublish</MenuItem>
                                : <MenuItem Icon={Eye} onClick={() => act(() => adminApi.bundleAction(b.id, "publish"))}>Publish</MenuItem>}
                              {b.status === "published" && <MenuItem Icon={ArrowSquareOut} onClick={() => window.open(`/bundles/${b.slug}`, "_blank", "noopener")}>View in shop</MenuItem>}
                              <MenuItem Icon={Star} onClick={() => act(() => adminApi.bulkBundles([b.id], b.isFeatured ? "unfeature" : "feature"))}>{b.isFeatured ? "Stop featuring" : "Feature"}</MenuItem>
                              <MenuItem Icon={Copy} onClick={() => act(() => adminApi.bundleAction(b.id, "duplicate"))}>Duplicate</MenuItem>
                              {b.status !== "archived" && <MenuItem Icon={Archive} onClick={() => act(() => adminApi.bundleAction(b.id, "archive"))}>Archive</MenuItem>}
                              <MenuDivider />
                              <MenuItem Icon={Trash} danger onClick={() => setDialog({ type: "trash", bundle: b })}>Move to trash</MenuItem>
                            </>
                          )}
                        </Menu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>

      {dialog?.type === "trash" && <ConfirmDialog title="Move to trash?" text={`“${dialog.bundle.title}” leaves the shop. You can restore it later.`} confirmLabel="Move to trash"
        onConfirm={async () => { await adminApi.trashBundle(dialog.bundle.id); await list.load(); }} onClose={() => setDialog(null)} />}
      {dialog?.type === "delete" && <DeleteDialog book={dialog.bundle} remove={adminApi.deleteBundle} onDone={() => list.load()} onClose={() => setDialog(null)} />}
    </div>
  );
}
