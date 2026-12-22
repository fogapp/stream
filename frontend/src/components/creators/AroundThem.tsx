import type { ReactNode } from "react";
import { plural } from "@/lib/format";
import type { CreatorDetail } from "@/types";

/** Who they appear with and what they play or talk about, counted from what was found. */
export function AroundThem({ around, name }: { around: CreatorDetail["around"]; name: string }) {
  if (around.people.length === 0 && around.topics.length === 0) return null;
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
      {around.people.length > 0 ? (
        <Group title="Seen with" hint={`Credited beside ${name} in what was found.`}>
          {around.people.map((person) => (
            <li key={person.name}>
              <a href={person.url} target="_blank" rel="noopener noreferrer" className={`${CHIP} hover:border-primary hover:text-primary`} title={plural(person.videos, "video")}>
                {person.name}
                <span className="text-xs text-muted">{person.videos}</span>
              </a>
            </li>
          ))}
        </Group>
      ) : null}
      {around.topics.length > 0 ? (
        <Group title="Games and topics" hint="What their own titles keep naming.">
          {around.topics.map((topic) => (
            <li key={topic.name} className={CHIP} title={plural(topic.videos, "video")}>
              {topic.name}
              <span className="text-xs text-muted">{topic.videos}</span>
            </li>
          ))}
        </Group>
      ) : null}
    </div>
  );
}

const CHIP = "inline-flex items-center gap-2 rounded-full border border-border px-3 py-0.5 text-sm text-foreground transition-colors";

function Group({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0">
      <h2 className="font-semibold text-foreground">{title}</h2>
      <p className="mb-3 text-xs text-muted">{hint}</p>
      <ul className="flex flex-wrap gap-2">{children}</ul>
    </section>
  );
}
