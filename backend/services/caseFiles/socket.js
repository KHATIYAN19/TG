import { WebSocketServer } from "ws";
import CaseOrder from "../../models/caseFiles/CaseOrder.js";
import { auth } from "../../Middleware/auth.js";
import { accessLevel, buyerDelivery, onDeliveryChange } from "./delivery.js";

/*
  LIVE DELIVERY UPDATES  (ws://…/ws/case-orders)
  client → server  {type:"watch", orderId, token}   a buyer: the private order link's token, or the lookup's view token. Must be the FIRST frame (≤ 5 s).
                   {type:"admin", token}            an admin's session token
                   {type:"ping"}
  server → client  {type:"ready", role}
                   {type:"order", orderId, delivery}                 (buyer) the same object as the REST answer, after every change
                   {type:"order_updated", orderId, stage, buyer}     (admin) something changed: refresh that order
                   {type:"error", code, message}
  Nothing is trusted from the client: the token is checked the same way as the REST API, the Origin against the CORS allow-list.
  This keeps connections in this server's memory. If more than one server instance runs, a change made on another instance reaches
  a watcher only at its next refresh, which is why the pages also check again every minute.
*/
const AUTH_TIMEOUT_MS = 5000;
const HEARTBEAT_MS = 30000;
const MAX_PAYLOAD = 2 * 1024;
const MAX_PER_IP = 20;
const MAX_TOTAL = 2000;

const watchers = new Map(); // orderId -> Set<{ ws, level }>
const admins = new Set();
const perIp = new Map();
let total = 0;

const send = (ws, payload) => { if (ws.readyState === 1) ws.send(JSON.stringify(payload)); };

const authenticate = (token) =>
  new Promise((resolve) => {
    const header = (n) => (n.toLowerCase() === "authorization" ? `Bearer ${token}` : undefined);
    const req = { cookies: {}, get: header, header };
    auth(req, { status() { return this; }, json: () => resolve(null) }, () => resolve(req));
  });

onDeliveryChange((order) => {
  const set = watchers.get(order.orderId);
  if (set) for (const w of set) send(w.ws, { type: "order", orderId: order.orderId, delivery: buyerDelivery(order, w.level) });
  for (const ws of admins) send(ws, { type: "order_updated", orderId: order.orderId, stage: order.delivery?.stage || "" });
});

export const watcherCount = () => ({ buyers: [...watchers.values()].reduce((n, s) => n + s.size, 0), admins: admins.size });

export const attachCaseOrderSocket = (server, { isOriginAllowed = () => true, path = "/ws/case-orders" } = {}) => {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });

  server.on("upgrade", (request, socket, head) => {
    let pathname = "";
    try { pathname = new URL(request.url, "http://localhost").pathname; } catch { /* ignore */ }
    if (pathname !== path) return;
    const origin = request.headers.origin;
    if (origin && !isOriginAllowed(origin)) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); return socket.destroy(); }
    const ip = String(request.headers["x-forwarded-for"] || request.socket.remoteAddress || "").split(",")[0].trim();
    if (total >= MAX_TOTAL || (perIp.get(ip) || 0) >= MAX_PER_IP) { socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n"); return socket.destroy(); }
    wss.handleUpgrade(request, socket, head, (ws) => { ws.clientIp = ip; wss.emit("connection", ws, request); });
  });

  wss.on("connection", (ws) => {
    total += 1;
    perIp.set(ws.clientIp, (perIp.get(ws.clientIp) || 0) + 1);
    let entry = null; // the buyer's registration
    let isAdminSocket = false;
    let alive = true;
    ws.on("pong", () => { alive = true; });
    const authTimer = setTimeout(() => { if (!entry && !isAdminSocket) ws.close(4001, "Auth timeout"); }, AUTH_TIMEOUT_MS);
    const beat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, HEARTBEAT_MS);

    ws.on("message", async (raw) => {
      let frame;
      try { frame = JSON.parse(raw.toString()); } catch { return send(ws, { type: "error", code: "BAD_FRAME", message: "Invalid message" }); }
      if (frame?.type === "ping") return send(ws, { type: "pong" });
      if (entry || isAdminSocket) return; // nothing else is accepted once registered
      try {
        if (frame?.type === "admin") {
          const req = typeof frame.token === "string" ? await authenticate(frame.token) : null;
          if (!req || req.user?.role !== "admin") { send(ws, { type: "error", code: "UNAUTHORIZED", message: "Admins only" }); return ws.close(4002, "Unauthorized"); }
          isAdminSocket = true;
          admins.add(ws);
          clearTimeout(authTimer);
          return send(ws, { type: "ready", role: "admin" });
        }
        if (frame?.type === "watch") {
          const orderId = String(frame.orderId || "").slice(0, 60);
          const order = await CaseOrder.findOne({ orderId }).select("orderId accessNonce delivery status blocked").lean();
          const level = order ? accessLevel(order, frame.token) : null;
          if (!order || !level || order.delivery?.type !== "physical") { send(ws, { type: "error", code: "NOT_FOUND", message: "Order not found" }); return ws.close(4004, "Not found"); }
          entry = { ws, level, orderId };
          if (!watchers.has(orderId)) watchers.set(orderId, new Set());
          watchers.get(orderId).add(entry);
          clearTimeout(authTimer);
          send(ws, { type: "ready", role: "buyer" });
          return send(ws, { type: "order", orderId, delivery: buyerDelivery(order, level) });
        }
        send(ws, { type: "error", code: "AUTH_REQUIRED", message: "Send watch or admin first" });
        ws.close(4001, "Auth required");
      } catch {
        send(ws, { type: "error", code: "SERVER", message: "Something went wrong" });
        ws.close(1011, "Error");
      }
    });

    ws.on("close", () => {
      clearTimeout(authTimer);
      clearInterval(beat);
      total -= 1;
      const n = (perIp.get(ws.clientIp) || 1) - 1;
      if (n <= 0) perIp.delete(ws.clientIp); else perIp.set(ws.clientIp, n);
      admins.delete(ws);
      if (entry) {
        const set = watchers.get(entry.orderId);
        set?.delete(entry);
        if (set && !set.size) watchers.delete(entry.orderId);
      }
    });
    ws.on("error", () => {});
  });
  return wss;
};
