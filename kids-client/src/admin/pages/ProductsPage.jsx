/* Physical products: flash cards, games, puzzles, toys and kits. */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, Copy, Eye, EyeSlash, PencilSimple, Plus, PuzzlePiece, Stack, Star, Trash, ArrowUUpLeft } from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { useCatalogMeta } from "../AdminLayout.jsx";
import { StatusPill, StockPill } from "../components/Badges.jsx";
import { ConfirmDialog, DeleteDialog, ErrorNote, StockDialog } from "../components/dialogs.jsx";
import { adminApi } from "../lib/api.js";
import Button from "../ui/Button.jsx";
import { Empty, Menu, MenuDivider, MenuItem, PageHeader, Pagination, SearchInput, SelectionBar, TableSkeleton, Tabs, Thumb, Toast, useRowLink } from "../ui/index.jsx";
import { useList } from "../ui/useList.js";

const TABS = [["", "All"], ["published", "Published"], ["draft", "Drafts"], ["archived", "Archived"], ["trash", "Trash"]];

const fetcher = ({ tab, search, productType, lowStock, page }) =>
  adminApi.products({
    search, productType, page, sort: "updated",
    ...(tab === "trash" ? { trash: "true" } : { status: tab }),
    ...(lowStock ? { lowStock: "true" } : {}),
  });

const feeText = (c) =>
  !c.allowed ? "Can't be cancelled"
    : c.feeType === "default" ? "Store rule"
      : c.feeType === "none" ? "No fee"
        : c.feeType === "flat" ? `${rupees(c.feeValue)} per item` : `${c.feeValue}%`;

export default function ProductsPage() {
  const meta = useCatalogMeta();
  const list = useList(fetcher, { tab: "", search: "", productType: "", lowStock: false, page: 1 });
  const { query, data, loading, failure } = list;
  const rowLink = useRowLink();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [selected, setSelected] = useState([]);
  useEffect(() => { document.title = `Physical products | ${PRODUCT.name} admin`; }, []);
  useEffect(() => { setSelected([]); }, [query]);

  const act = useCallback(async (task, message) => {
    setError(null);
    try { await task(); setNotice(message); await list.load(); } catch (e) { setError(e); }
  }, [list]);

  const bulk = (action) => act(async () => {
    const r = await adminApi.bulkProducts(selected, action);
    setSelected([]);
    if (r.failed) {
      const why = r.results.filter((x) => !x.ok).map((x) => ({ path: x.id, message: `${data.products.find((p) => p.id === x.id)?.title || x.id}: ${x.message}` }));
      throw Object.assign(new Error(`${r.done} updated, ${r.failed} could not be.`), { issues: why });
    }
  }, "Updated.");

  const products = data?.products || [];
  const trash = query.tab === "trash";
  const all = products.length > 0 && selected.length === products.length;

  return (
    <div className="space-y-5">
      <PageHeader title="Physical products" text="Flash cards, games, puzzles, toys and kits. Printed books are under Books."
        actions={<Button to="/admin/products/new"><Plus size={16} weight="bold" aria-hidden="true" /> Add product</Button>} />
      <Toast message={notice} onClose={() => setNotice("")} />
      {(failure || error) && <ErrorNote error={failure || error} />}

      <section className="card overflow-hidden">
        <Tabs label="Status" value={query.tab} onChange={(tab) => list.filter({ tab })} items={TABS} />
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchInput label="Search products" placeholder="Search name, brand or SKU" value={list.search} onChange={list.setSearch} className="min-w-56 flex-1" />
          <select aria-label="Kind" className="field !w-auto" value={query.productType} onChange={(e) => list.filter({ productType: e.target.value })}>
            <option value="">All kinds</option>
            {(meta?.productTypes || []).map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
          </select>
          <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={query.lowStock} onChange={(e) => list.filter({ lowStock: e.target.checked })} /> Low or no stock</label>
        </div>

        {loading && !data && <TableSkeleton rows={5} />}
        {!loading && !failure && products.length === 0 && (
          <Empty icon={PuzzlePiece} title="No products here" text="Add flash cards, games or toys to sell them in the shop.">
            <Button to="/admin/products/new" size="sm">Add product</Button>
          </Empty>
        )}
        {products.length > 0 && (
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <table className="table">
              <thead><tr>
                <th><input type="checkbox" aria-label="Select all" checked={all} onChange={() => setSelected(all ? [] : products.map((p) => p.id))} /></th>
                <th>Product</th><th>Status</th><th className="!text-right">Price</th><th>Stock</th><th>Cancellation</th><th className="!text-right">Sold</th><th><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} {...rowLink(`/admin/products/${p.id}`)}>
                    <td data-label="Select"><input type="checkbox" aria-label={`Select ${p.title}`} checked={selected.includes(p.id)} onChange={() => setSelected((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))} /></td>
                    <td data-label="Product">
                      <span className="flex items-center gap-3">
                        <Thumb cover={p.cover} />
                        <span className="min-w-0 text-left">
                          <Link to={`/admin/products/${p.id}`} className="block break-words font-semibold hover:text-primary">{p.isFeatured && <Star size={13} weight="fill" className="mr-1 inline text-primary" aria-label="Featured" />}{p.title}</Link>
                          <span className="block text-xs text-muted">{[humanize(p.productType), p.sku, `${p.imageCount + (p.cover ? 1 : 0)} photos`, p.videoCount ? `${p.videoCount} video` : null].filter(Boolean).join(" · ")}</span>
                        </span>
                      </span>
                    </td>
                    <td data-label="Status"><StatusPill status={p.deletedAt ? "trash" : p.status} /></td>
                    <td data-label="Price" className="num text-right"><span><strong>{rupees(p.pricePaise)}</strong>{p.mrpPaise > p.pricePaise && <s className="block text-xs text-muted">{rupees(p.mrpPaise)}</s>}</span></td>
                    <td data-label="Stock"><StockPill state={p.stockState} count={p.stock} /></td>
                    <td data-label="Cancellation">{feeText(p.cancellation)}</td>
                    <td data-label="Sold" className="num text-right">{p.unitsSold}</td>
                    <td data-label="Actions" className="text-right">
                      <Menu label={`Actions for ${p.title}`}>
                        {p.deletedAt ? (
                          <>
                            <MenuItem Icon={ArrowUUpLeft} onClick={() => act(() => adminApi.productAction(p.id, "restore"), "Restored as a draft.")}>Restore</MenuItem>
                            <MenuItem Icon={Trash} danger onClick={() => setDialog({ type: "delete", product: p })}>Delete for good</MenuItem>
                          </>
                        ) : (
                          <>
                            <MenuItem Icon={PencilSimple} to={`/admin/products/${p.id}`}>Edit</MenuItem>
                            {p.status === "published"
                              ? <MenuItem Icon={EyeSlash} onClick={() => act(() => adminApi.productAction(p.id, "unpublish"), "Moved back to draft.")}>Unpublish</MenuItem>
                              : <MenuItem Icon={Eye} onClick={() => act(() => adminApi.productAction(p.id, "publish"), "Published.")}>Publish</MenuItem>}
                            <MenuItem Icon={Stack} onClick={() => setDialog({ type: "stock", product: p })}>Update stock</MenuItem>
                            <MenuItem Icon={Copy} onClick={() => act(() => adminApi.productAction(p.id, "duplicate"), "Copy saved as a draft.")}>Duplicate</MenuItem>
                            {p.status !== "archived" && <MenuItem Icon={Archive} onClick={() => act(() => adminApi.productAction(p.id, "archive"), "Archived.")}>Archive</MenuItem>}
                            <MenuDivider />
                            <MenuItem Icon={Trash} danger onClick={() => setDialog({ type: "trash", product: p })}>Move to trash</MenuItem>
                          </>
                        )}
                      </Menu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={data?.page} pages={data?.pages} total={data?.total} onPage={list.setPage} />
      </section>

      <SelectionBar count={selected.length} onClear={() => setSelected([])}>
        {trash ? <Button type="button" size="sm" onClick={() => bulk("restore")}>Restore</Button> : (
          <>
            <Button type="button" size="sm" onClick={() => bulk("publish")}>Publish</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => bulk("unpublish")}>Unpublish</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => bulk("feature")}>Feature</Button>
            <Button type="button" size="sm" variant="dangerOutline" onClick={() => bulk("trash")}>Trash</Button>
          </>
        )}
      </SelectionBar>

      {dialog?.type === "trash" && <ConfirmDialog title="Move to trash?" text={`“${dialog.product.title}” leaves the shop. You can restore it later.`} confirmLabel="Move to trash"
        onConfirm={async () => { await adminApi.trashProduct(dialog.product.id); setNotice("Moved to the trash."); await list.load(); }} onClose={() => setDialog(null)} />}
      {dialog?.type === "delete" && <DeleteDialog book={dialog.product} remove={adminApi.deleteProduct} onDone={async () => { setNotice("Deleted for good."); await list.load(); }} onClose={() => setDialog(null)} />}
      {dialog?.type === "stock" && <StockDialog book={dialog.product} current={dialog.product.stock} save={adminApi.setProductStock} onDone={async () => { setNotice("Stock updated."); await list.load(); }} onClose={() => setDialog(null)} />}
    </div>
  );
}
