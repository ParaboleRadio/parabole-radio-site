// ---------- L'HISTORIQUE (les derniers morceaux de la station, HISTORY_URL dans settings.ts) ----------
// Attend {items: [{played_at, title, artist, album}]}, du plus récent au plus ancien. Depuis les retours du 15 décembre,
// il n'a plus de panneau ni de touche dans la ligne du bas : JUSTE AVANT, dans la ligne ON AIR, le déplie
// (juste-avant.ts).
import type { History, Track } from "../lib/station/types";
import { HISTORY_URL } from "./settings";
import { station } from "./state";
import { fetchJson, withQuery } from "./util";

/** Le même passage : même artiste et même titre, commencé à moins de 10 minutes d'écart (l'historique de Radio Cult et son direct ne donnent pas tout à fait le même début). */
export const samePlay = (a: Track | null | undefined, b: Track | null | undefined) =>
  !!(a && b) &&
  a.title.toLowerCase() === b.title.toLowerCase() &&
  (a.artist || "").toLowerCase() === (b.artist || "").toLowerCase() &&
  !(Math.abs(Date.parse(a.played_at!) - Date.parse(b.played_at!)) > 600000);

/**
 * Les morceaux déjà diffusés, du plus récent au plus ancien, sans celui qui passe. La station inscrit un morceau
 * quelques minutes après sa fin : les morceaux vus passer sur cette page (state.ts) comblent le trou. Sans HISTORY_URL,
 * le morceau d'avant que donne le direct (Radiocompas : previous), s'il y en a un.
 */
export async function dejaDiffuses(passe: Track | null, limite = 20): Promise<Track[]> {
  if (!HISTORY_URL) {
    const avant = station.now?.previous;
    return avant && avant.title ? [avant] : [];
  }
  const { items = [] } = await fetchJson<History>(withQuery(HISTORY_URL, `limit=${limite}`), { cache: "no-store" });
  return items
    .concat(station.played.filter((p) => !items.some((it) => samePlay(it, p))))
    .filter((it) => it.title && !samePlay(it, passe))
    .sort((a, b) => (Date.parse(b.played_at!) || 0) - (Date.parse(a.played_at!) || 0))
    .slice(0, limite);
}
