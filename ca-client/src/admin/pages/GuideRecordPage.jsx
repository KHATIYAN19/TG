/* An admin reading, editing and checking someone's CA record. */
import { useState } from "react";
import { useParams } from "react-router-dom";
import { SealCheck } from "@phosphor-icons/react";

import { adminGet, adminSend } from "../../api/client.js";
import GuideProfileEditor from "../../components/guide/GuideProfileEditor.jsx";
import { Btn, PageHeader } from "../ui/kit.jsx";
import { useAction } from "../ui/useAction.jsx";
import { usePermissions } from "../usePermissions.js";

export default function GuideRecordPage() {
  const { id } = useParams();
  return <Record key={id} id={id} />;
}

function Record({ id }) {
  const can = usePermissions();
  // Bumped after verifying, so the record is loaded again.
  const [version, setVersion] = useState(0);
  const [name, setName] = useState("");
  const { open, dialog } = useAction(() => setVersion((v) => v + 1));
  const path = `/hosts/${id}/guide-profile`;

  const verify = (verified) => open({
    title: verified ? "Mark record as checked" : "Remove the checked mark",
    description: verified ? "Only after you have seen proof, such as mark sheets. Students will see “Record checked by our team”." : "Students will see the record as shared by the guide.",
    confirmLabel: verified ? "Mark as checked" : "Remove mark",
    submit: () => adminSend("POST", `${path}/verify`, { verified }),
    done: () => (verified ? "Record marked as checked." : "Mark removed."),
  });

  return (
    <div className="grid gap-5">
      <PageHeader title="Guide's CA record" subtitle={name} back={{ to: `/admin/users/${id}`, label: "Back to the user" }} />
      <GuideProfileEditor
        key={version} cacheKey={`admin-guide-${id}-${version}`}
        load={async () => { const data = await adminGet(path); setName(`${data.user.name} (${data.user.email})`); return data; }}
        save={async (body) => { const data = await adminSend("PUT", path, body); setVersion((v) => v + 1); return data; }}
      >
        {(data) => data.complete && id !== can.me.id && (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3.5 text-sm">
            <span className="flex-1">{data.verified ? "Students see this record as checked by your team." : "Not checked yet."}</span>
            <Btn variant={data.verified ? "outline" : "primary"} size="sm" icon={SealCheck} onClick={() => verify(!data.verified)}>{data.verified ? "Remove checked mark" : "Mark as checked"}</Btn>
          </div>
        )}
      </GuideProfileEditor>
      {dialog}
    </div>
  );
}
