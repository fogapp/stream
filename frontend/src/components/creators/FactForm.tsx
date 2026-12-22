import { useState } from "react";
import { api } from "@/api/client";
import { CREATOR_PLATFORM_LABELS } from "@/lib/creators";
import { useCreatorChange } from "@/hooks/useCreatorChange";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { MutationForm } from "@/components/ui/MutationForm";
import { Select } from "@/components/ui/Select";
import { CREATOR_PLATFORMS, type CreatorDetail, type CreatorFact, type CreatorFactKind } from "@/types";

const WORDS: Record<CreatorFactKind, { add: string; value: string; placeholder: string }> = {
  detail: { add: "Add a detail", value: "What it is", placeholder: "Vancouver" },
  alias: { add: "Add a name", value: "Name", placeholder: "A nickname or handle" },
  channel: { add: "Add a channel of theirs", value: "Link to the channel", placeholder: "youtube.com/@name" },
  link: { add: "Add a link", value: "Account name or link", placeholder: "northernlion" },
  article: { add: "Add an article", value: "Title", placeholder: "An interview with them" },
};

/** Add something about a creator, or correct what's there. */
export function FactForm({ creator, kind, fact, onClose }: { creator: CreatorDetail; kind: CreatorFactKind; fact?: CreatorFact; onClose: () => void }) {
  const [label, setLabel] = useState(fact?.label ?? "");
  const [value, setValue] = useState(fact?.value ?? "");
  const [url, setUrl] = useState(fact?.url ?? "");
  const [platform, setPlatform] = useState<string>("twitch");
  const words = WORDS[kind];
  const title = fact ? "Correct this" : words.add;
  const given = {
    value,
    ...(kind === "detail" ? { label } : {}),
    ...(kind === "article" ? { url } : {}),
  };
  const save = useCreatorChange<void>(
    creator.id,
    () =>
      fact
        ? api.patch<CreatorDetail>(`/creators/${creator.id}/facts/${fact.id}`, given)
        : api.post<CreatorDetail>(`/creators/${creator.id}/facts`, { kind, ...given, ...(kind === "link" ? { platform } : {}) }),
    onClose,
  );
  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="mb-4 pr-8 text-lg font-semibold text-foreground">{title}</h2>
      <MutationForm mutation={save} label={fact ? "Save" : "Add"}>
        {kind === "link" && !fact ? (
          <Select label="Where" value={platform} onChange={(event) => setPlatform(event.target.value)}>
            {CREATOR_PLATFORMS.map((option) => (
              <option key={option} value={option}>
                {CREATOR_PLATFORM_LABELS[option]}
              </option>
            ))}
          </Select>
        ) : null}
        {kind === "detail" ? <Input label="Name" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Based in" required /> : null}
        <Input label={words.value} value={value} onChange={(event) => setValue(event.target.value)} placeholder={words.placeholder} required />
        {kind === "article" ? <Input label="Link" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" required /> : null}
      </MutationForm>
    </Dialog>
  );
}
