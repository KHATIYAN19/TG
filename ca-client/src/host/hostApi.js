import { api, query } from "../api/client.js";

export const hostGet = (path, params) => api(`/host${path}${query(params)}`, { method: "GET", auth: true });
export const hostSend = (method, path, body) => api(`/host${path}`, { method, body: body || {}, auth: true });
