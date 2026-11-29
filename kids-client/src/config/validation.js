/* Quick checks for instant feedback. The server (backend/controllers/kids/schemas.js) has the final say. */
export const PASSWORD_RULES = [
  { label: "8+ characters", test: (v) => v.length >= 8 },
  { label: "Upper case letter", test: (v) => /[A-Z]/.test(v) },
  { label: "Lower case letter", test: (v) => /[a-z]/.test(v) },
  { label: "A number", test: (v) => /\d/.test(v) },
  { label: "A symbol", test: (v) => /[^A-Za-z0-9]/.test(v) },
];

export const emailError = (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? "" : "Enter a valid email");
export const nameError = (v) => (v.trim().length >= 2 ? "" : "Enter your name");

export const passwordError = (v) => {
  if (new TextEncoder().encode(v).length > 72) return "Password is too long (72 characters at most)";
  return PASSWORD_RULES.every((r) => r.test(v)) ? "" : "Your password does not meet all the rules";
};

export const matchError = (a, b) => (b && a === b ? "" : "Passwords do not match");

/* Drops empty messages. */
export const onlyErrors = (errors) => Object.fromEntries(Object.entries(errors).filter(([, v]) => v));
