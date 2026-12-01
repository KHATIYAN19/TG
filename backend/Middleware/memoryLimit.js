/*
  A per-IP limit kept in this server's memory. For the very few requests that must not wait for anything:
  the usual limiter asks Redis before every request, which costs a network round trip each time (and much more
  after a quiet spell, while the connection is opened again).

  Use it only where a request is cheap to answer and reveals nothing private. Each server counts on its own.
*/
export const memoryLimit = ({ limit, windowMs = 60_000, maxAddresses = 20_000 }) => {
  let counts = new Map();
  let resetAt = 0;
  return (req, res, next) => {
    const now = Date.now();
    // One shared window; starting afresh also keeps the memory used small.
    if (now >= resetAt || counts.size >= maxAddresses) {
      counts = new Map();
      resetAt = now + windowMs;
    }
    const address = req.ip || req.socket?.remoteAddress || "unknown";
    const count = (counts.get(address) || 0) + 1;
    counts.set(address, count);
    if (count <= limit) return next();
    const retryAfter = Math.max(1, Math.ceil((resetAt - now) / 1000));
    res.set("Retry-After", String(retryAfter));
    return res.status(429).json({ success: false, code: "RATE_LIMIT_EXCEEDED", message: "Too many requests. Please try again later.", retryAfter });
  };
};
