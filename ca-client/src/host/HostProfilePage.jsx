import { useAuth } from "../auth/AuthProvider.jsx";
import GuideProfileEditor from "../components/guide/GuideProfileEditor.jsx";
import { LinkBtn, PageHeader } from "../admin/ui/kit.jsx";
import { hostGet, hostSend } from "./hostApi.js";

export default function HostProfilePage({ back = { to: "/host", label: "My slots" } }) {
  const { user } = useAuth();
  return (
    <div className="grid gap-5">
      <PageHeader title="My CA record" subtitle="Your results and attempts. Required before you can add slots." back={back}>
        <LinkBtn to={back.to.startsWith("/admin") ? "/admin/sessions/new" : "/host/new"}>Add slots</LinkBtn>
      </PageHeader>
      <GuideProfileEditor cacheKey={`guide-${user.id}`} load={() => hostGet("/guide-profile")} save={(body) => hostSend("PUT", "/guide-profile", body)} />
    </div>
  );
}
