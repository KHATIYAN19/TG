/*
  AD ATTRIBUTION (kids store). Same idea as client/src/lib/attribution.js, trimmed for this site.
  An ad visit is saved for 30 days; the checkout sends it with the order, and the server keeps it on the order
  (backend/utils/attribution.js decides the platform), so the sale can be reported to Meta after the payment-gateway trip.

  Simplest Meta ad link: add ?aff=meta to the destination. Dynamic tags also work:
    ?utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&campaign_id={{campaign.id}}&adset_id={{adset.id}}&ad_id={{ad.id}}
*/
const KEY = "kids.attribution";
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const META_SOURCES = ["facebook", "fb", "ig", "instagram", "meta"];
const PAID_MEDIUMS = ["paid", "cpc", "ppc", "paid_social", "paidsocial", "display", "cpm", "social_paid"];

const val = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : undefined);
const cookie = (name) => {
  try {
    return document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) || undefined;
  } catch { return undefined; }
};

const isMeta = (a) => {
  if (a.fbclid) return true;
  if (META_SOURCES.includes((a.aff || "").toLowerCase())) return true;
  return META_SOURCES.includes((a.utmSource || "").toLowerCase()) && (PAID_MEDIUMS.includes((a.utmMedium || "").toLowerCase()) || a.adId || a.campaignId);
};

const read = () => {
  try {
    const found = JSON.parse(localStorage.getItem(KEY));
    return found && found.expiresAt > Date.now() ? found : null;
  } catch { return null; }
};

/* Call once on app start: saves the touch only when the address carries a Meta ad signal. */
export const captureAttribution = () => {
  const p = new URLSearchParams(window.location.search);
  const touch = {
    fbclid: val(p.get("fbclid")),
    aff: val(p.get("aff")),
    utmSource: val(p.get("utm_source")),
    utmMedium: val(p.get("utm_medium")),
    utmCampaign: val(p.get("utm_campaign")),
    utmContent: val(p.get("utm_content")),
    utmTerm: val(p.get("utm_term")),
    campaignId: val(p.get("campaign_id")) || val(p.get("utm_id")),
    adsetId: val(p.get("adset_id")),
    adId: val(p.get("ad_id")),
  };
  if (!isMeta(touch)) return;
  const now = Date.now();
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...touch, landingPath: window.location.pathname, touchedAt: new Date(now).toISOString(), expiresAt: now + WINDOW_MS }));
  } catch { /* storage blocked: the sale is simply not attributed */ }
};

/* Sent with every order. Always an object; platform is "organic" without an ad touch. */
export const getAttribution = () => {
  const stored = read();
  const fbp = cookie("_fbp");
  if (!stored) {
    const fbc = cookie("_fbc");
    return fbc ? { platform: "meta", fbc, fbp } : { platform: "organic", fbp };
  }
  const { expiresAt, ...touch } = stored;
  // Meta's cookie format: fb.1.<click time ms>.<fbclid>
  const fbc = cookie("_fbc") || (touch.fbclid ? `fb.1.${Date.parse(touch.touchedAt) || Date.now()}.${touch.fbclid}` : undefined);
  return { ...touch, fbc, fbp, platform: "meta", adConsent: true };
};

/* Campaign ids to attach to pixel events, only for a Meta-ad visitor. */
export const campaignParams = () => {
  const a = getAttribution();
  if (a.platform !== "meta") return {};
  return {
    ...(a.campaignId && { campaign_id: a.campaignId }), ...(a.adsetId && { adset_id: a.adsetId }),
    ...(a.adId && { ad_id: a.adId }), ...(a.utmCampaign && { utm_campaign: a.utmCampaign }),
  };
};
