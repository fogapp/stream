import { Eye, EyeOff } from "lucide-react";
import { useSetWatched } from "@/hooks/useSetWatched";
import { IconButton } from "@/components/ui/IconButton";

/** Mark it watched (or back) from the card, without opening its "…". */
export function MarkWatchedButton({ item, className }: { item: { kind: "video"; id: string; title: string; watched: boolean }; className?: string }) {
  const mark = useSetWatched();
  const Icon = item.watched ? EyeOff : Eye;
  return (
    <IconButton
      label={item.watched ? "Mark as unwatched" : "Mark as watched"}
      onClick={() => mark.mutate({ item, watched: !item.watched, announce: item.title })}
      disabled={mark.isPending}
      className={className}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </IconButton>
  );
}
