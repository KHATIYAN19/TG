/* Target Trek Cases has its own header and footer: the Target Trek navbar and footer are switched off on /cases (App.jsx). */
import { Link, useLocation } from "react-router-dom";
import { BUSINESS, GRIEVANCE_OFFICER, GRIEVANCE_SLA } from "../config/businessInfo";
import { openConsentSettings } from "../lib/consent";
import { useReviews } from "./ReviewsWall.jsx";
import { useDeliveryInfo } from "./delivery.jsx";

export const SUPPORT_EMAIL = "supporttargettrek@gmail.com";
const helpMail = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Help with Target Trek Cases")}`;

function Logo() {
  return (
    <Link to="/cases" className="cf-logo" aria-label="Target Trek Cases: all cases">
      <img src="/brand/target-trek-cases-mark.svg" alt="" width="42" height="42" />
      <span>
        <b>
          Target<em>Trek</em>
        </b>
        <i>Confidential</i>
      </span>
    </Link>
  );
}

export function CaseHeader() {
  const { pathname } = useLocation();
  const onHome = pathname.replace(/\/+$/, "") === "/cases";
  const hasReviews = useReviews().length > 0; // the link needs something to jump to
  const physical = useDeliveryInfo().mode === "physical";
  return (
    <header className="cf-header">
      <div className="cf-wrap">
        <Logo />
        <nav aria-label="Target Trek Cases">
          <Link className="cf-header-how" to="/cases#how">
            How it works
          </Link>
          {hasReviews && (
            <Link className="cf-header-snitch" to="/cases#reviews" aria-label="Witnesses talk: read the reviews">
              🕵️<span> Snitch Board</span>
            </Link>
          )}
          {physical && (
            <Link className="cf-header-how" to="/cases/track">
              Check order details
            </Link>
          )}
          {!onHome && (
            <Link className="cf-header-cta" to="/cases">
              All cases
            </Link>
          )}
          {onHome && (
            <Link className="cf-header-cta" to="/cases#cases">
              Cases
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}

export function CaseFooter() {
  const delivery = useDeliveryInfo();
  const physical = delivery.mode === "physical";
  return (
    <footer className="cf-footer">
      <div className="cf-wrap">
        <section id="cf-help" className="cf-help" aria-labelledby="cf-help-h">
          <div>
            <h2 id="cf-help-h">Need help?</h2>
            <p>Write to us about a payment, a download or a file that won&apos;t open.</p>
            <a className="cf-help-mail" href={helpMail}>
              {SUPPORT_EMAIL}
            </a>
          </div>
          <div>
            <h3>Include these so we can find your order</h3>
            <ul>
              <li>The email address you used to buy</li>
              <li>Your order ID or payment reference</li>
              <li>What went wrong, with a screenshot if you can</li>
            </ul>
            <p className="cf-help-tip">
              Paid but can&apos;t find your files? First search your inbox and spam folder for “Target Trek”.
            </p>
          </div>
        </section>

        <div className="cf-footer-grid">
          <div className="cf-footer-brand">
            <Logo />
            <p>Printable mystery cases. Download, print, study the evidence and work out who did it.</p>
          </div>
          <nav aria-label="Explore">
            <h3>Explore</h3>
            <Link to="/cases">All cases</Link>
            <Link to="/cases#how">How it works</Link>
            <Link to="/cases/checkout">Checkout</Link>
            {physical && <Link to="/cases/track">Check order details</Link>}
            <a href="https://www.targettrek.in">targettrek.in</a>
          </nav>
          <nav aria-label="Policies">
            <h3>Policies</h3>
            <Link to="/terms-of-service">Terms of Service</Link>
            <Link to="/privacy-policy">Privacy Policy</Link>
            <Link to="/refund-policy">Refund Policy</Link>
            <button type="button" onClick={openConsentSettings}>
              Cookie settings
            </button>
          </nav>
          <div>
            <h3>Good to know</h3>
            {physical ? (
              <>
                <p>Printed case kit, delivered to your address{delivery.includePdf ? ", with the PDF files too" : ""}.</p>
                <p>No cancellations and no refunds. A replacement is sent only if the item is wrong or damaged: email us a video of you opening the parcel.</p>
                <p><Link to="/cases/track">Check order details</Link></p>
              </>
            ) : (
              <>
                <p>Digital PDF download. Nothing is shipped.</p>
                <p>All sales are final and non-refundable, except as set out in our Refund Policy.</p>
              </>
            )}
          </div>
        </div>

        <div className="cf-legal">
          {(BUSINESS.legalName || BUSINESS.address) && (
            <p>{[BUSINESS.legalName, BUSINESS.address, BUSINESS.gstin && `GSTIN ${BUSINESS.gstin}`].filter(Boolean).join(" · ")}</p>
          )}
          <p>
            Complaints: {GRIEVANCE_OFFICER.name ? `${GRIEVANCE_OFFICER.name}, ${GRIEVANCE_OFFICER.designation}, ` : "Grievance Officer, "}
            <a href={`mailto:${GRIEVANCE_OFFICER.email}`}>{GRIEVANCE_OFFICER.email}</a>. Acknowledged within{" "}
            {GRIEVANCE_SLA.acknowledgeHours} hours and resolved within {GRIEVANCE_SLA.resolveDays} days.
          </p>
          <p>© {new Date().getFullYear()} Target Trek. All rights reserved.</p>
        </div>
      </div>
      <p className="cf-noship">{physical ? "Delivered to your door. No cancellation, no refund: replacement only if the item is wrong." : "Printable case. Nothing will be shipped."}</p>
    </footer>
  );
}
