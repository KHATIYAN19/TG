/*
  Where to send someone once they have logged in or signed up: the page that asked them to, or the one
  they were on when they pressed "Sign in".
*/
import { useLocation } from "react-router-dom";

const KEY = "kids.returnTo";

/* Only paths inside this site, so a crafted link can't send people elsewhere after login. */
export const safePath = (path) => (typeof path === "string" && /^\/(?![/\\])/.test(path) ? path : "");

/* For a link or redirect to /login or /signup: state={useHere()} */
export const useHere = () => {
  const { pathname, search, hash } = useLocation();
  return { from: pathname + search + hash };
};

export const rememberReturn = (path) => {
  try { sessionStorage.setItem(KEY, path); } catch { /* storage blocked */ }
};
export const recallReturn = () => {
  try { return safePath(sessionStorage.getItem(KEY)); } catch { return ""; }
};
export const forgetReturn = () => {
  try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
};
