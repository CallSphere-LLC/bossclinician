import { useEffect, useState } from "react";
import { adminApi } from "@/lib/api";
import type { WebsiteDocument } from "@/components/website/WebsiteSections";
import { Button } from "./primitives";

interface Props {
  page: string;
  publishedRevision?: number | null;
  disabled: boolean;
  onRestore: (document: WebsiteDocument) => void;
}

export function PublicationHistory({ page, publishedRevision, disabled, onRestore }: Props) {
  const [versions, setVersions] = useState<{ revision: number; publishedAt: string }[]>([]);
  const [revision, setRevision] = useState(0);
  const [document, setDocument] = useState<WebsiteDocument | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    adminApi.websiteDraftHistory(page).then((items) => {
      if (active) setVersions(items);
    }).catch(() => { if (active) setError("Could not load published versions."); });
    return () => { active = false; };
  }, [page, publishedRevision]);

  useEffect(() => {
    if (!revision) return;
    let active = true;
    adminApi.websiteDraftVersion(page, revision).then((result) => {
      if (active) setDocument(result);
    }).catch(() => { if (active) setError("Could not load that version."); });
    return () => { active = false; };
  }, [page, revision]);

  if (error) return <p role="alert">{error}</p>;
  if (!versions.length) return null;
  return <div className="flex flex-wrap items-center gap-3">
    <label>Published versions{" "}
      <select value={revision} onChange={(event) => {
        setDocument(null);
        setRevision(Number(event.target.value));
      }}>
        <option value={0}>Choose a version</option>
        {versions.map((item) => <option key={item.revision} value={item.revision}>
          Revision {item.revision} · {new Date(item.publishedAt).toLocaleString()}
        </option>)}
      </select>
    </label>
    <Button type="button" variant="secondary" disabled={disabled || !document}
      onClick={() => { if (document) onRestore(document); }}>Load into private draft</Button>
  </div>;
}
