import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  ArrowsClockwise, ArrowUUpLeft, Books, ClockCounterClockwise, Copy, CreditCard, DownloadSimple, EnvelopeSimple, MapPin, NotePencil, PencilSimple, Phone, Trash, Truck, User, XCircle,
} from "@phosphor-icons/react";

import { PRODUCT } from "../../config/product.js";
import { rupees } from "../../lib/money.js";
import { humanize } from "../../lib/text.js";
import { ConfirmDialog, ErrorNote } from "../components/dialogs.jsx";
import { TextArea } from "../components/fields.jsx";
import ParcelsPanel from "../fulfilment/ParcelsPanel.jsx";
import { adminApi } from "../lib/api.js";
import Activity from "../orders/Activity.jsx";
import CancelItemsDialog from "../orders/CancelItemsDialog.jsx";
import { Cancellations } from "../orders/CartPanels.jsx";
import RequestCard from "../returns/RequestCard.jsx";
import DeleteOrders from "../orders/DeleteOrders.jsx";
import SpendPanel from "../finance/SpendPanel.jsx";
import { EditBuyer, EditDelivery, RevokeDialog, StepDialog } from "../orders/dialogs.jsx";
import Progress from "../orders/Progress.jsx";
import { amount, Fulfilment, KindBadge, ModeBadge, PaymentBadge, RefundBadge, REFUND } from "../orders/status.jsx";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Avatar, Badge, dateTime, Facts, Menu, MenuDivider, MenuItem, PageHeader, Panel, Spinner, Thumb } from "../ui/index.jsx";

const NEXT_LABEL = { packed: "Mark packed", shipped: "Mark shipped", delivered: "Mark delivered" };

const CopyButton = ({ text, label }) => {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={label} title={done ? "Copied" : label} onClick={() => navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}
      className="inline-grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-ink">
      <Copy size={15} weight={done ? "fill" : "regular"} aria-hidden="true" />
    </button>
  );
};

function Note({ order, onSaved, onError }) {
  const [text, setText] = useState(order.adminNote);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText(order.adminNote); }, [order.adminNote]);
  const save = async () => {
    setBusy(true);
    try { const r = await adminApi.updateOrder(order.orderId, { adminNote: text.trim() }); onSaved(r.order); } catch (e) { onError(e); } finally { setBusy(false); }
  };
  return (
    <Panel icon={NotePencil} title="Private note" text="Only admins see this">
      <div className="space-y-3">
        <TextArea label="Note" max={2000} value={text} onChange={setText} />
        {text.trim() !== order.adminNote && <Button type="button" size="sm" busy={busy} onClick={save}>Save note</Button>}
      </div>
    </Panel>
  );
}

export default function OrderPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState("");
  const [dialog, setDialog] = useState(null);

  const load = useCallback(() => adminApi.order(orderId).then((r) => setOrder(r.order), setFailure), [orderId]);
  useEffect(() => { setOrder(null); setFailure(null); load(); }, [load]);
  useEffect(() => { document.title = `Order ${orderId} | ${PRODUCT.name} admin`; }, [orderId]);

  const saved = (next) => { setOrder(next); setFailure(null); };

  /* A one-tap action: do it, then show what the order says now (even if it failed). */
  const act = async (key, work) => {
    setBusy(key); setFailure(null);
    try { await work(); await load(); }
    catch (error) { setFailure(error); await load(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    finally { setBusy(""); }
  };

  if (!order) {
    return failure
      ? <div className="mx-auto max-w-md space-y-3 py-10"><ErrorNote error={failure} /><Button to="/admin/orders" variant="outline" block>Back to orders</Button></div>
      : <Spinner full label="Loading the order" />;
  }

  const { delivery, payment, refund, cancellation, email, customer } = order;
  const printed = order.kind === "physical";
  const paid = order.status === "paid";
  const address = delivery?.address;
  const steps = delivery?.nextSteps || [];
  const managed = order.edit.managedByParcels;
  const next = steps.find((s) => s !== "cancelled" && !(s === "shipped" && delivery.status === "shipped"));

  const move = (step) => (step === "shipped" || step === "cancelled" ? setDialog({ step }) : act(step, () => adminApi.setDelivery(orderId, { status: step })));
  const recheck = () => act("recheck", async () => {
    const r = await adminApi.recheckOrder(orderId);
    toast.success(r.state === "paid" ? "The payment is confirmed." : r.state === "failed" ? "The gateway says this payment failed." : "The gateway has no completed payment yet.");
  });
  const resend = () => act("email", () => adminApi.resendEmail(orderId));

  /* The one thing most likely to be wanted now. */
  const primary =
    refund?.canStart && refund.amountPaise > 0 ? <Button type="button" onClick={() => setDialog("refund")}><ArrowUUpLeft size={16} weight="bold" aria-hidden="true" /> Initiate refund {rupees(refund.amountPaise)}</Button>
      : next ? <Button type="button" busy={busy === next} disabled={Boolean(busy)} onClick={() => move(next)}><Truck size={16} weight="bold" aria-hidden="true" /> {NEXT_LABEL[next]}</Button>
        : !paid && payment.gatewayOrderId ? <Button type="button" busy={busy === "recheck"} onClick={recheck}><ArrowsClockwise size={16} weight="bold" aria-hidden="true" /> Check with gateway</Button>
          : null;

  return (
    <div className="space-y-5">
      <PageHeader title={order.orderId} back="/admin/orders" backLabel="All orders" text={`Created ${dateTime(order.createdAt)}`}
        badges={<><CopyButton text={order.orderId} label="Copy order ID" /><PaymentBadge order={order} /><Fulfilment order={order} /><RefundBadge refund={refund} /><KindBadge kind={order.kind} /><ModeBadge mode={payment.mode} /></>}
        actions={<>
          {primary}
          <Menu label="More actions" text="More">
            {!managed && delivery?.status === "shipped" && <MenuItem Icon={Truck} onClick={() => setDialog({ step: "shipped" })}>Edit tracking and email buyer</MenuItem>}
            {order.edit.stages.length > 0 && <MenuItem Icon={PencilSimple} onClick={() => setDialog("delivery")}>Edit delivery</MenuItem>}
            <MenuItem Icon={User} onClick={() => setDialog("buyer")}>Edit buyer details</MenuItem>
            {paid && <MenuItem Icon={EnvelopeSimple} onClick={resend}>{email.status === "sent" ? "Send email again" : "Send email"}</MenuItem>}
            {!paid && payment.gatewayOrderId && <MenuItem Icon={ArrowsClockwise} onClick={recheck}>Check with gateway</MenuItem>}
            {refund?.canCheck && <MenuItem Icon={ArrowsClockwise} onClick={() => act("refund-check", async () => { const r = await adminApi.checkRefund(orderId); toast.success(`Refund status: ${REFUND[r.order.refund.status][0]}.`); })}>Check refund status</MenuItem>}
            <MenuDivider />
            {order.canCancelItems && <MenuItem Icon={XCircle} danger onClick={() => setDialog("items")}>Cancel some items</MenuItem>}
            {steps.includes("cancelled") && <MenuItem Icon={XCircle} danger onClick={() => move("cancelled")}>Cancel order</MenuItem>}
            <MenuItem Icon={Trash} danger onClick={() => setDialog("delete")}>Delete permanently</MenuItem>
          </Menu>
        </>} />

      {failure && <ErrorNote error={failure} />}
      {order.duplicateOf && <Alert>Paid twice: see also <Link className="underline" to={`/admin/orders/${order.duplicateOf}`}>{order.duplicateOf}</Link>. Refund one in the gateway dashboard.</Alert>}
      {delivery?.stockShort && delivery.status !== "cancelled" && <Alert>Paid after stock ran out. Restock before sending, or cancel and refund.</Alert>}
      {delivery?.addressChangedAfterPacking && delivery.status === "packed" && <Alert tone="warning">The buyer changed the address after packing. Make a new label.</Alert>}
      {cancellation?.stage === "shipped" && <Alert tone="warning">Cancelled after shipping: stop or take back the parcel, and add stock again when it returns.</Alert>}
      {delivery && <Progress order={order} />}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Panel icon={Books} title="Items" text={`${order.items.reduce((t, i) => t + i.quantity, 0)} in this order`} flush
            actions={order.canCancelItems && <Button type="button" variant="dangerOutline" size="sm" onClick={() => setDialog("items")}>Cancel items</Button>}>
            <ul className="divide-y divide-line border-t border-line">
              {order.items.map((i) => (
                <li key={i.lineId || i.bookId} className="flex items-center gap-4 px-5 py-4">
                  <Thumb cover={i.cover} size="lg" />
                  <div className="min-w-0 flex-1">
                    <Link className="block break-words text-[15px] font-semibold hover:text-primary" to={`/admin/${i.kind === "product" ? "products" : i.kind === "bundle" ? "bundles" : "books"}/${i.bookId}`}>{i.title}</Link>
                    <p className="text-[13px] text-muted">{i.kind === "product" ? "Product" : i.kind === "bundle" ? "Printed bundle" : i.format === "physical" ? "Printed book" : "Printable book"}{i.sku ? ` · SKU ${i.sku}` : ""}</p>
                    {i.includes && <p className="break-words text-[13px] font-medium">Pack in each set: {i.includes.join(", ")}</p>}
                    {order.isCart && (
                      <p className="mt-1 flex flex-wrap gap-1.5">
                        {i.returnedQuantity > 0 && <Badge tone="blue">{i.returnedQuantity} returned</Badge>}
                        {i.cancelledQuantity > 0 && <Badge tone="red">{i.activeQuantity ? `${i.cancelledQuantity} cancelled` : "Cancelled"}</Badge>}
                        {!i.cancellable && <Badge tone="gray">Buyer can't cancel</Badge>}
                        {i.short && i.activeQuantity > 0 && <Badge tone="amber">Out of stock</Badge>}
                        {i.feeRule && i.feeRule.type !== "none" && i.feeRule.value > 0 && <span className="text-xs text-muted">Fee {i.feeRule.type === "flat" ? `${rupees(i.feeRule.value)} per item` : `${i.feeRule.value}%`}</span>}
                      </p>
                    )}
                  </div>
                  <p className="num shrink-0 text-right"><span className="block text-[13px] text-muted">{i.quantity} × {amount(i.unitPricePaise)}</span><strong className="text-[15px]">{amount(i.unitPricePaise * i.quantity)}</strong></p>
                </li>
              ))}
            </ul>
            <dl className="num space-y-1.5 border-t border-line bg-surface-2 px-5 py-4 sm:pl-[45%]">
              <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{rupees(order.subtotalPaise)}</dd></div>
              {order.discountPaise > 0 && <div className="flex justify-between text-success"><dt>Coupon {order.couponCode}</dt><dd>− {rupees(order.discountPaise)}</dd></div>}
              {printed && <div className="flex justify-between"><dt className="text-muted">Delivery</dt><dd>{order.shippingPaise ? rupees(order.shippingPaise) : "Free"}</dd></div>}
              <div className="flex items-baseline justify-between border-t border-line pt-2 font-bold"><dt>Total</dt><dd className="text-xl">{amount(order.amountPaise)}</dd></div>
              {(order.cancellations.length > 0 || order.returns.some((r) => r.result)) && order.isCart && <div className="flex justify-between text-muted"><dt>Kept items now cost (with delivery)</dt><dd>{rupees(order.cart.subtotalPaise - order.cart.discountPaise + order.cart.shippingPaise)}</dd></div>}
            </dl>
          </Panel>

          {printed && paid && delivery && order.fulfilment.lines.length > 0 && <ParcelsPanel order={order} onSaved={saved} />}

          <Cancellations order={order} />

          {order.returns.length > 0 && (
            <Panel icon={ArrowsClockwise} title="Refund and replacement requests">
              <div className="space-y-3">
                {order.returns.map((r) => <RequestCard key={r.id} orderId={order.orderId} request={r} onDone={(result) => saved(result.order)} />)}
              </div>
            </Panel>
          )}

          {printed && (
            <Panel icon={MapPin} title="Delivery" actions={order.edit.stages.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setDialog("delivery")}><PencilSimple size={14} aria-hidden="true" /> Edit delivery</Button>}>
              {!delivery ? <p className="text-muted">Delivery starts once the order is paid.</p> : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-line p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Ship to</h3>
                      {address && <CopyButton label="Copy address" text={[address.fullName, address.line1, address.line2, address.landmark, `${address.city}, ${address.state} ${address.pincode}`, address.phone].filter(Boolean).join("\n")} />}
                    </div>
                    {address ? (
                      <address className="not-italic leading-6">
                        <strong className="text-[15px]">{address.fullName}</strong><br />{address.line1}<br />{address.line2}<br />
                        {address.landmark && <>Near {address.landmark}<br /></>}
                        {address.city}, {address.state} <strong>{address.pincode}</strong>
                        <span className="mt-2 flex items-center gap-1.5 text-muted"><Phone size={14} aria-hidden="true" /> {address.phone}{address.altPhone ? `, ${address.altPhone}` : ""}</span>
                      </address>
                    ) : <p className="text-muted">The buyer hasn't added an address yet.</p>}
                  </div>
                  {!order.fulfilment.parcels.length && <div className="rounded-xl border border-line p-4">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Courier</h3>
                    {delivery.courier ? (
                      <Facts rows={[
                        ["Courier", delivery.courier],
                        ["Tracking", /^https:\/\//.test(delivery.trackingUrl || "") ? <a className="link" href={delivery.trackingUrl} target="_blank" rel="noopener noreferrer">{delivery.trackingNumber}</a> : delivery.trackingNumber],
                        ["Shipped", delivery.shippedAt && dateTime(delivery.shippedAt)],
                        ["Delivered", delivery.deliveredAt && dateTime(delivery.deliveredAt)],
                      ]} />
                    ) : <p className="text-muted">Not shipped yet. Add a parcel above, or use “Mark shipped” to type the courier and tracking number.</p>}
                  </div>}
                </div>
              )}
            </Panel>
          )}

          {paid && order.downloads.length > 0 && (
            <Panel icon={DownloadSimple} title="Downloads" actions={
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" busy={busy === "reset"} onClick={() => act("reset", () => adminApi.resetDownloads(orderId))}>Reset counts</Button>
                {order.access.revokedAt
                  ? <Button type="button" size="sm" busy={busy === "restore"} onClick={() => act("restore", () => adminApi.setAccess(orderId, { action: "restore" }))}>Restore access</Button>
                  : <Button type="button" size="sm" variant="dangerOutline" onClick={() => setDialog("revoke")}>Remove access</Button>}
              </div>
            }>
              {order.access.revokedAt && <p className="mb-3"><Badge tone="red">Access removed: {order.access.revokeReason}</Badge></p>}
              <Facts rows={order.downloads.map((d) => [d.name, `${d.used} used${d.limit ? ` of ${d.limit}` : ""}`])} />
            </Panel>
          )}

          <Panel icon={ClockCounterClockwise} title="Activity" text="Newest first, including every change by an admin"><Activity order={order} /></Panel>
        </div>

        <div className="space-y-5">
          <Panel icon={User} title="Customer" actions={<Button type="button" variant="outline" size="sm" onClick={() => setDialog("buyer")}><PencilSimple size={14} aria-hidden="true" /> Edit</Button>}>
            <div className="flex items-center gap-3">
              <Avatar name={customer.name} />
              <div className="min-w-0">
                <p className="break-words font-semibold">{customer.name}</p>
                <p className="break-all text-[13px]"><a className="text-primary hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a></p>
                {customer.phone && <p className="text-[13px] text-muted">{customer.countryCode} {customer.phone}</p>}
              </div>
            </div>
            <p className="mt-4 border-t border-line pt-3">{order.userId ? <Link className="link" to={`/admin/users/${order.userId}`}>Open account</Link> : <span className="text-muted">No account linked to this order</span>}</p>
          </Panel>

          {paid && <SpendPanel order={order} onSaved={saved} />}

          <Panel icon={CreditCard} title="Payment">
            <Facts rows={[
              ["Gateway", payment.gateway && humanize(payment.gateway)],
              ["Mode", payment.mode && humanize(payment.mode)],
              ["Method", payment.method && <span className="uppercase">{payment.method}</span>],
              ["Paid", payment.paidAt && dateTime(payment.paidAt)],
              ["Confirmed by", payment.confirmedBy && humanize(payment.confirmedBy)],
              ["Payment ID", payment.paymentId],
              ["Gateway order", payment.gatewayOrderId],
              ["Failure", payment.failureReason && humanize(payment.failureReason.toLowerCase())],
            ]} />
          </Panel>

          {(cancellation || refund) && (
            <Panel icon={ArrowUUpLeft} title={cancellation ? "Cancellation and refund" : "Refund"}>
              {refund?.amountPaise > 0 && (
                <div data-tone={refund.status === "refunded" ? "green" : "red"} className="mb-4 rounded-xl px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide">{refund.status === "refunded" ? "Refunded" : "To refund"}</p>
                  <p className="num text-2xl font-bold">{rupees(refund.amountPaise)}</p>
                </div>
              )}
              <Facts rows={[
                ["Cancelled by", cancellation && (cancellation.by === "buyer" ? "Buyer" : "Store")],
                ["When", cancellation && dateTime(cancellation.at)],
                ["Reason", cancellation?.reason],
                ["Fee kept", cancellation && paid && (cancellation.feePaise ? rupees(cancellation.feePaise) : "None")],
                ["Refund status", refund && REFUND[refund.status]?.[0]],
                ["Refund ID", refund?.gatewayRefundId],
                ["Refunded so far", order.isCart && rupees(order.refundedPaise)],
                ["Waiting for the current refund", order.refundQueuedPaise > 0 && rupees(order.refundQueuedPaise)],
                ["Problem", refund?.error && <span className="text-danger">{refund.error}</span>],
              ]} />
              {refund?.canCheck && <Button type="button" size="sm" variant="outline" className="mt-4" busy={busy === "refund-check"} onClick={() => act("refund-check", async () => { const r = await adminApi.checkRefund(orderId); toast.success(`Refund status: ${REFUND[r.order.refund.status][0]}.`); })}>Check refund status</Button>}
            </Panel>
          )}

          {paid && (
            <Panel icon={EnvelopeSimple} title="Email" actions={<Button type="button" size="sm" variant="outline" busy={busy === "email"} onClick={resend}>{email.status === "sent" ? "Send again" : "Send email"}</Button>}>
              <Facts rows={[["Status", email.status === "off" ? "Not sent (switched off)" : humanize(email.status)], ["Sent", email.sentAt && dateTime(email.sentAt)], ["Problem", email.error && <span className="text-danger">{email.error}</span>]]} />
            </Panel>
          )}

          <Note order={order} onSaved={saved} onError={setFailure} />
          <p className="px-1 text-xs text-muted">Items and amounts can't be edited: they must match what the payment gateway received.</p>
        </div>
      </div>

      {dialog === "items" && <CancelItemsDialog order={order} onSaved={saved} onClose={() => setDialog(null)} />}
      {dialog === "buyer" && <EditBuyer order={order} onSaved={saved} onClose={() => setDialog(null)} />}
      {dialog === "delivery" && <EditDelivery order={order} onSaved={saved} onClose={() => setDialog(null)} />}
      {dialog === "revoke" && <RevokeDialog order={order} onSaved={saved} onClose={() => setDialog(null)} />}
      {dialog?.step && <StepDialog order={order} step={dialog.step} onSaved={saved} onClose={() => setDialog(null)} />}
      {dialog === "refund" && (
        <ConfirmDialog title="Send this refund?" confirmLabel="Initiate refund" onClose={() => setDialog(null)}
          text={`${rupees(refund.amountPaise)} will be sent back to ${customer.email} through ${humanize(payment.gateway)}${payment.mode === "test" ? " (test mode)" : ""}. This cannot be undone.`}
          onConfirm={async () => {
            try { await adminApi.startRefund(orderId); await load(); setFailure(null); }
            catch (error) { await load(); throw error; }
          }} />
      )}
      {dialog === "delete" && <DeleteOrders orders={[order]} onClose={() => setDialog(null)} onDone={() => navigate("/admin/orders", { replace: true })} />}
    </div>
  );
}
