import { PRODUCT } from "../../config/product.js";
import { FieldError, errorId } from "./Field.jsx";

export default function TermsField({ error, ...input }) {
  const link = "link";
  return (
    <div>
      <div className="flex items-start gap-2.5">
        <input
          id="acceptTerms"
          type="checkbox"
          className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-primary"
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? errorId("acceptTerms") : undefined}
          {...input}
        />
        <p className="text-[13px] leading-relaxed text-muted">
          <label htmlFor="acceptTerms" className="cursor-pointer">I agree to the </label>
          <a className={link} href={PRODUCT.termsUrl} target="_blank" rel="noreferrer">Terms</a> and{" "}
          <a className={link} href={PRODUCT.privacyUrl} target="_blank" rel="noreferrer">Privacy Policy</a>.
        </p>
      </div>
      <FieldError id="acceptTerms">{error}</FieldError>
    </div>
  );
}
