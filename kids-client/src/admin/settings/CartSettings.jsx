/* Settings for the cart: delivery charge, free delivery, and the rules for cancelling. */
import { Link } from "react-router-dom";
import { ArrowsClockwise, ArrowUUpLeft, ShoppingCart } from "@phosphor-icons/react";

import { rupees, toPaise, toRupeeText } from "../../lib/money.js";
import { MoneyField, NumberField, Select, Switch, TextArea } from "../components/fields.jsx";
import Alert from "../ui/Alert.jsx";
import { Group, Row } from "./layout.jsx";

/* Money is edited as rupee text; a percentage as a plain number. */
export const cartForm = (s) => {
  const c = s.cancellation;
  return {
    shop: { cartEnabled: s.shop.cartEnabled, minOrder: toRupeeText(s.shop.minOrderPaise) },
    delivery: { charge: toRupeeText(s.delivery.chargePaise), freeAbove: toRupeeText(s.delivery.freeAbovePaise) },
    cancellation: {
      buyerCanCancel: c.buyerCanCancel, allowPartial: c.allowPartial, allowAfterShipping: c.allowAfterShipping,
      feeType: c.feeType, feeValue: c.feeType === "flat" ? toRupeeText(c.feeValue) : c.feeType === "percent" ? String(c.feeValue) : "",
      shippedFee: toRupeeText(c.shippedFeePaise),
      refundDeliveryOnFullCancel: c.refundDeliveryOnFullCancel, recoverDeliveryBelowFree: c.recoverDeliveryBelowFree,
      reclaimCouponBelowMinimum: c.reclaimCouponBelowMinimum, policyText: c.policyText || "",
      allowAfterPacking: c.allowAfterPacking, freeCancelHours: String(c.freeCancelHours || 0), maxCancellations: String(c.maxCancellations || 0),
      feeCap: toRupeeText(c.feeCapPaise), requireReason: c.requireReason, restoreCouponOnFullCancel: c.restoreCouponOnFullCancel,
    },
    returns: { ...s.returns, faultReportDays: String(s.returns.faultReportDays || 0), policyText: s.returns.policyText || "" },
  };
};

export const cartProblems = (f) => {
  const out = {};
  const money = [["shop.minOrderPaise", f.shop.minOrder], ["delivery.chargePaise", f.delivery.charge], ["delivery.freeAbovePaise", f.delivery.freeAbove], ["cancellation.shippedFeePaise", f.cancellation.shippedFee]];
  for (const [path, text] of money) if (toPaise(text) === null) out[path] = "Enter an amount like 49 or 999.50";
  const { feeType, feeValue } = f.cancellation;
  if (feeType === "flat" && toPaise(feeValue) === null) out["cancellation.feeValue"] = "Enter an amount";
  if (feeType === "percent" && !(/^\d+$/.test(feeValue) && Number(feeValue) <= 100)) out["cancellation.feeValue"] = "A whole number from 0 to 100";
  if (toPaise(f.cancellation.feeCap) === null) out["cancellation.feeCapPaise"] = "Enter an amount";
  const whole = [["cancellation.freeCancelHours", f.cancellation.freeCancelHours, 720], ["cancellation.maxCancellations", f.cancellation.maxCancellations, 100], ["returns.faultReportDays", f.returns.faultReportDays, 90]];
  for (const [path, v, max] of whole) if (!/^\d*$/.test(v) || Number(v) > max) out[path] = `A whole number up to ${max}`;
  return out;
};

export const cartPayload = (f) => {
  const { feeType, feeValue, shippedFee, feeCap, ...rest } = f.cancellation;
  return {
    shop: { cartEnabled: f.shop.cartEnabled, minOrderPaise: toPaise(f.shop.minOrder) || 0 },
    delivery: { chargePaise: toPaise(f.delivery.charge) || 0, freeAbovePaise: toPaise(f.delivery.freeAbove) || 0 },
    cancellation: {
      ...rest, policyText: rest.policyText.trim(), shippedFeePaise: toPaise(shippedFee) || 0, feeCapPaise: toPaise(feeCap) || 0,
      freeCancelHours: Number(rest.freeCancelHours) || 0, maxCancellations: Number(rest.maxCancellations) || 0,
      feeType, feeValue: feeType === "flat" ? toPaise(feeValue) || 0 : feeType === "percent" ? Number(feeValue) || 0 : 0,
    },
    returns: { ...f.returns, faultReportDays: Number(f.returns.faultReportDays) || 0, policyText: f.returns.policyText.trim() },
  };
};

const change = (form, set, group) => (field) => (value) => set({ [group]: { ...form[group], [field]: value } });

export function CartSettings({ form, set, errors }) {
  const shop = change(form, set, "shop");
  const delivery = change(form, set, "delivery");
  const charge = toPaise(form.delivery.charge) || 0;
  const above = toPaise(form.delivery.freeAbove) || 0;
  return (
    <Group icon={ShoppingCart} id="cart" title="Cart & delivery" text="One delivery charge for each cart order. The single-book “Order printed book” button keeps the charge set on that book.">
      <Row title="Cart" text="Buy several books and products in one payment.">
        <Switch label="Let buyers order from the cart" checked={form.shop.cartEnabled} onChange={shop("cartEnabled")} />
        <MoneyField label="Smallest cart order (0 = no minimum)" value={form.shop.minOrder} onChange={shop("minOrder")} error={errors["shop.minOrderPaise"]} />
      </Row>
      <Row title="Delivery charge" text="Free delivery is judged on the items' total, before any coupon.">
        <MoneyField label="Charge per order (0 = always free)" value={form.delivery.charge} onChange={delivery("charge")} error={errors["delivery.chargePaise"]} />
        <MoneyField label="Free delivery from (0 = never)" value={form.delivery.freeAbove} onChange={delivery("freeAbove")} error={errors["delivery.freeAbovePaise"]} />
        <Alert tone="info">{!charge ? "Delivery is free on every cart order." : above ? `Buyers pay ${rupees(charge)} delivery below ${rupees(above)}, and nothing from ${rupees(above)}.` : `Every cart order pays ${rupees(charge)} delivery.`}</Alert>
      </Row>
      <Row title="Coupons in the cart" text="To advertise a code with “Add ₹X more to use this”, switch on “Show in the cart” on the coupon.">
        <p><Link className="link" to="/admin/coupons">Manage coupons</Link></p>
      </Row>
    </Group>
  );
}

export function ReturnSettings({ form, set, errors }) {
  const r = change(form, set, "returns");
  const f = form.returns;
  return (
    <Group icon={ArrowsClockwise} id="returns" title="Refunds & replacements" text="After delivery. Days and fees are set on each product and book; 0 days means not offered. You approve or reject every request.">
      <Row title="Requests" text="Off stops new requests on every order. Otherwise each order keeps the rules and the item's policy from when it was placed.">
        <Switch label="Buyers can ask for a refund or replacement" checked={f.enabled} onChange={r("enabled")} />
      </Row>
      {f.enabled && (
        <>
          <Row title="Damaged or wrong items" text="Buyers choose the reason themselves, so check it before approving. You can still charge the fee when approving.">
            <Switch label="No fee when the reason is our mistake" hint="Damaged, defective, wrong, missing parts or not as described." checked={f.waiveFeeForFault} onChange={r("waiveFeeForFault")} />
            <NumberField label="Accept these reports on every item for this many days (0 = only as each item allows)" value={f.faultReportDays} onChange={r("faultReportDays")} error={errors["returns.faultReportDays"]} />
            {Number(f.faultReportDays) === 0 && <Alert tone="warning">With 0, an item set to “no refund, no replacement” can't be reported online even if it arrives broken. Indian e-commerce rules don't let a seller refuse defective goods, so check this with your adviser.</Alert>}
          </Row>
          <Row title="Delivery and coupons">
            <Switch label="Take back a coupon if the kept items drop below its minimum" checked={f.reclaimCouponBelowMinimum} onChange={r("reclaimCouponBelowMinimum")} />
            <Switch label="Return the delivery charge when everything comes back faulty" checked={f.refundDeliveryOnFaultReturn} onChange={r("refundDeliveryOnFaultReturn")} />
          </Row>
          <Row title="Policy note" text="Shown in the request form.">
            <TextArea label="Note" rows={3} max={1000} value={f.policyText} onChange={r("policyText")} />
          </Row>
        </>
      )}
    </Group>
  );
}

export function CancellationSettings({ form, set, errors }) {
  const c = change(form, set, "cancellation");
  const f = form.cancellation;
  return (
    <Group icon={ArrowUUpLeft} id="cancellation" title="Cancellation" text="“Buyers can cancel” applies to every order at once: off removes the cancel button. The other rules are saved with each order, so changes to them apply to new orders only.">
      <Row title="Who can cancel" text="You can always cancel from the order page. Orders already delivered can't be cancelled.">
        <Switch label="Buyers can cancel" checked={f.buyerCanCancel} onChange={c("buyerCanCancel")} />
        {f.buyerCanCancel && (
          <>
            <Switch label="Allow cancelling some items" hint="Off = only the whole order." checked={f.allowPartial} onChange={c("allowPartial")} />
            <Switch label="Allow cancelling after the order is packed" hint="Off = only before packing." checked={f.allowAfterPacking} onChange={c("allowAfterPacking")} />
            {f.allowAfterPacking && <Switch label="Allow cancelling after the parcel is sent" checked={f.allowAfterShipping} onChange={c("allowAfterShipping")} />}
            <NumberField label="Times a buyer may cancel on one order (0 = no limit)" value={f.maxCancellations} onChange={c("maxCancellations")} error={errors["cancellation.maxCancellations"]} />
            <Switch label="Ask for a reason" hint="Buyers must say why they are cancelling." checked={f.requireReason} onChange={c("requireReason")} />
          </>
        )}
      </Row>
      <Row title="Cancellation fee" text="The store rule. A product can set its own on its edit page. A printed book with its own fee keeps that fee.">
        <Select label="Fee" value={f.feeType} onChange={(v) => set({ cancellation: { ...f, feeType: v, feeValue: "" } })} options={[["none", "No fee"], ["flat", "Fixed amount per item"], ["percent", "Percent of the item's price"]]} />
        {f.feeType === "flat" && <MoneyField label="Fee per item" value={f.feeValue} onChange={c("feeValue")} error={errors["cancellation.feeValue"]} />}
        {f.feeType === "percent" && <NumberField label="Fee (%)" value={f.feeValue} onChange={c("feeValue")} error={errors["cancellation.feeValue"]} />}
        <MoneyField label="Extra fee after the parcel is sent (once per cancellation)" value={f.shippedFee} onChange={c("shippedFee")} error={errors["cancellation.shippedFeePaise"]} />
        <NumberField label="No fee for this many hours after paying (0 = off)" value={f.freeCancelHours} onChange={c("freeCancelHours")} error={errors["cancellation.freeCancelHours"]} />
        <MoneyField label="Most fees one order can lose (0 = no limit)" value={f.feeCap} onChange={c("feeCap")} error={errors["cancellation.feeCapPaise"]} />
        <p className="text-[13px] text-muted">A fee is never more than the money being returned. No fee is charged when the store cancels (unless you choose to), or when stock ran out.</p>
      </Row>
      <Row title="Delivery and coupons" text="What happens to them when a buyer cancels. A coupon can override the coupon rule on the Coupons page.">
        <Switch label="Give the coupon use back when the whole order is cancelled" checked={f.restoreCouponOnFullCancel} onChange={c("restoreCouponOnFullCancel")} />
        <Switch label="Return delivery on a full cancel" hint="Only before the parcel is sent." checked={f.refundDeliveryOnFullCancel} onChange={c("refundDeliveryOnFullCancel")} />
        <Switch label="Charge delivery if the kept items drop below free delivery" hint="Taken from the refund." checked={f.recoverDeliveryBelowFree} onChange={c("recoverDeliveryBelowFree")} />
        <Switch label="Take back a coupon if the kept items drop below its minimum" hint="Taken from the refund." checked={f.reclaimCouponBelowMinimum} onChange={c("reclaimCouponBelowMinimum")} />
      </Row>
      <Row title="Extra policy note" text="Shown to buyers in the cart and at checkout.">
        <TextArea label="Note" rows={3} max={1000} value={f.policyText} onChange={c("policyText")} />
      </Row>
    </Group>
  );
}
