/* Six boxes that behave like one field: typing moves on, backspace moves back, paste fills all. */
import { useEffect, useRef } from "react";

const LENGTH = 6;

export default function OtpInput({ value, onChange, disabled, invalid, describedBy }) {
  const boxes = useRef([]);
  const focus = (i) => boxes.current[Math.max(0, Math.min(LENGTH - 1, i))]?.focus();

  useEffect(() => { focus(0); }, []);

  /* Writes `digits` starting at box `index`. The value never has gaps. */
  const write = (index, digits) => {
    const at = Math.min(index, value.length);
    onChange((value.slice(0, at) + digits + value.slice(at + digits.length)).slice(0, LENGTH));
    focus(at + digits.length);
  };

  const onInput = (index, raw) => {
    let digits = raw.replace(/\D/g, "");
    if (!digits) return;
    // The box already had a digit and one more was typed: keep only the new one.
    const old = value[index];
    if (old && digits.length === 2) digits = digits.replace(old, "") || old;
    write(index, digits);
  };

  const onKeyDown = (index, event) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      const at = value[index] ? index : Math.min(index, value.length) - 1;
      if (at < 0) return;
      onChange(value.slice(0, at) + value.slice(at + 1));
      focus(at);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focus(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focus(index + 1);
    }
  };

  return (
    <div role="group" aria-label="6-digit code" className="grid grid-cols-6 gap-1.5 xs:gap-2">
      {Array.from({ length: LENGTH }, (_, i) => (
        <input
          key={i}
          ref={(node) => { boxes.current[i] = node; }}
          className="field !h-[54px] min-w-0 !px-0 text-center !text-[22px] font-bold"
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid ? "true" : undefined}
          aria-describedby={describedBy}
          value={value[i] || ""}
          disabled={disabled}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onFocus={(e) => e.target.select()}
          onPaste={(e) => {
            e.preventDefault();
            const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, LENGTH);
            if (digits) write(digits.length === LENGTH ? 0 : i, digits);
          }}
        />
      ))}
    </div>
  );
}
