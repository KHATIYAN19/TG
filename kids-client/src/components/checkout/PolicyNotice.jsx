import { Link } from "react-router-dom";

/* Shown right above the pay button. Opens in a new tab so a half-filled checkout isn't lost. */
const Policy = ({ to, children }) => <Link to={to} target="_blank" rel="noopener" className="link">{children}</Link>;

export default function PolicyNotice() {
  return (
    <p className="text-sm text-muted">
      By ordering you agree to our <Policy to="/terms">Terms</Policy>, <Policy to="/refund-policy">Cancellation & Refund</Policy>,{" "}
      <Policy to="/returns">Return & Replacement</Policy>, <Policy to="/shipping">Shipping</Policy> and <Policy to="/privacy">Privacy</Policy> policies.
    </p>
  );
}
