/**
 * Les réglages du site public : le filtre cathodique posé sur tout le site, allumé ou non, et sa force ; les phrases
 * du bandeau jaune de la ligne du bas, sur l'accueil ; l'accueil réservé (seulement les vidéos et le globe).
 */
import { sql } from "drizzle-orm";
import type { Tx } from "../access.ts";
import { siteSettings } from "../schema.ts";

/** Le filtre cathodique : allumé ou non, et sa force en pour cent (100 : l'effet d'origine). */
export type SiteLook = { crtFilter: boolean; crtStrength: number };

/** Le site tel qu'il était avant les réglages : ce qu'on rend quand la ligne manque (migration pas appliquée). */
export const DEFAULT_SITE_LOOK: SiteLook = { crtFilter: true, crtStrength: 100 };

export async function getSiteLook(tx: Tx): Promise<SiteLook> {
  const [row] = await tx.select({ crtFilter: siteSettings.crtFilter, crtStrength: siteSettings.crtStrength }).from(siteSettings).limit(1);
  return row ?? DEFAULT_SITE_LOOK;
}

/**
 * Les phrases d'origine du bandeau jaune, celles que pose la migration 0025_bandeau_jaune.sql : les phrases du site
 * d'avant (src/scripts/settings.ts), sans « CLIQUER ICI », le bandeau ne se cliquant plus.
 */
export const DEFAULT_BANNER_PHRASES: readonly string[] = Object.freeze([
  "RECHERCHE DE CONTRIBUTEURS RADIO",
  "LOOKING FOR RADIO CONTRIBUTORS",
  "DJ'S",
  "PODCASTS",
  "GENRES SPECIALISTS",
  "MUSIC ENTHUSIASTS",
  "PARABOLE RADIO COMING SOON",
  "CA VA PETER !!",
]);

/**
 * Les phrases du bandeau jaune, dans leur ordre ; aucune : le bandeau est caché. Elles sont lues dans la ligne entière
 * (to_jsonb) plutôt que par leur colonne : tant que la migration 0025 n'est pas appliquée, la colonne manque, et l'on
 * rend les phrases d'origine au lieu d'une erreur. De même si la ligne manque.
 */
export async function getBannerPhrases(tx: Tx): Promise<string[]> {
  const [row] = await tx
    .select({ phrases: sql<unknown>`to_jsonb(${siteSettings}) -> 'banner_phrases'` })
    .from(siteSettings)
    .limit(1);
  const phrases = row?.phrases;
  return Array.isArray(phrases) && phrases.every((phrase) => typeof phrase === "string") ? phrases : [...DEFAULT_BANNER_PHRASES];
}

/**
 * L'accueil réservé : allumé, l'accueil ne montre que les vidéos de fond et le globe (src/pages/index.astro). Lu dans
 * la ligne entière (to_jsonb), comme les phrases : tant que la migration 0026 n'est pas appliquée, la colonne manque,
 * et l'accueil reste complet au lieu d'une erreur. De même si la ligne manque.
 */
export async function getHomeTeaser(tx: Tx): Promise<boolean> {
  const [row] = await tx
    .select({ teaser: sql<unknown>`to_jsonb(${siteSettings}) -> 'home_teaser'` })
    .from(siteSettings)
    .limit(1);
  return row?.teaser === true;
}
