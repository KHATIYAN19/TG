import { refreshAccessToken as sharedRefresh } from "../lib/authSession";
import axios from "axios";

import BASE_URL from "../utils/Url";
import store from "../Redux/store";
import { logout } from "../Redux/authSlice";

export const API_ROOT = String(BASE_URL).replace(/\/$/, "");
export const WS_URL = `${API_ROOT.replace(/^http/, "ws")}/ws/arena`;

export const http = axios.create({
  baseURL: `${API_ROOT}/api/arena`,
  withCredentials: true,
  timeout: 20000,
});

export const adminHttp = axios.create({
  baseURL: `${API_ROOT}/api/admin/arena`,
  withCredentials: true,
  timeout: 20000,
});

// Admin-only: choose the email provider (Mailtrap / Resend) at runtime.
export const mailHttp = axios.create({
  baseURL: `${API_ROOT}/api/admin/mail`,
  withCredentials: true,
  timeout: 30000,
});

// Admin-only: where book PDFs are stored (Cloudinary / AWS S3) and moving them between the two.
export const bookStorageHttp = axios.create({
  baseURL: `${API_ROOT}/api/admin/book-storage`,
  withCredentials: true,
  timeout: 30000,
});

// Admin-only: Campaign Studio (audiences, templates, queue-backed sending, DLQ).
export const campaignHttp = axios.create({
  baseURL: `${API_ROOT}/api/admin/campaigns`,
  withCredentials: true,
  timeout: 60000,
});

// Book packs: membership status, the book library, book suggestions (signed-in members).
export const membershipHttp = axios.create({
  baseURL: `${API_ROOT}/api/membership`,
  withCredentials: true,
  timeout: 20000,
});

// Memories: credits, payments and the signed-in owner's pages.
export const memoriesHttp = axios.create({
  baseURL: `${API_ROOT}/api/memories`,
  withCredentials: true,
  timeout: 25000,
});

// Resume Lab: the buyer's reviews and payments, the reviewer/admin screens, and file uploads to S3.
export const resumeHttp = axios.create({
  baseURL: `${API_ROOT}/api/resume`,
  withCredentials: true,
  timeout: 30000,
});
export const resumeAdminHttp = axios.create({
  baseURL: `${API_ROOT}/api/admin/resume`,
  withCredentials: true,
  timeout: 30000,
});
// Referrals: members, requests, chat history and payments; admin screens.
export const referralHttp = axios.create({
  baseURL: `${API_ROOT}/api/referral`,
  withCredentials: true,
  timeout: 30000,
});
export const referralAdminHttp = axios.create({
  baseURL: `${API_ROOT}/api/admin/referral`,
  withCredentials: true,
  timeout: 30000,
});
export const REFERRAL_WS_URL = `${API_ROOT.replace(/^http/, "ws")}/ws/referral`;
// Account centre (/profile): profile, devices, activity, password, affiliate sales. Paths start at /api.
export const accountHttp = axios.create({
  baseURL: `${API_ROOT}/api`,
  withCredentials: true,
  timeout: 30000,
});
// Admin-only: Case Files (printable murder mysteries): cases, uploads, payment gateway and orders.
export const caseFilesAdminHttp = axios.create({
  baseURL: `${API_ROOT}/api/admin/case-files`,
  withCredentials: true,
  timeout: 60000,
});
export const uploadsHttp = axios.create({
  baseURL: `${API_ROOT}/api/uploads`,
  withCredentials: true,
  timeout: 20000,
});

const getToken = () => store.getState().auth.token || ""; // in-memory only (never localStorage)

/*
  SESSION HANDLING
  A protected endpoint with no valid session answers 401 with a machine code.
  Members should never see raw server text like "Authentication token missing",
  so every one of those codes is turned into one clear, friendly message.
*/
export const SESSION_CODES = new Set([
  "TOKEN_MISSING", "INVALID_TOKEN", "INVALID_AUTH_HEADER", "INVALID_TOKEN_PAYLOAD",
  "TOKEN_EXPIRED", "TOKEN_REVOKED", "SESSION_NOT_FOUND", "SESSION_REVOKED", "SESSION_ENDED",
]);
const SESSION_MESSAGE = "Your session has ended. Please sign in again.";

export const isSessionError = (error) => SESSION_CODES.has(error?.response?.data?.code);

const sessionError = () => {
  const e = new Error(SESSION_MESSAGE);
  e.response = { status: 401, data: { success: false, code: "SESSION_ENDED", message: SESSION_MESSAGE } };
  return e;
};

// Endpoints a signed-out visitor may call (landing page, signup).
const isPublicCall = (config) => /^\/(public|signup|password|google)(\/|$|\?)/.test(String(config.url || ""));

/* One shared refresh for the whole app (lib/authSession): de-duplicated within the tab and serialised across
   tabs, so this client and the main app never rotate the same refresh cookie at the same moment. */
const refreshAccessToken = () => sharedRefresh();

for (const instance of [http, adminHttp, mailHttp, bookStorageHttp, campaignHttp, membershipHttp, memoriesHttp, resumeHttp, resumeAdminHttp, referralHttp, referralAdminHttp, uploadsHttp, caseFilesAdminHttp, accountHttp]) {
  instance.interceptors.request.use((config) => {
    const token = getToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
      return config;
    }
    // No session: don't even send a protected request that can only fail.
    if (instance !== http || !isPublicCall(config)) return Promise.reject(sessionError());
    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    async (error) => {
      const original = error.config;
      const status = error.response?.status;
      const code = error.response?.data?.code;

      // One silent refresh attempt for an expired access token.
      if (status === 401 && (code === "TOKEN_EXPIRED" || code === "SESSION_NOT_FOUND") && original && !original._retried) {
        original._retried = true;
        try {
          const token = await refreshAccessToken();
          original.headers.Authorization = `Bearer ${token}`;
          return instance(original);
        } catch {
          store.dispatch(logout());
        }
      } else if (status === 401 && getToken() && ((instance !== memoriesHttp && instance !== resumeHttp && instance !== referralHttp) || SESSION_CODES.has(code))) {
        // Memories: only a real "your session ended" answer signs the visitor out. A 401 relayed from a payment gateway must not.
        store.dispatch(logout());
      }

      // 404 from the API itself (not a missing record) means the server is running an
      // older version without this feature. Say so, instead of a bare "not found".
      if (status === 404 && instance !== accountHttp && /not found/i.test(String(error.response?.data?.message || "")) && !error.response?.data?.code) {
        error.response.data.message =
          "This part of the arena isn't available on the server yet. The backend needs to be updated to the latest version.";
        error.response.data.code = "SERVER_OUTDATED";
      }

      // Replace raw server wording with the friendly message for every session failure.
      if (status === 401 && SESSION_CODES.has(code) && error.response?.data) {
        error.response.data.message = SESSION_MESSAGE;
      }
      return Promise.reject(error);
    }
  );
}

export const errMsg = (error) =>
  error?.response?.data?.message ||
  (error?.code === "ECONNABORTED"
    ? "The request timed out. Please try again."
    : !error?.response
      ? "Unable to reach the server. Check your connection."
      : "Something went wrong. Please try again.");

export const errCode = (error) => error?.response?.data?.code;

export const inr = (paise) => {
  const value = (Number(paise) || 0) / 100;
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

export const TOPICS = [
  { value: "HLD", label: "System Design (HLD)", short: "HLD" },
  { value: "LLD", label: "Low-Level Design (LLD)", short: "LLD" },
  { value: "DSA", label: "DSA", short: "DSA" },
  { value: "GENAI", label: "GenAI / LLMs", short: "GenAI" },
  { value: "JAVA", label: "Java & Spring", short: "Java" },
  { value: "FRONTEND", label: "Frontend (React, JS, CSS)", short: "Frontend" },
  { value: "BACKEND", label: "Backend (APIs, services)", short: "Backend" },
  { value: "FULLSTACK", label: "Full-stack", short: "Full-stack" },
  { value: "NODEJS", label: "Node.js & JavaScript", short: "Node.js" },
  { value: "PYTHON", label: "Python", short: "Python" },
  { value: "SQL", label: "SQL & Databases", short: "SQL" },
  { value: "DEVOPS", label: "DevOps & CI/CD", short: "DevOps" },
  { value: "CLOUD", label: "Cloud (AWS, GCP, Azure)", short: "Cloud" },
  { value: "SRE", label: "SRE & Observability", short: "SRE" },
  { value: "SDET", label: "SDET / QA Automation", short: "SDET" },
  { value: "MOBILE", label: "Mobile (Android, iOS, Flutter)", short: "Mobile" },
  { value: "DATAENG", label: "Data Engineering", short: "Data Eng" },
  { value: "DATASCI", label: "Data Science & ML", short: "Data Sci" },
  { value: "CYBERSEC", label: "Cybersecurity", short: "Security" },
  { value: "BEHAVIORAL", label: "HR & Behavioural rounds", short: "Behavioural" },
];
export const LEVELS = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];
export const SLOTS = [
  { value: "weekday_morning", label: "Weekday mornings" },
  { value: "weekday_evening", label: "Weekday evenings" },
  { value: "weekend_morning", label: "Weekend mornings" },
  { value: "weekend_evening", label: "Weekend evenings" },
];
export const COMPANY_TYPES = [
  { value: "student", label: "Student" },
  { value: "startup", label: "Startup" },
  { value: "product", label: "Product company" },
  { value: "service", label: "Service company" },
  { value: "mnc", label: "MNC" },
  { value: "other", label: "Other" },
];

export const LANGUAGES = [
  { value: "english", label: "English" }, { value: "hindi", label: "Hindi" }, { value: "tamil", label: "Tamil" },
  { value: "telugu", label: "Telugu" }, { value: "kannada", label: "Kannada" }, { value: "malayalam", label: "Malayalam" },
  { value: "marathi", label: "Marathi" }, { value: "bengali", label: "Bengali" }, { value: "gujarati", label: "Gujarati" },
  { value: "punjabi", label: "Punjabi" }, { value: "other", label: "Other" },
];
export const SESSION_MODES = [
  { value: "chat", label: "Chat" }, { value: "voice", label: "Voice call" }, { value: "video", label: "Video call" },
];
export const BUDDY_PREFS = [
  { value: "similar_level", label: "Similar level", hint: "Learn at the same pace" },
  { value: "more_experienced", label: "More experienced", hint: "Someone a step ahead" },
  { value: "any", label: "Anyone", hint: "I'm flexible" },
];
export const TIMELINES = [
  { value: "within_1_month", label: "Within 1 month" }, { value: "within_3_months", label: "1–3 months" },
  { value: "within_6_months", label: "3–6 months" }, { value: "exploring", label: "Just exploring" },
];
export const LEVEL_HINTS = {
  beginner: "Learning the basics",
  intermediate: "Comfortable, want polish",
  advanced: "Interview-ready, want sparring",
};
export const SKILL_SUGGESTIONS = {
  HLD: ["caching", "load balancing", "sharding", "kafka", "rate limiting", "consistent hashing"],
  LLD: ["design patterns", "solid", "oop", "uml", "concurrency"],
  DSA: ["arrays", "graphs", "dp", "trees", "recursion", "heaps"],
  GENAI: ["llms", "rag", "prompting", "agents", "embeddings"],
  JAVA: ["spring boot", "jvm", "collections", "multithreading", "hibernate"],
  FRONTEND: ["react", "javascript", "typescript", "css", "performance", "accessibility"],
  BACKEND: ["rest apis", "microservices", "auth", "caching", "message queues", "databases"],
  FULLSTACK: ["react", "node", "apis", "databases", "deployment"],
  NODEJS: ["express", "event loop", "async", "typescript", "nestjs"],
  PYTHON: ["django", "fastapi", "asyncio", "pandas", "testing"],
  SQL: ["joins", "indexing", "query tuning", "transactions", "window functions"],
  DEVOPS: ["docker", "kubernetes", "ci/cd", "terraform", "monitoring", "linux"],
  CLOUD: ["aws", "gcp", "azure", "iam", "networking", "serverless"],
  SRE: ["slos", "incident response", "observability", "capacity planning", "on-call"],
  SDET: ["selenium", "playwright", "api testing", "test strategy", "ci pipelines", "cypress"],
  MOBILE: ["android", "ios", "flutter", "react native", "kotlin", "swift"],
  DATAENG: ["spark", "airflow", "etl", "data modelling", "kafka", "warehousing"],
  DATASCI: ["machine learning", "statistics", "feature engineering", "model evaluation", "python"],
  CYBERSEC: ["owasp", "threat modelling", "cryptography", "networking", "pentesting"],
  BEHAVIORAL: ["star method", "leadership", "conflict", "salary negotiation", "introductions"],
};

export const labelOf = (list, value) => list.find((i) => i.value === value)?.label ?? value;

export const retryAfterOf = (error) => Number(error?.response?.data?.retryAfter) || 0;

export const timeAgo = (date) => {
  const seconds = Math.max(1, Math.floor((Date.now() - new Date(date).getTime()) / 1000));
  const steps = [[60, "s"], [60, "m"], [24, "h"], [30, "d"]];
  let value = seconds;
  for (const [size, unit] of steps) {
    if (value < size) return `${Math.floor(value)}${unit} ago`;
    value /= size;
  }
  return new Date(date).toLocaleDateString();
};
