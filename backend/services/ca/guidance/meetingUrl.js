/*
  MEETING LINK CHECK. Only the SHAPE of the link is checked: https, a known meeting service (exact
  host, so look-alikes fail), and a path that really is a meeting. The server never opens the link
  (that would let anyone make it call arbitrary addresses, and meeting sites answer 200 even for
  rooms that do not exist). Whether the room works is confirmed by a person: "verify meeting".
*/
const dotted = (host, domain) => host === domain || host.endsWith(`.${domain}`);

export const MEETING_PROVIDERS = Object.freeze({
  google_meet: {
    label: "Google Meet",
    example: "https://meet.google.com/abc-defg-hij",
    host: (h) => h === "meet.google.com",
    path: (u) => /^\/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/[a-z0-9]{6,60})\/?$/.test(u.pathname),
  },
  zoom: {
    label: "Zoom",
    example: "https://us05web.zoom.us/j/1234567890",
    host: (h) => dotted(h, "zoom.us"),
    path: (u) => /^\/(?:(?:j|w)\/\d{9,12}|my\/[A-Za-z0-9._-]{3,60}|(?:meeting|webinar)\/register\/[\w-]{5,100})\/?$/.test(u.pathname),
  },
  teams: {
    label: "Microsoft Teams",
    example: "https://teams.microsoft.com/l/meetup-join/...",
    host: (h) => h === "teams.microsoft.com" || h === "teams.live.com",
    path: (u) => /^\/(?:l\/meetup-join\/.{10,}|meet\/[\w-]{5,})/.test(u.pathname),
  },
  webex: {
    label: "Webex",
    example: "https://company.webex.com/meet/name",
    host: (h) => h.endsWith(".webex.com"),
    path: (u) => /^\/(?:meet|join)\/[\w.-]{2,}/.test(u.pathname) || (/\/j\.php$/.test(u.pathname) && u.searchParams.has("MTID")),
  },
  jitsi: {
    label: "Jitsi Meet",
    example: "https://meet.jit.si/your-room-name",
    host: (h) => h === "meet.jit.si",
    path: (u) => /^\/[^/]{6,100}$/.test(u.pathname),
  },
});

export const PROVIDER_KEYS = Object.freeze(Object.keys(MEETING_PROVIDERS));
const MAX_LENGTH = 1000;

const bad = (message) => ({ valid: false, message });
const good = (provider, url) => ({
  valid: true,
  provider,
  providerLabel: MEETING_PROVIDERS[provider]?.label || url.hostname,
  url: url.href,
});

/* { valid: true, provider, providerLabel, url }  or  { valid: false, message } */
export const checkMeetingUrl = (raw, { allowedProviders, extraMeetingDomains = [] }) => {
  const text = String(raw ?? "").trim();
  if (!text) return bad("Enter the meeting link");
  if (text.length > MAX_LENGTH) return bad("The meeting link is too long");
  // Spaces, control characters and backslashes are read differently by different programs.
  if (/[\s\\\u0000-\u001f\u007f]/.test(text)) return bad("The meeting link cannot contain spaces or backslashes");

  let url;
  try {
    url = new URL(text);
  } catch {
    return bad("Enter a full link starting with https://");
  }

  if (url.protocol !== "https:") return bad("The meeting link must start with https://");
  if (url.username || url.password) return bad("The meeting link cannot contain a user name or password");
  if (url.port) return bad("The meeting link cannot use a custom port");
  url.hash = "";
  const host = url.hostname;

  const key = PROVIDER_KEYS.find((k) => MEETING_PROVIDERS[k].host(host));
  if (key) {
    const provider = MEETING_PROVIDERS[key];
    if (!allowedProviders.includes(key)) return bad(`${provider.label} links are not allowed right now`);
    if (key === "zoom" && (url.pathname.startsWith("/s/") || url.searchParams.has("zak") || url.searchParams.has("zpk"))) {
      return bad("This is your Zoom HOST link: anyone with it can run your meeting. Use the participant invite link.");
    }
    if (!provider.path(url)) return bad(`This is not a ${provider.label} meeting link. It should look like ${provider.example}`);
    return good(key, url);
  }

  if (extraMeetingDomains.includes(host)) {
    return url.pathname.length > 1 ? good("custom", url) : bad("Paste the link to the meeting itself, not only the website");
  }

  const names = allowedProviders.map((k) => MEETING_PROVIDERS[k]?.label).filter(Boolean).join(", ");
  return bad(`This website is not an allowed meeting service. Use ${names || "a service your admin allows"}.`);
};
