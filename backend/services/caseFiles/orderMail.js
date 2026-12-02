import sendMail from "../../utils/MailSender.js";
import { esc } from "../mail/templates.js";
import { getPublicSiteUrl } from "../../config/urls.js";
import { getObjectBuffer } from "../storage/s3.js";
import CaseFile, { FILE_KINDS } from "../../models/caseFiles/CaseFile.js";
import CaseOrder, { itemsOf } from "../../models/caseFiles/CaseOrder.js";

/* Case mail is its own storefront: it is sent from the cases address and replies go to support. */
export const CASES_FROM = { name: "Target Trek Cases", address: process.env.CASES_MAIL_FROM || "cases@targettrek.in" };
export const CASES_REPLY_TO = process.env.CASES_REPLY_TO || "supporttargettrek@gmail.com";

/*
  Case mail goes through Amazon SES. CASES_MAIL_PROVIDER=mailtrap|resend picks another one; CASES_MAIL_PROVIDER= (empty) follows
  whatever the admin chose on the mail page, failover included.
*/
export const casesMailProvider = () => (process.env.CASES_MAIL_PROVIDER === undefined ? "ses" : process.env.CASES_MAIL_PROVIDER.trim().toLowerCase());

/* Same palette and type as the shop (client/src/caseFiles/caseFiles.css). Web fonts only load in some mail apps, so each has a safe fallback. */
const C = { paper: "#f1e5cc", card: "#f8f0de", ink: "#1f1a14", muted: "#6b5b44", line: "#cdb88f", red: "#cf2f2a", redDark: "#a3261d", kraft: "#7a5a2b", green: "#1c6b34" };
const HEAD = "Oswald,'Arial Narrow',Impact,Arial,sans-serif";
const TYPE = "'Special Elite','Courier New',Courier,monospace";
const BODY = "Inter,Arial,Helvetica,sans-serif";
const FONT_LINK = "https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Oswald:wght@500;700&family=Special+Elite&display=swap";

const rupees = (paise) => `₹${(paise / 100).toLocaleString("en-IN")}`;
const siteUrl = () => getPublicSiteUrl(); // always the live site: never localhost inside an email
const logoUrl = () => `${siteUrl()}/brand/target-trek-cases-mark.png`;
const safeUrl = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");
const supportMail = () => CASES_REPLY_TO;
const clip = (s, n) => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "");
const methodName = (order) => (order.gateway === "manual" ? "Gift from Target Trek" : [order.method, order.gateway].filter(Boolean).map((s) => String(s).replace(/^./, (c) => c.toUpperCase())).join(" via "));

/** Up to two published cases this buyer has never paid for (blocked/refunded orders don't count as owned). Never throws. */
export const suggestedCases = async (order, limit = 2) => {
  try {
    const email = String(order.buyer?.email || "").toLowerCase();
    const owned = new Set(itemsOf(order).map((i) => String(i.caseId)));
    if (email) {
      const past = await CaseOrder.find({ "buyer.email": email, status: "PAID", blocked: false }).select("items caseId caseSnapshot").lean();
      for (const o of past) for (const i of itemsOf(o)) owned.add(String(i.caseId));
    }
    return await CaseFile.find({ status: "published", _id: { $nin: [...owned].filter((id) => /^[a-f\d]{24}$/i.test(id)) } })
      .sort({ salesCount: -1, sortOrder: 1, createdAt: -1 })
      .limit(limit)
      .select({ slug: 1, caseNumber: 1, title: 1, tagline: 1, place: 1, year: 1, levelName: 1, duration: 1, players: 1, tone: 1, pricePaise: 1, images: { $slice: 1 } })
      .lean();
  } catch (e) {
    console.error("[case-files] could not pick cases for the email:", e.message);
    return [];
  }
};

const caseCard = (c) => {
  const url = `${siteUrl()}/cases/${encodeURIComponent(c.slug)}`;
  const img = safeUrl(c.images?.[0]?.url);
  const tone = /^#[0-9a-f]{6}$/i.test(c.tone || "") ? c.tone : "#1f4e5f";
  const facts = [c.levelName, c.duration, c.players].filter(Boolean).join("  ·  ");
  const cover = img
    ? `<a href="${esc(url)}" style="text-decoration:none"><img src="${esc(img)}" width="100%" alt="${esc(c.images[0].alt || c.title)}" style="display:block;width:100%;height:auto;border:0;border-radius:6px 6px 0 0;background:${tone}"></a>`
    : `<div style="background:${tone};border-radius:6px 6px 0 0;padding:34px 14px;text-align:center;font-family:${TYPE};font-size:13px;letter-spacing:2px;color:${C.paper}">${esc(c.caseNumber || "CASE FILE")}</div>`;
  return `<td class="cc" width="50%" valign="top" style="padding:0 6px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.line};border-radius:8px">
      <tr><td style="padding:0">${cover}</td></tr>
      <tr><td style="padding:12px 14px 14px">
        <div style="font-family:${TYPE};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:${C.red}">${esc(c.caseNumber || "New case")}${c.place ? ` · ${esc(c.place)}` : ""}</div>
        <div style="margin:4px 0 6px;font-family:${HEAD};font-size:18px;line-height:22px;font-weight:700;text-transform:uppercase;letter-spacing:.3px;color:${C.ink}">${esc(c.title)}</div>
        <div style="font-family:${BODY};font-size:13px;line-height:19px;color:${C.muted}">${esc(clip(c.tagline, 110))}</div>
        ${facts ? `<div style="margin-top:6px;font-family:${TYPE};font-size:11px;color:${C.kraft}">${esc(facts)}</div>` : ""}
        <div style="margin-top:10px;font-family:${BODY};font-size:14px;color:${C.ink}"><b>${c.pricePaise ? esc(rupees(c.pricePaise)) : "Free"}</b> &nbsp;<a href="${esc(url)}" style="color:${C.redDark};font-weight:700;text-decoration:underline">Open the case &rarr;</a></div>
      </td></tr>
    </table>
  </td>`;
};

/* One purchased case: cover, what it is, what it cost and (when attached) the files that came with the email. */
const fileRow = (item, current, attachedFor, i) => {
  const img = safeUrl(current?.images?.[0]?.url);
  const tone = /^#[0-9a-f]{6}$/i.test(current?.tone || "") ? current.tone : "#1f4e5f";
  const facts = [current?.place, current?.year, current?.levelName, current?.duration, current?.players].filter(Boolean).join("  ·  ");
  const thumb = img
    ? `<img src="${esc(img)}" width="84" height="84" alt="" style="display:block;width:84px;height:84px;object-fit:cover;border:0;border-radius:8px;background:${tone}">`
    : `<div style="width:84px;height:84px;border-radius:8px;background:${tone};text-align:center;line-height:84px;font-family:${TYPE};font-size:11px;letter-spacing:1px;color:${C.paper}">${esc(item.caseNumber || "CASE")}</div>`;
  const files = (current?.files || []).map((f) => FILE_KINDS[f.kind] || f.title);
  return `<tr><td style="padding:12px 0;border-bottom:1px dashed ${C.line}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td width="96" valign="top" style="padding-right:12px">${thumb}</td>
      <td valign="top">
        <div style="font-family:${TYPE};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:${C.red}">File ${String(i + 1).padStart(2, "0")}${item.caseNumber ? ` · ${esc(item.caseNumber)}` : ""}</div>
        <div style="margin:3px 0 4px;font-family:${HEAD};font-size:18px;line-height:22px;font-weight:700;text-transform:uppercase;color:${C.ink}">${esc(item.title)}</div>
        ${facts ? `<div style="font-family:${TYPE};font-size:11px;line-height:17px;color:${C.kraft}">${esc(facts)}</div>` : ""}
        ${files.length ? `<div style="margin-top:5px;font-family:${BODY};font-size:12px;line-height:18px;color:${C.muted}">Includes: ${esc(files.join(" + "))}</div>` : ""}
        ${attachedFor.length ? `<div style="margin-top:5px;font-family:${BODY};font-size:12px;font-weight:700;color:${C.green}">&#128206; ${attachedFor.length === 1 ? "PDF attached to this email" : `${attachedFor.length} PDFs attached to this email`}</div>` : ""}
      </td>
      <td width="70" valign="top" align="right" style="font-family:${BODY};font-size:14px;font-weight:700;color:${C.ink};white-space:nowrap">${item.pricePaise ? esc(rupees(item.pricePaise)) : ""}</td>
    </tr></table>
  </td></tr>`;
};

const STEPS = [
  ["Print it", "Print the case file on plain A4 paper, or read it on a tablet."],
  ["Investigate", "Read the brief, study the evidence and question the suspects."],
  ["Name the culprit", "Open the hints only if you're stuck, and the solution when you're done."],
];

/**
 * @param {object} p
 * @param {object} p.order                the order (a plain object works: a test email has no database row)
 * @param {string} p.link                 the buyer's private order page
 * @param {object[]} [p.suggestions]      other cases to show at the bottom
 * @param {object[]} [p.cases]            the current CaseFile documents, for the details on each row
 * @param {string[]} [p.attached]         file names attached to this email
 * @param {object} [p.attachedByCase]     the same names, keyed by case id
 * @param {string} [p.note]               a personal line from the admin
 * @param {string[]} [p.onlyTitles]       when set, this email is about those cases only
 */
export const caseOrderEmail = ({ order, link, suggestions = [], cases = [], attached = [], attachedByCase = {}, note = "", onlyTitles = [], resend = false }) => {
  const byId = new Map(cases.map((c) => [String(c._id), c]));
  const items = itemsOf(order).filter((i) => !onlyTitles.length || onlyTitles.includes(i.title));
  const titles = items.map((i) => i.title);
  const many = titles.length > 1;
  const name = String(order.buyer?.name || "").trim().split(/\s+/)[0] || "detective";
  const subject = many ? `Your ${titles.length} cases are ready | Target Trek Cases` : `Your case is ready: ${titles[0]} | Target Trek Cases`;
  const saved = order.discountPaise ? `You saved ${rupees(order.discountPaise)} with the offer.` : "";
  const attachedFor = (item) => attachedByCase[String(item.caseId)] || [];
  const site = siteUrl();

  const summary = [
    ["Order", order.orderId],
    ["Date", when(order.paidAt || order.createdAt)],
    ["Paid with", methodName(order)],
    ["Amount", order.gateway === "manual" ? "Free" : rupees(order.amountPaise)],
    ["Sent to", order.buyer?.email],
  ].filter(([, v]) => v);

  const text = [
    `Hi ${order.buyer?.name || name},`,
    "",
    resend ? "Here are your Target Trek Cases files again." : order.gateway === "manual" ? "A Target Trek Cases file has been added to your account:" : `We received your payment of ${rupees(order.amountPaise)} for:`,
    ...titles.map((t) => `- ${t}`),
    saved,
    note ? `\n${note}` : "",
    "",
    "Download your printable files here:",
    link,
    attached.length ? `\nAttached to this email: ${attached.join(", ")}` : "",
    "",
    "How to play: print the case file, investigate, then open the hints and solution only when you're stuck or finished.",
    "This link is private to you. Please don't forward it.",
    "",
    ...summary.map(([k, v]) => `${k}: ${v}`),
    `Need help? ${supportMail()}`,
    ...(suggestions.length
      ? ["", "More cases to crack:", ...suggestions.map((c) => `- ${c.title}${c.tagline ? `: ${clip(c.tagline, 90)}` : ""} ${site}/cases/${c.slug}`)]
      : []),
    "",
    `Target Trek Cases | ${site}/cases`,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");

  const more = suggestions.length
    ? `<tr><td style="padding:6px 6px 4px">
        <div style="font-family:${TYPE};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${C.red}">Still unsolved</div>
        <div style="margin:2px 0 12px;font-family:${HEAD};font-size:22px;line-height:26px;font-weight:700;text-transform:uppercase;color:${C.ink}">More cases to crack</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr class="cr">${suggestions.map(caseCard).join("")}${suggestions.length === 1 ? '<td class="cc" width="50%"></td>' : ""}</tr></table>
      </td></tr>`
    : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${esc(subject)}</title>
<link href="${FONT_LINK}" rel="stylesheet">
<style>@media only screen and (max-width:520px){.cc{display:block!important;width:100%!important;padding:0 0 12px!important}.cr{display:block!important}.px{padding-left:10px!important;padding-right:10px!important}.st{display:block!important;width:100%!important;padding:0 0 10px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${C.paper};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Your printable case files are ready to download. Order ${esc(order.orderId)}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper}"><tr><td align="center" style="padding:14px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">

  <tr><td class="px" style="padding:6px 14px 14px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="middle" width="54"><a href="${esc(site)}/cases"><img src="${esc(logoUrl())}" width="44" height="44" alt="Target Trek Cases" style="display:block;border:0;border-radius:10px"></a></td>
      <td valign="middle"><div style="font-family:${HEAD};font-size:19px;line-height:20px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${C.ink}">Target Trek</div>
        <div style="margin-top:3px;font-family:${TYPE};font-size:11px;letter-spacing:4px;text-transform:uppercase;color:${C.red}">Cases</div></td>
      <td valign="middle" align="right" style="font-family:${TYPE};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.kraft}">${resend ? "Your files, again" : "Order confirmed"}</td>
    </tr></table>
  </td></tr>

  <tr><td class="px" style="padding:0 6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.line};border-radius:10px;border-top:5px solid ${C.red}">
      <tr><td style="padding:22px 20px 6px">
        <div style="display:inline-block;padding:2px 12px;border:2px solid ${C.red};border-radius:4px;font-family:${TYPE};font-size:13px;letter-spacing:3px;text-transform:uppercase;color:${C.red}">Confidential</div>
        <h1 style="margin:14px 0 8px;font-family:${HEAD};font-size:30px;line-height:34px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:${C.ink}">${many ? "The cases are" : "The case is"} yours, ${esc(name)}</h1>
        <p style="margin:0;font-family:${BODY};font-size:15px;line-height:24px;color:${C.ink}">${order.gateway === "manual" ? "Your" : `Payment of <b>${esc(rupees(order.amountPaise))}</b> received. Your`} file${many ? "s are" : " is"} sealed, printable and waiting for you.</p>
        ${saved ? `<p style="margin:8px 0 0;font-family:${BODY};font-size:14px;font-weight:700;color:${C.green}">${esc(saved)}</p>` : ""}
        ${note ? `<p style="margin:12px 0 0;padding:10px 12px;border-left:4px solid ${C.kraft};background:${C.paper};font-family:${BODY};font-size:14px;line-height:22px;color:${C.ink}">${esc(note).replace(/\n/g, "<br>")}</p>` : ""}
      </td></tr>
      <tr><td style="padding:12px 20px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px dashed ${C.line}">
          ${items.map((it, i) => fileRow(it, byId.get(String(it.caseId)), attachedFor(it), i)).join("")}
        </table>
      </td></tr>
      <tr><td align="center" style="padding:20px 20px 8px">
        <a href="${esc(link)}" style="display:inline-block;padding:15px 34px;background:${C.red};background-image:linear-gradient(180deg,#dc3c36,${C.red} 55%,#a3221e);border:1.5px solid ${C.red};border-radius:12px;font-family:${BODY};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">Download your files</a>
        <div style="margin-top:8px;font-family:${BODY};font-size:12px;color:${C.muted}">Button not working? Copy this link: <a href="${esc(link)}" style="color:${C.redDark};word-break:break-all">${esc(clip(link, 60))}</a></div>
      </td></tr>
      ${attached.length ? `<tr><td style="padding:8px 20px 0"><div style="padding:10px 14px;border:1px solid ${C.line};border-radius:8px;background:#fff9ea;font-family:${BODY};font-size:13px;line-height:20px;color:${C.ink}"><b>&#128206; Attached:</b> ${attached.map(esc).join(", ")}</div></td></tr>` : ""}
      <tr><td style="padding:14px 20px 22px">
        <div style="padding:12px 14px;border-left:4px solid ${C.red};background:${C.paper};font-family:${TYPE};font-size:13px;line-height:20px;color:${C.ink}">This link is private to you, so please don't forward it. It stays active, so you can come back to it any time.</div>
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="height:16px;line-height:16px;font-size:0">&nbsp;</td></tr>
  <tr><td class="px" style="padding:0 6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.line};border-radius:10px">
      <tr><td style="padding:16px 20px 4px"><div style="font-family:${TYPE};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${C.red}">How it works</div></td></tr>
      <tr><td style="padding:4px 14px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        ${STEPS.map(([h, t], i) => `<td class="st" width="33%" valign="top" style="padding:6px"><div style="font-family:${HEAD};font-size:26px;line-height:28px;font-weight:700;color:${C.red}">${i + 1}</div><div style="margin:2px 0 3px;font-family:${HEAD};font-size:15px;font-weight:700;text-transform:uppercase;color:${C.ink}">${h}</div><div style="font-family:${BODY};font-size:12px;line-height:18px;color:${C.muted}">${t}</div></td>`).join("")}
      </tr></table></td></tr>
    </table>
  </td></tr>

  <tr><td style="height:16px;line-height:16px;font-size:0">&nbsp;</td></tr>
  <tr><td class="px" style="padding:0 6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px dashed ${C.line};border-radius:10px">
      <tr><td style="padding:14px 18px">
        <div style="font-family:${TYPE};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${C.red};padding-bottom:6px">Receipt</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${summary.map(([k, v]) => `<tr><td style="padding:3px 0;font-family:${BODY};font-size:13px;color:${C.muted};width:100px">${esc(k)}</td><td style="padding:3px 0;font-family:${BODY};font-size:13px;font-weight:600;color:${C.ink};word-break:break-all">${esc(v)}</td></tr>`).join("")}
        </table>
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="height:18px;line-height:18px;font-size:0">&nbsp;</td></tr>
  ${more}

  <tr><td class="px" style="padding:14px 14px 4px;text-align:center">
    <div style="font-family:${BODY};font-size:13px;line-height:20px;color:${C.muted}">Something wrong with your files? Reply to this email or write to <a href="mailto:${esc(supportMail())}" style="color:${C.redDark};font-weight:700">${esc(supportMail())}</a></div>
    <div style="margin-top:10px;font-family:${TYPE};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${C.kraft}">Target Trek Cases &middot; <a href="${esc(site)}/cases" style="color:${C.kraft}">targettrek.in/cases</a></div>
  </td></tr>

</table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
};

/* ---------- attachments: the PDFs themselves, when an admin asks for them ---------- */
export const MAX_ATTACH_BYTES = 18 * 1024 * 1024; // SES allows 40 MB per message and base64 adds a third
const fileLabel = (c, f) => `${[c.caseNumber, c.title].filter(Boolean).join(" ")} - ${FILE_KINDS[f.kind] || f.title}`.replace(/[^\w .&()+-]+/g, "").replace(/\s+/g, " ").trim() + ".pdf";

const fetchPdf = async (url) => {
  if (!/^https:\/\//i.test(url)) throw new Error("link is not https");
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
  if (!res.ok) throw new Error(`download answered ${res.status}`);
  if (Number(res.headers.get("content-length")) > MAX_ATTACH_BYTES) throw new Error("file too large");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_ATTACH_BYTES) throw new Error("file too large");
  return buf;
};

/** Reads every PDF of these cases. All or nothing: a half-attached email would confuse the buyer. Never throws. */
export const collectAttachments = async (cases) => {
  const files = cases.flatMap((c) => (c.files || []).map((f) => ({ c, f })));
  if (!files.length) return { attachments: [], names: [], skipped: "These cases have no PDF files." };
  const declared = files.reduce((n, { f }) => n + (f.source === "upload" ? f.size || 0 : 0), 0);
  if (declared > MAX_ATTACH_BYTES) return { attachments: [], names: [], skipped: `The PDFs add up to ${(declared / 1048576).toFixed(1)} MB, more than the ${MAX_ATTACH_BYTES / 1048576} MB an email can carry, so only the download link was sent.` };
  try {
    const attachments = [];
    const byCase = {};
    let total = 0;
    for (const { c, f } of files) {
      const content = f.source === "link" ? await fetchPdf(f.url) : await getObjectBuffer(f.key, MAX_ATTACH_BYTES);
      total += content.length;
      if (total > MAX_ATTACH_BYTES) throw new Error("together the PDFs are too large");
      const filename = fileLabel(c, f);
      attachments.push({ filename, content, contentType: "application/pdf" });
      (byCase[String(c._id)] ||= []).push(filename);
    }
    return { attachments, names: attachments.map((a) => a.filename), byCase, skipped: "" };
  } catch (e) {
    console.error("[case-files] could not attach the PDFs:", e.message);
    return { attachments: [], names: [], skipped: `The PDFs couldn't be attached (${e.message}), so only the download link was sent.` };
  }
};

/* ---------- sending, with a few quick tries of its own ---------- */
const retryDelays = () => String(process.env.CASES_MAIL_RETRY_MS ?? "1000,3500").split(",").map((n) => Math.max(0, Number(n) || 0));
/** Worth trying again at once: a timeout, a dropped connection, SES throttling or an SES outage. A refused message or bad keys are not. */
export const isTransientMailError = (e) =>
  [429, 500, 502, 503, 504].includes(Number(e?.statusCode)) ||
  /ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR|fetch failed|timed out|socket hang up/i.test(`${e?.code || ""} ${e?.message || ""}`) ||
  /Throttl|TooManyRequests|ServiceUnavailable|InternalFailure|SlowDown|RequestLimitExceeded|LimitExceeded/i.test(String(e?.code || ""));

const withRetries = async (fn) => {
  const delays = retryDelays();
  for (let attempt = 0; ; attempt += 1) {
    try {
      return { ...(await fn()), tries: attempt + 1 };
    } catch (e) {
      if (attempt >= delays.length || !isTransientMailError(e)) throw e;
      console.warn(`[case-files] mail try ${attempt + 1} failed (${e.message}); trying again`);
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
};

const loadCases = (order) => CaseFile.find({ _id: { $in: itemsOf(order).map((i) => i.caseId).filter(Boolean) } }).lean();

/** Builds the email without sending it (the admin's preview, and the real thing). */
export const buildCaseOrderMail = async ({ order, link, caseIds = [], note = "", resend = false, attachFiles = false }) => {
  const wanted = new Set(caseIds.map(String));
  const items = itemsOf(order).filter((i) => !wanted.size || wanted.has(String(i.caseId)));
  const [cases, suggestions] = await Promise.all([loadCases(order), suggestedCases(order)]);
  const chosen = cases.filter((c) => items.some((i) => String(i.caseId) === String(c._id)));
  const pack = attachFiles ? await collectAttachments(chosen) : { attachments: [], names: [], byCase: {}, skipped: "" };
  const mail = caseOrderEmail({ order, link, suggestions, cases, attached: pack.names, attachedByCase: pack.byCase || {}, note, resend, onlyTitles: wanted.size ? items.map((i) => i.title) : [] });
  return { ...mail, attachments: pack.attachments, attached: pack.names, skipped: pack.skipped, titles: items.map((i) => i.title) };
};

/*
  Sent straight to the email provider, NOT through the shared SQS queue (`sync`).
  Queueing only proves the message was stored: the order was marked "sent" while a worker (possibly on another
  machine sharing the queue) could still fail and drop it. The order is already its own retry queue.
*/
export const sendCaseOrderMail = async ({ order, link, to, caseIds, attachFiles = false, note = "", resend = false }) => {
  const mail = await buildCaseOrderMail({ order, link, caseIds, attachFiles, note, resend });
  const provider = casesMailProvider();
  const options = { sync: true, from: CASES_FROM, replyTo: CASES_REPLY_TO, ...(provider ? { provider } : {}), ...(mail.attachments.length ? { attachments: mail.attachments } : {}) };
  const info = await withRetries(() => sendMail(to || order.buyer.email, mail.subject, mail.text, mail.html, options));
  return {
    provider: info?.provider || "",
    messageId: String(info?.messageId || info?.message_ids?.[0] || ""),
    tries: info.tries,
    attached: mail.attached,
    skipped: mail.skipped,
    titles: mail.titles,
    to: to || order.buyer.email,
  };
};
