import { Compass } from "@phosphor-icons/react";

import Button from "../components/ui/Button.jsx";
import { EmptyState } from "../components/ui/PageHero.jsx";
import { notFoundSeo } from "../seo/head.js";
import { useSeo } from "../seo/useSeo.js";

export default function NotFoundPage() {
  useSeo(notFoundSeo());
  return (
    <div className="container-page py-14">
      <EmptyState Icon={Compass} title="This page wandered off" text="Let's get you back to the fun.">
        <Button to="/">Go home</Button>
        <Button to="/shop" variant="outline">Shop toys & games</Button>
      </EmptyState>
    </div>
  );
}
