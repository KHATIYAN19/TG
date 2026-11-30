/* The files of a printable book, each with its download button. */
import { useState } from "react";
import { DownloadSimple, FilePdf } from "@phosphor-icons/react";

import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";

const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function FileRow({ file, getLink }) {
  const [left, setLeft] = useState(file.downloadsLeft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const none = left === 0;

  const download = async () => {
    setBusy(true);
    setError("");
    try {
      const link = await getLink(file.id);
      setLeft(link.downloadsLeft);
      // The link is sent as an attachment, so the page stays where it is.
      window.location.assign(link.url);
    } catch (e) {
      setError(e.message);
      if (e.code === "DOWNLOAD_LIMIT") setLeft(0);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="space-y-2 rounded-2xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-grape-soft text-primary"><FilePdf size={22} weight="duotone" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-bold">{file.name}</p>
          <p className="text-xs text-muted">
            {size(file.size)}
            {left !== null && ` · ${left} download${left === 1 ? "" : "s"} left`}
          </p>
        </div>
        <Button type="button" size="sm" variant="buy" busy={busy} disabled={none} onClick={download} aria-label={`Download ${file.name}`}>
          <DownloadSimple size={18} weight="bold" aria-hidden="true" /> Download
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
    </li>
  );
}

export default function Files({ files, getLink }) {
  if (!files.length) return null;
  return <ul className="space-y-2">{files.map((f) => <FileRow key={f.id} file={f} getLink={getLink} />)}</ul>;
}
