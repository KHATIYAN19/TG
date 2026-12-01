/*
  Starting downloads, in any browser. The server answers every file as an attachment, so the browser's own
  download manager takes it and the page stays where it is. That is the one way that works in Safari,
  Chrome, Firefox and Samsung Internet alike: no pop-ups, and no file held in the page's memory.
*/
export const startDownload = (url) => window.location.assign(url);

export const fileSize = (bytes) =>
  bytes >= 1048576 * 1024 ? `${(bytes / (1048576 * 1024)).toFixed(1)} GB`
    : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/* Which instructions to show first. An iPad says it is a Mac, but a Mac has no touch screen. */
export const deviceKind = (agent = navigator.userAgent, touches = navigator.maxTouchPoints) =>
  /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touches > 1) ? "ios" : /Android/.test(agent) ? "android" : "computer";

/*
  A browser built into another app. Many of these can't save files: they show nothing at all when
  Download is tapped. Returns the app's name, "this app" for an unnamed one, or "" in a real browser.
*/
const APPS = [[/Instagram/, "Instagram"], [/FBAN|FBAV|FB_IAB/, "Facebook"], [/WhatsApp/, "WhatsApp"], [/Snapchat/, "Snapchat"], [/LinkedInApp/, "LinkedIn"], [/Twitter/, "X"], [/Line\//, "LINE"], [/MicroMessenger/, "WeChat"], [/Pinterest/, "Pinterest"], [/GSA\//, "the Google app"]];
export const inAppBrowser = (agent = navigator.userAgent) =>
  APPS.find(([pattern]) => pattern.test(agent))?.[1] || (/; wv\)/.test(agent) ? "this app" : "");

/* The downloads page of one order. With a key it opens without signing in: share it with nobody. */
export const downloadsPath = (orderId, orderKey) => `/downloads?order=${encodeURIComponent(orderId)}${orderKey ? `#key=${orderKey}` : ""}`;
