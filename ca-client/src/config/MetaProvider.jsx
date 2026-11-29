/* Public settings from the API: the product name and the Google client id. */
import { createContext, useContext, useEffect, useState } from "react";

import { api } from "../api/client.js";
import { PRODUCT } from "./product.js";

const MetaContext = createContext({ productName: PRODUCT.fallbackName, googleClientId: null });

export function MetaProvider({ children }) {
  const [meta, setMeta] = useState({ productName: PRODUCT.fallbackName, googleClientId: null });

  useEffect(() => {
    let active = true;
    api("/meta", { method: "GET" })
      .then((data) => {
        if (active) setMeta({ productName: data.productName || PRODUCT.fallbackName, googleClientId: data.googleClientId });
      })
      .catch(() => { /* keep the fallback; forms will show their own errors */ });
    return () => { active = false; };
  }, []);

  return <MetaContext.Provider value={meta}>{children}</MetaContext.Provider>;
}

export const useMeta = () => useContext(MetaContext);
