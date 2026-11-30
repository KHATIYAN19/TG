import { useEffect, useState } from "react";

import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Spinner } from "../ui/index.jsx";
import { useSubmit } from "../../hooks/useSubmit.js";
import { adminApi } from "../lib/api.js";
import { humanize, NumberField, Select, TextField } from "./fields.jsx";
import Modal from "../ui/Modal.jsx";

export function ConfirmDialog({ title, text, confirmLabel, onConfirm, onClose }) {
  const { busy, failure, run } = useSubmit();
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-muted">{text}</p>
      {failure && <div className="mt-3"><ErrorNote error={failure} /></div>}
      <div className="mt-5 flex gap-3">
        <Button type="button" variant="outline" block onClick={onClose}>Cancel</Button>
        <Button type="button" block busy={busy} onClick={() => run(async () => { await onConfirm(); onClose(); })}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

/* A server error with everything it said: missing fields, and bundles that stand in the way. */
export function ErrorNote({ error }) {
  return (
    <Alert retryAfter={error.retryAfter}>
      {error.message}
      {error.issues?.length > 0 && <ul className="mt-1 list-disc pl-4 font-semibold">{error.issues.map((i) => <li key={`${i.path}${i.message}`}>{i.message}</li>)}</ul>}
      {error.bundles?.length > 0 && <ul className="mt-1 list-disc pl-4 font-semibold">{error.bundles.map((b) => <li key={b.id}>Bundle: {b.title}</li>)}</ul>}
    </Alert>
  );
}

export function DeleteDialog({ book, onDone, onClose, remove = adminApi.deleteBook }) {
  const [typed, setTyped] = useState("");
  const { busy, failure, run } = useSubmit();
  // Orders and downloads point at a sold one, so the server keeps it. Say so before anyone types.
  if ((book.unitsSold ?? book.stats?.unitsSold) > 0) {
    return (
      <Modal title="Can't delete this" onClose={onClose}>
        <p className="text-muted">“{book.title}” has been ordered, so it is kept for those orders. Move it to the trash or archive it to take it out of the store.</p>
        <Button type="button" variant="outline" block className="mt-5" onClick={onClose}>Close</Button>
      </Modal>
    );
  }
  return (
    <Modal title="Delete permanently?" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => { e.preventDefault(); run(async () => { await remove(book.id, typed.trim()); await onDone(); onClose(); }); }}
      >
        <p className="text-muted">“{book.title}” and its files will be removed. This cannot be undone.</p>
        <p className="text-sm">Type <code className="break-all rounded bg-surface-2 px-1.5 py-0.5 font-bold">{book.slug}</code> to confirm.</p>
        {failure && <ErrorNote error={failure} />}
        <TextField label="Confirmation" autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} onChange={setTyped} />
        <Button variant="danger" block busy={busy} disabled={typed.trim() !== book.slug}>Delete permanently</Button>
      </form>
    </Modal>
  );
}

export function StockDialog({ book, current, onDone, onClose, save = adminApi.setStock }) {
  const [mode, setMode] = useState("add");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const { busy, errors, failure, run } = useSubmit();
  const amount = Number(quantity);

  const submit = (event) => {
    event.preventDefault();
    const bad = {};
    if (!/^\d+$/.test(quantity) || (mode !== "set" && amount === 0)) bad.quantity = "Enter a whole number";
    if (reason.trim().length < 3) bad.reason = "Say why the stock is changing";
    run(async () => {
      const result = await save(book.id, { mode: mode === "set" ? "set" : "add", quantity: mode === "remove" ? -amount : amount, reason });
      await onDone(result.stock);
      onClose();
    }, bad);
  };

  const after = /^\d+$/.test(quantity) ? (mode === "set" ? amount : current + (mode === "remove" ? -amount : amount)) : null;

  return (
    <Modal title="Update stock" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-muted">{book.title}: <strong className="text-ink">{current}</strong> in stock</p>
        {failure && <ErrorNote error={failure} />}
        <Select label="What happened" value={mode} onChange={setMode} options={[["add", "Add new stock"], ["remove", "Remove stock"], ["set", "Set exact count"]]} />
        <NumberField label="Quantity" value={quantity} onChange={setQuantity} error={errors.quantity} hint={after !== null && after >= 0 ? `New stock: ${after}` : undefined} />
        <TextField label="Reason" maxLength={200} placeholder="e.g. New print run arrived" value={reason} onChange={setReason} error={errors.reason} />
        <Button block busy={busy}>Save stock</Button>
      </form>
    </Modal>
  );
}

const describe = (entry) => {
  const d = entry.details || {};
  if (entry.action === "stock") return `Stock ${d.from} → ${d.to}: ${d.reason}`;
  if (d.fields?.length) return `Changed: ${d.fields.slice(0, 8).join(", ")}${d.fields.length > 8 ? "…" : ""}`;
  return d.fileName || "";
};

export function HistoryDialog({ book, onClose, history = adminApi.history }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    history(book.id).then((r) => setState({ history: r.history }), (error) => setState({ error }));
  }, [book.id]);

  return (
    <Modal title="History" onClose={onClose} wide>
      {state.loading && <Spinner />}
      {state.error && <ErrorNote error={state.error} />}
      <ol className="space-y-3">
        {state.history?.map((h, i) => (
          <li key={i} className="rounded-lg border border-line p-3 text-sm">
            <p className="font-extrabold">{humanize(h.action)}</p>
            {describe(h) && <p className="break-words text-muted">{describe(h)}</p>}
            <p className="text-muted">{h.by?.name || "Deleted user"} · {new Date(h.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
          </li>
        ))}
        {state.history?.length === 0 && <li className="text-muted">No changes yet.</li>}
      </ol>
    </Modal>
  );
}
