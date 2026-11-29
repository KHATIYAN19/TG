/* Categories, levels, languages and types from the API (public). */
import { api } from "../api/client.js";
import { useFetch } from "../hooks/useFetch.js";

export const useOptions = () => useFetch(() => api("/guidance-sessions/options", { method: "GET" }), "options");
export const pairs = (list = []) => list.map((o) => [o.key, o.label]);
