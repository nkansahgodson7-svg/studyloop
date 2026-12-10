import { useSyncExternalStore } from "react";
import { avatarById, type AvatarSpec } from "@/lib/avatars";
import { meCache } from "./cache";

export { AVATARS, type AvatarSpec } from "@/lib/avatars";

/** The signed-in user's avatar, or one picked from their id until they choose. */
export function useAvatar(): AvatarSpec {
  const me = useSyncExternalStore(meCache.subscribe, meCache.get, () => null);
  return avatarById(me?.avatar, me?.id ?? 0);
}

/** Shows the pick at once and saves it on the account; puts the old one back if saving fails. */
export async function chooseAvatar(id: string): Promise<boolean> {
  const previous = meCache.get();
  if (!previous) return false;
  meCache.set({ ...previous, avatar: id });
  try {
    const res = await fetch("/api/me/avatar", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ avatar: id })
    });
    if (res.ok) return true;
  } catch {
    // fall through to the revert
  }
  meCache.set(previous);
  return false;
}
