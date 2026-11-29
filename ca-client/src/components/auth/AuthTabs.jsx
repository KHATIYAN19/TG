import { NavLink, useLocation } from "react-router-dom";

const TABS = [
  { to: "/signup", label: "Create account" },
  { to: "/login", label: "Log in" },
];

export default function AuthTabs() {
  // Keeps "where to go after signing in" (for example My bookings) when switching tabs.
  const { state } = useLocation();
  return (
    <nav aria-label="Sign up or log in" className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-soft-line bg-soft p-1">
      {TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          replace
          state={state?.from ? { from: state.from } : undefined}
          className={({ isActive }) =>
            `grid min-h-10 place-items-center rounded-[9px] px-2 whitespace-nowrap text-center text-[13px] font-bold transition xs:text-sm ${
              isActive ? "bg-surface text-primary shadow-sm" : "text-muted hover:text-primary"
            }`
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
