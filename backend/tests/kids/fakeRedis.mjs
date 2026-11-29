/* In-process stand-in for the Upstash Redis REST API (tests only). */
import http from "node:http";

const store = new Map();
const expiry = new Map();
const alive = (k) => {
  const e = expiry.get(k);
  if (e !== undefined && e <= Date.now()) { store.delete(k); expiry.delete(k); }
  return store.has(k);
};
const exec = (cmd) => {
  const [op, ...args] = cmd; const o = String(op).toLowerCase();
  if (o === "mget") return { result: args.map((k) => (alive(k) ? store.get(k) : null)) };
  if (o === "get") return { result: alive(args[0]) ? store.get(args[0]) : null };
  if (o === "set") {
    const [k, v, ...opts] = args; const flags = opts.map((x) => String(x).toLowerCase());
    if (flags.includes("nx") && alive(k)) return { result: null };
    store.set(k, v); expiry.delete(k);
    const ex = flags.indexOf("ex"); if (ex >= 0) expiry.set(k, Date.now() + Number(opts[ex + 1]) * 1000);
    return { result: "OK" };
  }
  if (o === "del") { let n = 0; args.forEach((k) => { if (alive(k)) n += 1; store.delete(k); expiry.delete(k); }); return { result: n }; }
  if (o === "incr") { const v = (alive(args[0]) ? Number(store.get(args[0])) : 0) + 1; store.set(args[0], String(v)); return { result: v }; }
  if (o === "expire") { if (!alive(args[0])) return { result: 0 }; expiry.set(args[0], Date.now() + Number(args[1]) * 1000); return { result: 1 }; }
  if (o === "ttl") { if (!alive(args[0])) return { result: -2 }; const e = expiry.get(args[0]); return { result: e === undefined ? -1 : Math.ceil((e - Date.now()) / 1000) }; }
  return { error: "unsupported in fake" };
};
const redisServer = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    let parsed = [];
    try { parsed = JSON.parse(body); } catch { /* ignore */ }
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/pipeline") || req.url.startsWith("/multi-exec")) return res.end(JSON.stringify(parsed.map(exec)));
    const out = exec(parsed);
    if (out.error) res.statusCode = 400;
    res.end(JSON.stringify(out));
  });
});
await new Promise((r) => redisServer.listen(0, "127.0.0.1", r));

/* Tests that make many requests from one address start their limits afresh. */
redisServer.flush = () => { store.clear(); expiry.clear(); };

export default redisServer;
