import { Gear, Plus } from "@phosphor-icons/react";

import SessionList from "../sessions/SessionList.jsx";
import { LinkBtn, PageHeader } from "../ui/kit.jsx";

export default function SessionsPage() {
  return (
    <div className="grid gap-5">
      <PageHeader title="Guidance sessions" subtitle="Every session from every host.">
        <LinkBtn to="/admin/settings" icon={Gear}>Rules</LinkBtn>
        <LinkBtn to="/admin/sessions/new" variant="primary" icon={Plus}>New session</LinkBtn>
      </PageHeader>
      <SessionList />
    </div>
  );
}
