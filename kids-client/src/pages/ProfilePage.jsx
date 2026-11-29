import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CaretRight, Package, PuzzlePiece, ShoppingBag, SignOut, SquaresFour, UserCircle } from "@phosphor-icons/react";

import { useAuth } from "../auth/AuthContext.jsx";
import Alert from "../components/ui/Alert.jsx";
import Button from "../components/ui/Button.jsx";
import PageHero from "../components/ui/PageHero.jsx";
import { PRODUCT } from "../config/product.js";

/* The account hub: where to go from here, and logging out. */
export default function ProfilePage() {
  const { user, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { document.title = `My account | ${PRODUCT.name}`; }, []);

  const signOut = async () => {
    setBusy(true);
    setError("");
    try {
      await logout();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const links = [
    { to: "/library", Icon: Package, title: "My orders", text: "Track, cancel, return, rate and download.", tone: "bg-sky-soft" },
    { to: "/cart", Icon: ShoppingBag, title: "My cart", text: "See what's waiting and check out.", tone: "bg-mint-soft" },
    { to: "/shop", Icon: PuzzlePiece, title: "Shop toys & games", text: "Flash cards, puzzles and kits.", tone: "bg-sun-soft" },
    user.role === "admin" && { to: "/admin/dashboard", Icon: SquaresFour, title: "Store admin", text: "Products, orders, returns and settings.", tone: "bg-grape-soft" },
  ].filter(Boolean);

  return (
    <>
      <PageHero title={`Hi, ${user.name.split(" ")[0]}!`} text={user.email} Icon={UserCircle} crumbs={[["My account"]]} />
      <div className="container-page max-w-3xl space-y-5 py-8">
        <ul className="grid gap-4 sm:grid-cols-2">
          {links.map(({ to, Icon, title, text, tone }) => (
            <li key={to}>
              <Link to={to} className={`flex h-full items-center gap-4 rounded-3xl p-5 transition hover:-translate-y-0.5 hover:shadow-soft ${tone}`}>
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-surface text-primary shadow-card"><Icon size={30} weight="duotone" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1"><span className="block font-display text-lg font-semibold">{title}</span><span className="block text-sm text-muted">{text}</span></span>
                <CaretRight size={18} weight="bold" className="shrink-0 text-primary" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        {error && <Alert>{error}</Alert>}
        <div className="text-center">
          <Button type="button" variant="outline" busy={busy} onClick={signOut}><SignOut size={20} weight="bold" aria-hidden="true" /> Log out</Button>
        </div>
      </div>
    </>
  );
}
