import { useState, type FormEvent } from "react";
import { Upload } from "lucide-react";
import { marketingApi } from "@/lib/marketingApi";
import { Modal } from "@/pages/admin/ui/Dialog";
import { friendlyError } from "@/pages/admin/ui/friendly";
import { Button, ErrorNotice, Field, Input } from "@/pages/admin/ui/primitives";

export function SequenceImportDialog({ onClose, onImported }: {
  onClose: () => void;
  onImported: (id: number) => void;
}) {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      if (file.size > 2_000_000) throw new Error("Choose a JSON file under 2 MB.");
      let source: unknown;
      try {
        source = JSON.parse(await file.text());
      } catch {
        throw new Error("This file could not be read as JSON.");
      }
      const imported = await marketingApi.importSequenceDraft(source);
      onImported(imported.id);
    } catch (error) {
      setError(friendlyError(error, "Could not import this sequence."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title="Import sequence draft"
      description="Upload a campaign source file or a previous export. A file with the same campaign key updates the existing review draft."
      onOpenChange={open => { if (!open && !busy) onClose(); }}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="import-sequence-draft" disabled={!file || busy}>
            <Upload />
            {busy ? "Importing…" : "Import draft"}
          </Button>
        </>
      }
    >
      <form id="import-sequence-draft" onSubmit={submit} className="space-y-3">
        <Field label="Campaign JSON file">
          <Input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={event => setFile(event.target.files?.[0])}
          />
        </Field>
        <p className="text-sm text-ink-soft">You can edit, preview and send yourself a test after import. Sending to subscribers requires verified campaign rules.</p>
        {error && <ErrorNotice message={error} />}
      </form>
    </Modal>
  );
}
