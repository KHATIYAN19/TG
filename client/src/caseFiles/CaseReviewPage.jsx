import { useState } from "react";
import { Link } from "react-router-dom";
import { shopHttp, messageOf } from "./api";
import { CaseShell } from "./shared";
import "./reviews.css";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* /cases/reviews: anyone can leave a review. It stays hidden until the admin publishes it. */
export default function CaseReviewPage() {
  const [f, setF] = useState({ name: "", email: "", stars: 0, comment: "", confirmed: false, website: "" });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState("");
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const check = () => {
    const e = {};
    if (f.name.trim().length < 2) e.name = "Please enter your name.";
    if (!EMAIL.test(f.email.trim())) e.email = "Please enter a valid email address.";
    if (!f.stars) e.stars = "Tap a star to rate.";
    if (f.comment.trim().length < 10) e.comment = "Please write at least 10 characters.";
    if (!f.confirmed) e.confirmed = "Please tick this box to continue.";
    return e;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    const e = check();
    setErrors(e);
    setServerError("");
    const first = Object.keys(e)[0];
    if (first) {
      const el = document.getElementById(`rv-${first}`);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.focus({ preventScroll: true });
      return;
    }
    setBusy(true);
    try {
      await shopHttp.post("/reviews", { ...f, name: f.name.trim(), email: f.email.trim(), comment: f.comment.trim() });
      setDone(true);
    } catch (err) {
      setServerError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CaseShell title="Write a review · Target Trek Cases" description="Tell other detectives what you thought of your case." noindex>
      <main className="rv">
        <div className="cf-wrap">
          <Link className="rv-back" to="/cases">← Back to the cases</Link>
          <div className="rv-card">
            {done ? (
              <div className="rv-done" role="status">
                <h1>Statement received</h1>
                <p className="rv-lead">Thank you. Reviews are checked by our team before they appear on the site. Only your name, stars and comment will ever be shown. Your email stays private.</p>
                <Link to="/cases">Back to the cases</Link>
              </div>
            ) : (
              <form onSubmit={submit} noValidate>
                <h1>Give your statement</h1>
                <p className="rv-lead">How was your case? Only your name, stars and comment can be shown on the site, and only after we approve them. Your email is never shown.</p>

                <div className="rv-field">
                  <label htmlFor="rv-name">Your name</label>
                  <input id="rv-name" type="text" autoComplete="name" maxLength={60} value={f.name} onChange={set("name")} aria-invalid={!!errors.name} />
                  {errors.name && <p className="rv-err" role="alert">{errors.name}</p>}
                </div>

                <div className="rv-field">
                  <label htmlFor="rv-email">Email</label>
                  <input id="rv-email" type="email" inputMode="email" autoComplete="email" maxLength={120} value={f.email} onChange={set("email")} aria-invalid={!!errors.email} />
                  <p className="rv-hint">Private. Used only so we can check the review is real.</p>
                  {errors.email && <p className="rv-err" role="alert">{errors.email}</p>}
                </div>

                <fieldset className="rv-field" id="rv-stars">
                  <legend>Your rating</legend>
                  <div className="rv-stars">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" className={`rv-star${f.stars >= n ? " on" : ""}`} aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-pressed={f.stars === n} onClick={() => setF((p) => ({ ...p, stars: n }))}>
                        ★
                      </button>
                    ))}
                  </div>
                  {errors.stars && <p className="rv-err" role="alert">{errors.stars}</p>}
                </fieldset>

                <div className="rv-field">
                  <label htmlFor="rv-comment">Your review</label>
                  <textarea id="rv-comment" maxLength={600} value={f.comment} onChange={set("comment")} aria-invalid={!!errors.comment} placeholder="Which case did you play? Did you catch the killer?" />
                  <p className="rv-hint">{f.comment.length}/600</p>
                  {errors.comment && <p className="rv-err" role="alert">{errors.comment}</p>}
                </div>

                <div className="rv-hp" aria-hidden="true">
                  <label>Leave this empty <input type="text" tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></label>
                </div>

                <div className="rv-field">
                  <label className="rv-tick" htmlFor="rv-confirmed">
                    <input id="rv-confirmed" type="checkbox" checked={f.confirmed} onChange={set("confirmed")} />
                    <span>I confirm that all the information I entered is correct.</span>
                  </label>
                  {errors.confirmed && <p className="rv-err" role="alert">{errors.confirmed}</p>}
                </div>

                {serverError && <p className="rv-err" role="alert">{serverError}</p>}
                <button className="rv-submit" type="submit" disabled={busy}>{busy ? "Sending…" : "Send my review"}</button>
              </form>
            )}
          </div>
        </div>
      </main>
    </CaseShell>
  );
}
