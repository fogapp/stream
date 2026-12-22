import { api } from "@/api/client";
import { useConnectionSettings } from "@/hooks/useConnectionSettings";
import { useDraft } from "@/hooks/useDraft";
import { useFormMutation } from "@/hooks/useFormMutation";
import { keys } from "@/lib/queryKeys";
import { ConnectionCard } from "@/components/settings/ConnectionCard";
import { ConnectionTestLine } from "@/components/settings/TestResultLine";
import { CardBody } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { MutationForm } from "@/components/ui/MutationForm";
import { QueryState } from "@/components/ui/PageState";
import { Toggle } from "@/components/ui/Toggle";
import type { WebSearchSettings } from "@/types";

/** Web search: the household's SearXNG, which creators are looked up with (PROPOSAL §5.6). */
export function WebSearchCard() {
  const { settings, test, current, saved, patch } = useConnectionSettings<WebSearchSettings>("/web_search_setting", keys.webSearch);
  const draft = useDraft<{ url: string }>(current, { url: "" });
  const save = useFormMutation({
    mutationFn: () => api.patch<WebSearchSettings>("/web_search_setting", { web_search_setting: draft.values() }),
    onSuccess: (data) => {
      draft.reset();
      saved(data);
    },
    fallback: "Could not save SearXNG's address",
  });

  return (
    <ConnectionCard
      title="Web search"
      setUp={current !== null}
      enabled={current?.enabled}
      test={current ? test : null}
      description="Finds articles, interviews and accounts for the people in Creators, through your own SearXNG. Optional."
    >
      <CardBody className="space-y-4">
        {current ? (
          <>
            <ConnectionTestLine test={test} stored={current} />
            <Toggle label="Search the web for creators" checked={current.enabled} onChange={(enabled) => patch({ web_search_setting: { enabled } })} />
          </>
        ) : null}
        <QueryState query={settings} errorMessage="Could not load the web search settings.">
          {() => (
            <MutationForm mutation={save} label="Save">
              <Input
                label="Address"
                value={draft.value("url")}
                onChange={(event) => draft.set("url", event.target.value)}
                placeholder="http://searxng:8080"
                hint="SearXNG's JSON format has to be on: search.formats in its settings."
              />
            </MutationForm>
          )}
        </QueryState>
      </CardBody>
    </ConnectionCard>
  );
}
