import { useState } from "react";
import { Coins, PencilSimple, Plus } from "@phosphor-icons/react";

import Button from "../ui/Button.jsx";
import { Facts, Panel } from "../ui/index.jsx";
import { money, profitTone, SPEND_PARTS } from "./meta.js";
import SpendDialog from "./SpendDialog.jsx";

/* The order page's money box: what we kept, what we spent, what is left. */
export default function SpendPanel({ order, onSaved }) {
  const [open, setOpen] = useState(false);
  const { spend, salesPaise } = order;
  const profit = salesPaise - (spend?.totalPaise || 0);
  return (
    <Panel icon={Coins} title="Spend and profit" text="Only admins see this"
      actions={<Button type="button" variant={spend ? "outline" : "primary"} size="sm" onClick={() => setOpen(true)}>
        {spend ? <><PencilSimple size={14} aria-hidden="true" /> Edit</> : <><Plus size={14} weight="bold" aria-hidden="true" /> Add spend</>}
      </Button>}>
      <Facts rows={[
        ["Sale kept", money(salesPaise)],
        ...(spend ? SPEND_PARTS.map(([key, label]) => [label, spend[key] ? money(spend[key]) : null]) : []),
        ["Total spend", spend ? money(spend.totalPaise) : "Not entered"],
        [spend && profit < 0 ? "Loss" : "Profit", spend ? <strong className={profitTone(profit)}>{money(profit)}</strong> : "Add the spend to see it"],
        ["Note", spend?.note],
        ["Entered by", spend?.updatedByName],
      ]} />
      {open && (
        <SpendDialog order={{ orderId: order.orderId, spend, salesPaise, supplierCostPaise: order.fulfilment.supplierCostPaise }}
          onSaved={onSaved} onClose={() => setOpen(false)} />
      )}
    </Panel>
  );
}
