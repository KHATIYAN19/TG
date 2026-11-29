/* Placeholder: the real profile comes in a later step. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { SignOut, SquaresFour, UserCircle } from "@phosphor-icons/react";

import { useAuth } from "../auth/AuthProvider.jsx";
import { ADMIN_PATH, ADMIN_PERMISSIONS, HOST_PERMISSION, hasAny } from "../auth/guards.jsx";
import { useMeta } from "../config/MetaProvider.jsx";
import { FailureAlert } from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import Logo from "../components/ui/Logo.jsx";

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const { productName } = useMeta();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  useEffect(() => { document.title = `Your profile | ${productName}`; }, [productName]);

  const onLogout = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await logout();
    } catch (error) {
      setFailure(error);
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo />
        </div>
      </header>
      <main className="safe-area mx-auto w-full max-w-5xl flex-1 pt-6 sm:pt-10">
        <div className="card mx-auto grid max-w-xl gap-5 p-5 sm:p-8">
          <div className="flex items-center gap-3.5">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-soft text-primary">
              <UserCircle size={32} weight="duotone" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-extrabold tracking-[-0.01em]">Welcome, {user.name.split(" ")[0]}</h1>
              <p className="break-all text-sm text-muted">{user.email}</p>
            </div>
          </div>
          <p className="rounded-xl border border-soft-line bg-soft px-4 py-3 text-sm text-body">
            You're signed in. Your profile page is coming soon.
          </p>
          <Link to="/my-bookings" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[15px] font-bold text-on-primary hover:bg-primary-hover">
            My bookings
          </Link>
          <Link to="/sessions" className="link justify-self-center">Browse guidance sessions</Link>
          {hasAny(user, [HOST_PERMISSION]) && <Link to="/host" className="link justify-self-center">Open my guide area</Link>}
          {hasAny(user, ADMIN_PERMISSIONS) && (
            <Link to={ADMIN_PATH} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[15px] font-bold text-on-primary hover:bg-primary-hover">
              <SquaresFour size={18} weight="bold" aria-hidden="true" />
              Open admin dashboard
            </Link>
          )}
          <FailureAlert failure={failure} />
          <Button variant="outline" busy={busy} onClick={onLogout}>
            <SignOut size={18} weight="bold" aria-hidden="true" />
            Log out
          </Button>
        </div>
      </main>
    </div>
  );
}
