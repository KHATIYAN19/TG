import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";

import { caseFilesAdminHttp as api, errMsg } from "../arena/api";
import { Badge, Button, Card, EmptyState, Field, Spinner, Toggle, inputClass } from "../arena/ui";
import { LoadError, useConfirm } from "./caseAdmin/ui.jsx";

const when = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/* Reviews sent from /cases/reviews. New ones are hidden; the admin publishes, orders and deletes them. */
export default function AdminCaseReviews() {
  const [reviews, setReviews] = useState(null);
  const [limit, setLimit] = useState("6");
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState("");
  const [dragId, setDragId] = useState("");
  const [saving, setSaving] = useState(false);
  const ask = useConfirm();

  const load = useCallback(
    () => api.get("/reviews").then(({ data }) => { setReviews(data.data.reviews); setLimit(String(data.data.limit)); setAuto(data.data.autoPublish); setError(""); }).catch((e) => setError(errMsg(e))),
    []
  );
  useEffect(() => { load(); }, [load]);

  const publish = (r, on) => api.put(`/reviews/${r.id}`, { published: on }).then(load).catch((e) => toast.error(errMsg(e)));
  const remove = async (r) => {
    if (!(await ask({ title: "Delete this review for good?", danger: true, confirmLabel: "Delete", body: <p>The review from {r.name} will be removed from the database. This can't be undone.</p> }))) return;
    api.delete(`/reviews/${r.id}`).then(load).catch((e) => toast.error(errMsg(e)));
  };
  const reorder = async (next) => {
    const before = reviews;
    setReviews(next);
    try {
      await api.put("/reviews/reorder", { ids: next.map((r) => r.id) });
    } catch (e) {
      setReviews(before);
      toast.error(errMsg(e));
    }
  };
  const move = (i, dir) => {
    if (!reviews[i + dir]) return;
    const next = [...reviews];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    reorder(next);
  };
  const drop = (id) => {
    if (!dragId || dragId === id) return setDragId("");
    const next = [...reviews];
    next.splice(reviews.findIndex((r) => r.id === id), 0, next.splice(reviews.findIndex((r) => r.id === dragId), 1)[0]);
    setDragId("");
    reorder(next);
  };
  const toggleAuto = async (on) => {
    setAuto(on);
    try {
      await api.put("/reviews/settings", { autoPublish: on });
      toast.success(on ? "New reviews will be published automatically." : "New reviews will wait for you to publish them.");
    } catch (e) {
      setAuto(!on);
      toast.error(errMsg(e));
    }
  };
  const saveLimit = async () => {
    setSaving(true);
    try {
      await api.put("/reviews/settings", { limit: Number(limit) });
      toast.success("Saved.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const shown = reviews?.filter((r) => r.published).length || 0;
  return (
    <div className="space-y-5">
      {ask.dialog}
      <Card className="p-5">
        <h2 className="text-base font-semibold">Reviews on /cases</h2>
        <p className="mt-1 text-sm text-stone-500">
          Unless automatic publishing is on, new reviews arrive hidden and you publish the ones you want. /cases shows the first published reviews in this order, up to the number below. The first 10 appear as cards; any beyond 10 are summed up in one message (a message with no numbers). Visitors write at <b>/cases/reviews</b>. Only name, stars and comment are ever shown; email stays here.
        </p>
        <div className="mt-2">
          <Toggle checked={auto} onChange={toggleAuto} label="Publish new reviews automatically" description={auto ? "On: a new review goes live on /cases as soon as it is sent, at the top. Hide or delete any you don't want." : "Off: a new review stays hidden until you publish it."} />
        </div>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <div className="w-40">
            <Field label="Show up to" htmlFor="rv-limit">
              <input id="rv-limit" type="number" min={1} max={50} className={inputClass()} value={limit} onChange={(e) => setLimit(e.target.value)} />
            </Field>
          </div>
          <Button onClick={saveLimit} loading={saving}>Save</Button>
          {reviews && <p className="pb-2 text-sm text-stone-500">{shown} published{shown > Number(limit) ? `, only the first ${limit} are shown` : ""}</p>}
        </div>
      </Card>

      {error ? <LoadError message={error} retry={load} /> : !reviews ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : !reviews.length ? (
        <EmptyState title="No reviews yet">When someone sends one from /cases/reviews it will appear here, hidden until you publish it.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {reviews.map((r, i) => (
            <li key={r.id} draggable onDragStart={() => setDragId(r.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(r.id)} onDragEnd={() => setDragId("")} className={dragId === r.id ? "opacity-50" : ""}>
              <Card className="flex flex-wrap items-start gap-4 p-4">
                <GripVertical size={18} className="mt-1 hidden shrink-0 cursor-grab text-stone-400 sm:block" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.name}</span>
                    <span className="text-amber-600" aria-label={`${r.stars} stars`}>{"★".repeat(r.stars)}<span className="text-stone-300">{"★".repeat(5 - r.stars)}</span></span>
                    <Badge tone={r.published ? "emerald" : "slate"}>{r.published ? "Published" : "Hidden"}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-stone-500">{r.email} · {when(r.createdAt)}</p>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{r.comment}</p>
                </div>
                <Toggle checked={r.published} onChange={(on) => publish(r, on)} label={r.published ? "Shown on /cases" : "Hidden"} />
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move earlier"><ArrowUp size={16} /></Button>
                  <Button variant="ghost" size="sm" disabled={i === reviews.length - 1} onClick={() => move(i, 1)} aria-label="Move later"><ArrowDown size={16} /></Button>
                  <Button variant="ghost" size="sm" onClick={() => remove(r)} aria-label="Delete"><Trash2 size={16} /></Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
