/* Where new uploads are stored. Keys live in the server's environment and are never shown here. */
import { Database } from "@phosphor-icons/react";

import { Select } from "../components/fields.jsx";
import Alert from "../ui/Alert.jsx";
import { Badge } from "../ui/index.jsx";
import { Group, Row } from "./layout.jsx";

export default function StorageSettings({ form, set, saved, options, error }) {
  const chosen = options.find((o) => o.id === form.storage.provider) || options[0];
  const changed = form.storage.provider !== saved.storage.provider;

  return (
    <Group icon={Database} id="storage" title="File storage" text="Pictures, previews, downloads and videos of the kids store.">
      <Row title="Store new uploads in" text="Files you uploaded earlier stay where they are and keep working. Changing this moves nothing.">
        <Select label="Storage service" value={form.storage.provider} onChange={(provider) => set({ storage: { provider } })} error={error}
          options={options.map((o) => [o.id, o.configured ? o.label : `${o.label} (not set up)`])} />
        {changed && !chosen.configured && <Alert>{chosen.label} is not set up on this server. Add {chosen.missing.join(", ")} to the server's environment first.</Alert>}
        {changed && chosen.configured && <p className="text-[13px] text-muted">Saving first sends a test file to {chosen.label}. The setting changes only if that works.</p>}
        {chosen.videosGoTo !== chosen.label && <p className="text-[13px] text-muted">Videos can't be stored in {chosen.label}. They will go to {chosen.videosGoTo}.</p>}
        {chosen.id === "cloudinary" && (
          <p className="text-[13px] text-muted">
            Your Cloudinary plan limits the size of each file, so large ebooks or audio may be refused. On free accounts, allow delivery of PDF and ZIP files in Cloudinary&apos;s security settings. Admin file downloads there keep Cloudinary&apos;s file name.
          </p>
        )}
      </Row>
      <Row title="Services on this server">
        <ul className="space-y-2">
          {options.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{o.label}</span>
              <Badge tone={o.configured ? "green" : "gray"}>{o.configured ? "Set up" : "Not set up"}</Badge>
              {saved.storage.provider === o.id && <Badge tone="blue">New uploads</Badge>}
              {o.configured && o.bucket && <span className="break-all text-[13px] text-muted">{o.bucket}</span>}
            </li>
          ))}
        </ul>
      </Row>
    </Group>
  );
}
