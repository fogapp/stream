import { useState } from "react";
import { api } from "@/api/client";
import { useCreatorChange } from "@/hooks/useCreatorChange";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { MutationForm } from "@/components/ui/MutationForm";
import { Textarea } from "@/components/ui/Textarea";
import { Toggle } from "@/components/ui/Toggle";
import type { CreatorDetail } from "@/types";

const FIELDS = ["name", "real_name", "bio"] as const;

type Field = (typeof FIELDS)[number];

/** Correct who they are. What's written here, a refresh leaves alone. */
export function EditCreator({ creator, onClose }: { creator: CreatorDetail; onClose: () => void }) {
  const [draft, setDraft] = useState<Record<Field, string>>({ name: creator.name, real_name: creator.real_name ?? "", bio: creator.bio ?? "" });
  const [budget, setBudget] = useState(String(creator.disk_budget_gb));
  const [shorts, setShorts] = useState(creator.get_shorts);
  const settings = {
    ...(Number(budget) === creator.disk_budget_gb ? {} : { disk_budget_gb: Number(budget) }),
    ...(shorts === creator.get_shorts ? {} : { get_shorts: shorts }),
  };
  // Only what changed: a field sent is a field no refresh touches again.
  const save = useCreatorChange<void>(
    creator.id,
    () => api.patch<CreatorDetail>(`/creators/${creator.id}`, { ...Object.fromEntries(FIELDS.filter((field) => draft[field] !== (creator[field] ?? "")).map((field) => [field, draft[field]])), ...settings }),
    onClose,
  );
  const set = (field: Field) => (event: { target: { value: string } }) => setDraft({ ...draft, [field]: event.target.value });
  return (
    <Dialog label={`Edit ${creator.name}`} onClose={onClose}>
      <h2 className="mb-4 pr-8 text-lg font-semibold text-foreground">Edit {creator.name}</h2>
      <MutationForm mutation={save} label="Save">
        <Input label="Name" value={draft.name} onChange={set("name")} required />
        <Input label="Real name" value={draft.real_name} onChange={set("real_name")} />
        <Textarea label="About" rows={6} value={draft.bio} onChange={set("bio")} hint="What you change stays yours: looking them up again won't undo it." />
        <Input
          label="Disk space for their videos, in GB"
          type="number"
          min={1}
          max={100_000}
          value={budget}
          onChange={(event) => setBudget(event.target.value)}
          hint="When it's full, the videos watched longest ago make room. Ones nobody has finished never do."
          required
        />
        <Toggle label="Download Shorts too" hint="From channels you include. You can always pick one yourself." checked={shorts} onChange={setShorts} />
      </MutationForm>
    </Dialog>
  );
}
