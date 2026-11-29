import { useState } from "react";

import Checkbox from "../../components/ui/Checkbox.jsx";
import { useSubmit } from "../../hooks/useSubmit.js";
import { rupees } from "../../lib/money.js";
import { ErrorNote } from "../components/dialogs.jsx";
import { TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import Modal from "../ui/Modal.jsx";

const OWED = ["requested", "failed"];

/*
  Permanent delete of one order or several, with its payment record. One order: type its ID. Several: type DELETE.
  onDone(message, failures) runs after anything was removed.
*/
export default function DeleteOrders({ orders, onDone, onClose }) {
  const one = orders.length === 1 ? orders[0] : null;
  const word = one ? one.orderId : "DELETE";
  const [typed, setTyped] = useState("");
  const [ack, setAck] = useState(false);
  const { busy, failure, run } = useSubmit();

  const live = orders.filter((o) => o.status === "paid" && o.payment.mode === "live" && o.amountPaise > 0);
  const owed = orders.filter((o) => OWED.includes(o.refund?.status));
  const downloads = orders.filter((o) => o.status === "paid" && o.kind !== "physical" && !o.access.revokedAt);
  const sending = orders.filter((o) => ["awaiting_address", "placed", "packed", "shipped"].includes(o.delivery?.status));

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      if (one) {
        const r = await adminApi.deleteOrder(one.orderId, { confirm: typed.trim(), acknowledgeRefundOwed: ack });
        onDone(r.message, []);
      } else {
        const r = await adminApi.bulkDeleteOrders({ orderIds: orders.map((o) => o.orderId), confirm: typed.trim(), acknowledgeRefundOwed: ack });
        onDone(r.done ? `${r.done} deleted for good.` : "", r.results.filter((x) => !x.ok));
      }
      onClose();
    });
  };

  return (
    <Modal title={one ? "Delete this order and its payment?" : `Delete ${orders.length} orders and their payments?`} onClose={onClose}>
      <form noValidate onSubmit={submit} className="space-y-3">
        <p>This <strong>cannot be undone</strong> and <strong>does not refund any money</strong>. A short log keeps the order ID, amount, payment ID and who deleted it.</p>
        {live.length > 0 && <Alert>Real money: {live.length} live payment{live.length > 1 ? "s" : ""} worth {rupees(live.reduce((t, o) => t + o.amountPaise, 0))}. Your accounts and tax filings may need these records.</Alert>}
        {downloads.length > 0 && <Alert tone="warning">{downloads.length === 1 ? "The buyer loses" : `${downloads.length} orders' buyers lose`} access to the downloads.</Alert>}
        {sending.length > 0 && <Alert tone="warning">{sending.length === 1 ? "A printed order" : `${sending.length} printed orders`} still in progress will disappear from your delivery list and the buyer's account.</Alert>}
        {owed.length > 0 && (
          <div className="rounded-lg border border-line bg-danger-soft p-3">
            <Checkbox checked={ack} onChange={setAck}>A refund of {rupees(owed.reduce((t, o) => t + o.refund.amountPaise, 0))} is still owed. Delete anyway; I will handle it myself.</Checkbox>
          </div>
        )}
        <TextField label={`Type ${word} to confirm`} autoComplete="off" spellCheck={false} autoCapitalize="characters" value={typed} onChange={setTyped} />
        {failure && <ErrorNote error={failure} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Keep</Button>
          <Button variant="danger" busy={busy} disabled={typed.trim() !== word || (owed.length > 0 && !ack)}>Delete permanently</Button>
        </div>
      </form>
    </Modal>
  );
}
