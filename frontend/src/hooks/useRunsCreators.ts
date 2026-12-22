import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useProfile";

/** Whether this is someone who finds and chooses creators' videos, rather than only watching them. */
export function useRunsCreators(): boolean {
  const { user } = useAuth();
  const { profile } = useProfile();
  return user?.role === "admin" && profile?.kind !== "kid";
}
