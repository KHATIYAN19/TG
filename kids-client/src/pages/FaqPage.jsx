import { useEffect, useState } from "react";
import { Question } from "@phosphor-icons/react";

import { storeApi } from "../api/store.js";
import Faq from "../components/seo/Faq.jsx";
import PageHero from "../components/ui/PageHero.jsx";
import { SUPPORT_EMAIL } from "../config/product.js";
import { siteFaq } from "../seo/faq.js";
import { faqSeo } from "../seo/head.js";
import { useSeo } from "../seo/useSeo.js";

export default function FaqPage() {
  const [shop, setShop] = useState(null);
  useEffect(() => { window.scrollTo(0, 0); storeApi.shop().then(setShop, () => {}); }, []);
  useSeo(faqSeo({ shop }));

  return (
    <>
      <PageHero title="Help & FAQs" text="Quick answers about ordering, printable books, delivery and returns." Icon={Question} crumbs={[["Help & FAQs"]]} />
      <div className="container-page max-w-3xl space-y-10 py-8">
        {siteFaq(shop).map(([group, items]) => (
          <section key={group} aria-label={group}>
            <h2 className="mb-4 text-2xl font-bold">{group}</h2>
            <Faq items={items} />
          </section>
        ))}
        <p className="rounded-blob border-2 border-sun bg-sun-soft p-5">Still stuck? Email <a className="link break-all" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with your order ID.</p>
      </div>
    </>
  );
}
