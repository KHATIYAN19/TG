/* Courier updates: from Shiprocket's webhook, or asked for with "Sync now". Both end up here. */
import crypto from "node:crypto";

import { LEFT_STATUSES, PARCEL_RANK, STATUS_LABEL } from "../../../config/kidsFulfilment.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { addEvent, applyStatus, mailParcel, saveParcels, worthAMail } from "./store.js";

/* Their status words, most specific first ("UNDELIVERED" contains "DELIVERED"). null = nothing to change. */
const MAP = [
  [/^RTO.*(DELIVERED|ACKNOWLEDGED)/, "returned"],
  [/^RTO/, "returning"],
  [/UNDELIVERED|^NDR|DELIVERY (FAILED|ATTEMPT)/, "delivery_failed"],
  [/PARTIAL/, "partial"],
  [/^DELIVERED$/, "delivered"],
  [/OUT FOR DELIVERY/, "out_for_delivery"],
  [/LOST|DAMAGED|DESTROYED|DISPOSED/, "lost"],
  [/CANCELL?(ED|ATION)/, "cancelled"],
  [/PICKUP (ERROR|EXCEPTION|RESCHEDULED)/, "pickup_problem"],
  [/IN TRANSIT|REACHED|MISROUTED|DELAYED|CUSTOM CLEARED|AT DESTINATION/, "in_transit"],
  [/^SHIPPED|^PICKED UP|DISPATCHED/, "shipped"],
  [/OUT FOR PICKUP|PICKUP (SCHEDULED|GENERATED|QUEUED|BOOKED)|MANIFEST|READY TO SHIP|AWB ASSIGNED|LABEL GENERATED|BOX PACKING/, "packed"],
];

export const mapStatus = (raw) => {
  const text = String(raw || "").trim().toUpperCase().replace(/[_-]+/g, " ");
  return MAP.find(([pattern]) => pattern.test(text))?.[1] || null;
};

/* Their times are India time without a zone, as "2023-05-23 11:43:52" or "23 05 2023 11:43:52". */
export const courierTime = (value) => {
  const text = String(value || "").trim();
  const dayFirst = /^(\d{2})[ -](\d{2})[ -](\d{4})[ T](\d{2}:\d{2}(:\d{2})?)/.exec(text);
  const iso = dayFirst ? `${dayFirst[3]}-${dayFirst[2]}-${dayFirst[1]}T${dayFirst[4]}` : text.replace(" ", "T");
  const date = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const clip = (value, max) => String(value || "").slice(0, max);
const scanKey = (at, text, location) => crypto.createHash("sha1").update(`${at.toISOString()}|${text}|${location}`).digest("hex").slice(0, 16);

const WARNINGS = {
  delivery_failed: "The courier couldn't deliver it. Call the buyer, then act in the Shiprocket dashboard (NDR).",
  returning: "The parcel is coming back to you. Decide whether to send it again or cancel and refund.",
  returned: "The parcel came back. Add stock if it is fit to sell, then send again or cancel and refund.",
  lost: "The courier reports it lost or damaged. Raise a claim, then send again or cancel and refund.",
  cancelled: "Shiprocket shows this as cancelled. Press “Cancel parcel” to close it, then make a new one if needed.",
  pickup_problem: "The courier had a problem collecting it. Request the pickup again or choose another courier.",
  partial: "The courier reports a part delivery. Check what reached the buyer.",
};
const OWN_TODOS = ["delivery_failed", "returning", "returned", "lost", "courier_cancelled", "pickup_problem", "partial"];

/* Whether an update may move the parcel. */
const mayMove = (parcel, next) => {
  if (!["pending", "ordered", "packed", ...LEFT_STATUSES, "returned", "lost"].includes(parcel.status)) return false;
  if (parcel.status === "delivered") return next === "returning" || next === "returned";
  if (parcel.status === "returned" || parcel.status === "lost") return false;
  if (parcel.status === "returning") return ["returned", "delivered", "lost"].includes(next);
  // Once it has left, a late "packed" message can't pull it back.
  return !(LEFT_STATUSES.includes(parcel.status) && PARCEL_RANK[next] < PARCEL_RANK.shipped);
};

/*
  update = { awb, courierName, status, statusAt, etd, trackingUrl, scans: [{ at, status, text, location }] }
  Safe to receive twice and out of order.
*/
export const applyTracking = async (order, parcelId, update) => {
  const { order: saved, before, result } = await saveParcels(order, (parcels, fresh) => {
    const parcel = parcels.find((p) => p.id === parcelId);
    // A message about an older tracking number (after a courier change) is not about this parcel any more.
    if (!parcel?.sr || (update.awb && parcel.sr.awb && update.awb !== parcel.sr.awb)) return { skip: true };
    const snapshot = JSON.stringify(parcel);

    const seen = new Set(parcel.events.map((e) => e.key).filter(Boolean));
    for (const scan of update.scans || []) {
      const at = courierTime(scan.at);
      const text = clip(scan.text, 200);
      const location = clip(scan.location, 120);
      if (!at || !text) continue;
      const key = scanKey(at, text, location);
      if (seen.has(key)) continue;
      seen.add(key);
      const mapped = mapStatus(scan.status);
      addEvent(parcel, { at, key, status: STATUS_LABEL[mapped] ? mapped : parcel.status, text, location, source: "courier", visible: parcel.autoUpdate });
    }

    parcel.sr.checkedAt = new Date();
    if (update.courierName && !parcel.partner) parcel.partner = clip(update.courierName, 60);
    const etd = update.etd && courierTime(update.etd);
    if (etd && parcel.autoUpdate) parcel.expectedBy = etd;

    const next = mapStatus(update.status);
    const at = courierTime(update.statusAt) || new Date();
    const newer = !parcel.sr.statusAt || at >= new Date(parcel.sr.statusAt);
    if (newer && update.status) {
      parcel.sr.rawStatus = clip(update.status, 80);
      parcel.sr.statusAt = at;
    }
    const closed = parcel.status === "cancelled";
    const mismatch = newer && next && !closed;

    if (mismatch && parcel.void && LEFT_STATUSES.includes(next) && next !== "delivered") {
      parcel.todo = { type: "recall", at: new Date(), message: "These items were cancelled but the courier is moving the parcel. Ask for it to be returned." };
    }
    if (mismatch && parcel.autoUpdate) {
      if (next === "cancelled" || next === "pickup_problem" || next === "partial") {
        const type = next === "cancelled" ? "courier_cancelled" : next;
        if (!parcel.void && !LEFT_STATUSES.includes(next)) parcel.todo = { type, message: WARNINGS[next], at: new Date() };
      } else if (next !== parcel.status && mayMove(parcel, next)) {
        applyStatus(parcel, next, at);
        if (OWN_TODOS.includes(parcel.todo?.type)) parcel.todo = undefined;
        if (WARNINGS[next] && !parcel.void) parcel.todo = { type: next, message: WARNINGS[next], at: new Date() };
        if (parcel.void && ["delivered", "returned", "lost"].includes(next)) parcel.todo = { type: "recall", at: new Date(), message: `These items were cancelled and the parcel is now “${STATUS_LABEL[next]}”. Check the refund and the stock.` };
        // The scan list usually says the same thing; add a line only when it doesn't.
        if (!parcel.events.some((e) => e.status === next && e.source === "courier")) addEvent(parcel, { at, status: next, text: "", source: "courier" });
      }
    }

    if (JSON.stringify(parcel) !== snapshot) parcel.updatedAt = new Date();
    return { applied: true };
  });

  if (result.applied) {
    const after = saved.shipments.find((p) => p.id === parcelId);
    const settings = await getStoreSettings();
    if (settings.fulfilment.emailBuyer && worthAMail(before.find((p) => p.id === parcelId), after)) await mailParcel(saved, parcelId);
  }
  return saved;
};
