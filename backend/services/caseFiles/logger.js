/*
  THE CASES STORE'S LOG: the same JSON lines and the same Grafana Loki push as the kids store (services/kids/logger.js),
  under service="cases". See CASES_LOGGING.md for every event and for queries.
*/
import { write, makeRequestLog, errorFields, maskEmail, whoIs } from "../kids/logger.js";

const SERVICE = "cases";

export const clog = {
  debug: (event, fields) => write("debug", event, fields, SERVICE),
  info: (event, fields) => write("info", event, fields, SERVICE),
  warn: (event, fields) => write("warn", event, fields, SERVICE),
  error: (event, fields) => write("error", event, fields, SERVICE),
};

export { errorFields, maskEmail, whoIs };

/* One line for every non-GET, every 4xx/5xx and every slow request to the cases API. */
export const casesRequestLog = makeRequestLog(SERVICE, (req) => (req.user?._id ? String(req.user._id) : undefined));
