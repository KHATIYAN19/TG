/*
  THE ONE LOOK OF EVERY STORE EMAIL.
  An email is a list of blocks. The same list makes the HTML and the plain-text version, so they can't disagree.

  Built for phones first: no outer gap, 14px side padding, full-width button, 15px text. Wider screens get a
  centred card. Layout is tables and inline styles because mail apps ignore most modern CSS.
  Every value is escaped here; callers pass plain text.
*/
import { KIDS, KIDS_DOMAIN, kidsEmailLogoUrl, kidsFrontendUrl, kidsSupportEmail } from "../../../config/kids.js";
import { esc } from "../../mail/templates.js";

const C = { plum: "#752670", ink: "#281830", muted: "#6b5f72", line: "#eee5d5", cream: "#fffbf3", sun: "#fbc626", green: "#0a7056" };
const TONES = {
  green: ["#e2f4e9", "#0a7056"], amber: ["#fff2c9", "#7a4b00"], red: ["#fdeae8", "#a8261c"],
  blue: ["#e8f0ff", "#1c4fa8"], plum: ["#f2e8fa", "#752670"],
};
const FONT = "font-family:Arial,Helvetica,sans-serif;";

export const rupees = (paise) => (paise ? `Rs ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0 })}` : "Free");
export const longDate = (date) => new Date(date).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
export const firstName = (name) => String(name || "there").trim().split(/\s+/)[0] || "there";

const p = (text, style = "") => `<p style="margin:0 0 10px;font-size:15px;line-height:22px;${style}">${esc(text)}</p>`;
const table = (inner, style = "") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${inner}</table>`;
const heading = (text) => `<p style="margin:0 0 4px;font-size:12px;line-height:18px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:${C.muted};">${esc(text)}</p>`;

/* Each block knows its HTML and its plain text. */
const BLOCKS = {
  text: ({ text, muted }) => [p(text, muted ? `font-size:13px;line-height:19px;color:${C.muted};` : ""), text],

  code: ({ code }) => [
    table(`<tr><td align="center" style="padding:14px 6px;background:#fff2c9;border:2px dashed ${C.sun};border-radius:10px;font-family:'Courier New',monospace;font-size:34px;line-height:40px;font-weight:700;letter-spacing:7px;color:${C.ink};">${esc(code)}</td></tr>`, "margin:0 0 10px;"),
    code,
  ],

  button: ({ label, url }) => [
    table(`<tr><td align="center" bgcolor="${C.plum}" style="border-radius:10px;"><a href="${esc(url)}" style="display:block;padding:13px 16px;${FONT}font-size:16px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;">${esc(label)}</a></td></tr>`, "margin:2px 0 12px;"),
    `${label}: ${url}`,
  ],

  link: ({ label, url }) => [`<p style="margin:0 0 10px;font-size:14px;line-height:20px;"><a href="${esc(url)}" style="color:${C.plum};font-weight:700;">${esc(label)}</a></p>`, `${label}: ${url}`],

  /* Where the parcel is: four short steps that fit a narrow phone. `at` is the last one reached. */
  steps: ({ at, labels = ["Paid", "Placed", "Shipped", "Delivered"] }) => [
    table(`<tr>${labels.map((label, i) => `<td width="25%" align="center" valign="top" style="padding:0 1px;"><div style="height:5px;border-radius:3px;background:${i <= at ? C.green : "#e6dfd2"};font-size:0;line-height:0;">&nbsp;</div><div style="padding-top:4px;font-size:11px;line-height:14px;${i <= at ? `font-weight:700;color:${C.green};` : `color:${C.muted};`}">${esc(label)}</div></td>`).join("")}</tr>`, "margin:0 0 12px;"),
    "",
  ],

  /* [{ title, detail, amount }] */
  items: ({ title, items }) => [
    `${title ? heading(title) : ""}${table(items.map((i) => `<tr><td style="padding:8px 0;border-top:1px solid ${C.line};font-size:14px;line-height:19px;word-break:break-word;"><strong>${esc(i.title)}</strong>${i.detail ? `<br><span style="font-size:12px;color:${C.muted};">${esc(i.detail)}</span>` : ""}</td>${i.amount ? `<td align="right" valign="top" style="padding:8px 0 8px 8px;border-top:1px solid ${C.line};font-size:14px;line-height:19px;font-weight:700;white-space:nowrap;">${esc(i.amount)}</td>` : ""}</tr>`).join(""), "margin:0 0 10px;")}`,
    [title, ...items.map((i) => `- ${i.title}${i.detail ? ` (${i.detail})` : ""}${i.amount ? `: ${i.amount}` : ""}`)].filter(Boolean).join("\n"),
  ],

  /* Label and value pairs. [label, value, strong?] */
  rows: ({ title, rows }) => [
    `${title ? heading(title) : ""}${table(rows.map(([label, value, strong]) => `<tr><td valign="top" style="padding:5px 10px;font-size:13px;line-height:19px;color:${C.muted};">${esc(label)}</td><td align="right" valign="top" style="padding:5px 10px;font-size:${strong ? 16 : String(value).length > 20 ? 12 : 14}px;line-height:19px;font-weight:700;word-break:break-word;">${esc(value)}</td></tr>`).join(""), `margin:0 0 10px;background:${C.cream};border:1px solid ${C.line};border-radius:10px;`)}`,
    [title, ...rows.map(([label, value]) => `${label}: ${value}`)].filter(Boolean).join("\n"),
  ],

  box: ({ title, lines, tone = "plum" }) => {
    const [bg, fg] = TONES[tone];
    return [
      table(`<tr><td style="padding:9px 11px;background:${bg};border-radius:10px;font-size:14px;line-height:20px;word-break:break-word;">${title ? `<strong style="color:${fg};">${esc(title)}</strong><br>` : ""}${lines.map(esc).join("<br>")}</td></tr>`, "margin:0 0 10px;"),
      [title, ...lines].filter(Boolean).join("\n"),
    ];
  },

  /*
    Every file bought, under its book: [{ title, files: [{ name, detail, attached }] }].
    Name above, size and where to find it below, so long names fit a narrow phone.
  */
  files: ({ title, groups }) => [
    `${title ? heading(title) : ""}${groups.map((g) => `${g.title ? `<p style="margin:6px 0 4px;font-size:14px;line-height:19px;font-weight:700;word-break:break-word;">${esc(g.title)}</p>` : ""}${table(g.files.map((f) => `<tr><td width="34" valign="top" style="padding:9px 0 9px 10px;border-bottom:3px solid #ffffff;background:#f2e8fa;border-radius:8px 0 0 8px;font-size:18px;line-height:20px;">${f.attached ? "&#128206;" : "&#11015;&#65039;"}</td><td valign="top" style="padding:9px 10px 9px 4px;border-bottom:3px solid #ffffff;background:#f2e8fa;border-radius:0 8px 8px 0;font-size:13px;line-height:18px;word-break:break-word;"><strong>${esc(f.name)}</strong><br><span style="font-size:12px;color:${f.attached ? C.green : C.muted};">${esc(f.detail)}</span></td></tr>`).join(""), "margin:0 0 8px;")}`).join("")}`,
    [title, ...groups.flatMap((g) => [g.title, ...g.files.map((f) => `- ${f.name} (${f.detail})`)])].filter(Boolean).join("\n"),
  ],

  /* Short numbered steps. */
  list: ({ title, lines }) => [
    `${title ? heading(title) : ""}${table(lines.map((line, i) => `<tr><td width="24" valign="top" style="padding:3px 0;font-size:14px;line-height:20px;font-weight:700;color:${C.plum};">${i + 1}.</td><td valign="top" style="padding:3px 0;font-size:14px;line-height:20px;">${esc(line)}</td></tr>`).join(""), "margin:0 0 10px;")}`,
    [title, ...lines.map((line, i) => `${i + 1}. ${line}`)].filter(Boolean).join("\n"),
  ],
};

const policyLinks = () => [["Cancellation & refunds", "/refund-policy"], ["Returns", "/returns"], ["Shipping", "/shipping"], ["Privacy", "/privacy"]];

/*
  { subject, preheader, tag: [text, tone], title, hello, blocks, supportEmail, why }
  preheader = the grey line a phone shows next to the subject. why = why this person got the email.
*/
export const buildEmail = ({ subject, preheader, tag, title, hello, blocks = [], supportEmail = kidsSupportEmail(), why }) => {
  const site = kidsFrontendUrl() || `https://${KIDS_DOMAIN}`;
  const built = blocks.filter(Boolean).map((b) => BLOCKS[b.type](b));
  const help = supportEmail ? `Need help? Reply to this email or write to ${supportEmail}.` : "Need help? Reply to this email.";
  const [bg, fg] = TONES[tag?.[1]] || TONES.plum;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title>
<style>@media (min-width:600px){.wrap{padding:16px 8px !important}.card{border-radius:14px !important;border:1px solid ${C.line} !important}.pad{padding-left:22px !important;padding-right:22px !important}}</style></head>
<body style="margin:0;padding:0;background:${C.cream};${FONT}color:${C.ink};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader || title)}</div>
${table(`<tr><td class="wrap" align="center" style="padding:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="card" style="max-width:560px;background:#ffffff;">
<tr><td style="height:4px;background:${C.plum};font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td class="pad" style="padding:12px 14px 4px;">
<img src="${esc(kidsEmailLogoUrl())}" width="132" height="33" alt="${esc(KIDS.name)}" style="display:block;border:0;width:132px;height:auto;margin:0 0 12px;${FONT}font-size:22px;line-height:28px;font-weight:700;color:${C.plum};">
${tag ? `<p style="margin:0 0 6px;"><span style="display:inline-block;padding:3px 9px;border-radius:20px;background:${bg};color:${fg};font-size:12px;line-height:16px;font-weight:700;">${esc(tag[0])}</span></p>` : ""}
<h1 style="margin:0 0 8px;font-size:20px;line-height:26px;color:${C.ink};">${esc(title)}</h1>
${hello ? p(hello) : ""}
${built.map(([h]) => h).join("\n")}
</td></tr>
<tr><td class="pad" style="padding:10px 14px 14px;border-top:1px solid ${C.line};font-size:12px;line-height:18px;color:${C.muted};">
<p style="margin:0 0 6px;">${esc(help)}</p>
${why ? `<p style="margin:0 0 6px;">${esc(why)}</p>` : ""}
<p style="margin:0 0 6px;">${policyLinks().map(([label, path]) => `<a href="${esc(site + path)}" style="color:${C.plum};">${esc(label)}</a>`).join(" &middot; ")}</p>
<p style="margin:0;"><a href="${esc(site)}" style="color:${C.plum};font-weight:700;">${esc(KIDS.name)}</a> &middot; ${KIDS_DOMAIN}</p>
</td></tr></table></td></tr>`)}
</body></html>`;

  const text = [hello, ...built.map(([, t]) => t), help, why, `${KIDS.name} · ${site}`].filter(Boolean).join("\n\n");
  return { subject, text, html };
};
