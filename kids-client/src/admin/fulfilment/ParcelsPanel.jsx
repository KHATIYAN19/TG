/* The parcels of one order: how it works, every parcel, and what is still to send. */
import { useState } from "react";
import { Eye, Package, Plus } from "@phosphor-icons/react";

import { rupees } from "../../lib/money.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Empty, Panel } from "../ui/index.jsx";
import ParcelCard from "./ParcelCard.jsx";
import { CancelParcelDialog, CodeDialog, CourierDialog, LinkDialog, NoteDialog, PreviewDialog, StatusDialog } from "./ParcelDialogs.jsx";
import ParcelForm from "./ParcelForm.jsx";

const DIALOGS = { status: StatusDialog, note: NoteDialog, code: CodeDialog, cancel: CancelParcelDialog, link: LinkDialog, courier: CourierDialog, edit: ParcelForm };

export default function ParcelsPanel({ order, onSaved }) {
  const { parcels, lines, canAdd, supplierCostPaise } = order.fulfilment;
  const [dialog, setDialog] = useState(null); // { kind, parcelId?, status? }
  const [warning, setWarning] = useState("");
  const waiting = lines.filter((l) => l.free > 0);
  const saved = (next, note) => { onSaved(next); if (note !== undefined) setWarning(note || ""); };
  const close = () => setDialog(null);
  const target = dialog?.parcelId && parcels.find((p) => p.id === dialog.parcelId);
  const Open = dialog && DIALOGS[dialog.kind];
  // What the buyer paid for items, against what suppliers were paid.
  const sales = order.amountPaise - order.refundedPaise;

  return (
    <Panel icon={Package} title="Parcels" text="Send this order in one or more parcels. The order's delivery step follows them."
      actions={<div className="flex gap-2">
        {parcels.length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setDialog({ kind: "preview" })}><Eye size={14} aria-hidden="true" /> Buyer view</Button>}
        {canAdd && <Button type="button" size="sm" onClick={() => setDialog({ kind: "add" })}><Plus size={14} weight="bold" aria-hidden="true" /> Add parcel</Button>}
      </div>}>
      <div className="space-y-3">
        {warning && <Alert tone="warning">{warning}</Alert>}
        {canAdd && parcels.length > 0 && <Alert tone="info">Still to send: {waiting.map((l) => `${l.title} × ${l.free}`).join(", ")}</Alert>}
        {parcels.length === 0 && (canAdd
          ? <Empty icon={Package} title="No parcels yet" text="Add one for each place you are sending from. Items from one order can be split between Meesho, Shiprocket and your own courier.">
              <Button type="button" onClick={() => setDialog({ kind: "add" })}><Plus size={16} weight="bold" aria-hidden="true" /> Add first parcel</Button>
            </Empty>
          : <p className="text-muted">{order.delivery?.status === "awaiting_address" ? "Parcels can be added once there is a delivery address." : "This order has no parcels."}</p>)}
        <ul className="space-y-3">
          {parcels.map((p) => <ParcelCard key={p.id} order={order} parcel={p} onSaved={saved} open={(kind, status) => setDialog({ kind, parcelId: p.id, status })} />)}
        </ul>
        {supplierCostPaise > 0 && (
          <p className="num border-t border-line pt-3 text-[13px] text-muted">
            Paid to suppliers <strong className="text-ink">{rupees(supplierCostPaise)}</strong> · kept from buyer {rupees(sales)} · difference <strong className="text-ink">{sales >= supplierCostPaise ? rupees(sales - supplierCostPaise) : `− ${rupees(supplierCostPaise - sales)}`}</strong> (before gateway and courier charges)
          </p>
        )}
      </div>
      {dialog?.kind === "add" && <ParcelForm order={order} onSaved={saved} onClose={close} />}
      {dialog?.kind === "preview" && <PreviewDialog order={order} onClose={close} />}
      {Open && target && <Open order={order} parcel={target} status={dialog.status} onSaved={saved} onClose={close} />}
    </Panel>
  );
}
