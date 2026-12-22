/**
 * Les réglages du site public dans l'admin (écran Vidéos de fond) : l'accueil réservé (seulement les vidéos et le
 * globe) ; le filtre cathodique posé sur tout le site, allumé ou éteint, et sa force ; les phrases du bandeau jaune de
 * la ligne du bas, sur l'accueil. Une seule ligne, posée par la migration ; l'équipe la change (la base refuse les
 * autres sans erreur, d'où la vérification du retour).
 */
import type { Tx } from "../access.ts";
import { getBannerPhrases, getHomeTeaser, getSiteLook, type SiteLook } from "../read/site.ts";
import { siteSettings } from "../schema.ts";
import type { NotSaved } from "./common.ts";
import type { FieldErrors } from "./input.ts";

/** La force la plus faible et la plus forte du filtre, en pour cent (la base vérifie les mêmes bornes). */
export const CRT_STRENGTH = { min: 10, max: 200 } as const;

/**
 * Le bandeau jaune : 20 phrases au plus (la base vérifie le même nombre), de 60 caractères au plus chacune (le
 * bandeau est étroit : une phrase courte s'y lit mieux).
 */
export const BANNER_PHRASES = { max: 20, length: 60 } as const;

/** Le message d'un compte qui n'a pas le droit de changer les réglages (la base n'a rien écrit). */
const NOT_ALLOWED = "Les réglages du site n'ont pas été enregistrés : ton compte n'a pas le droit de les changer.";

export { getBannerPhrases, getHomeTeaser, getSiteLook };

/** Change le filtre cathodique : allumé ou non, et sa force (arrondie, entre 10 et 200 %). */
export async function saveSiteLook(tx: Tx, change: Partial<SiteLook>): Promise<{ ok: true; look: SiteLook } | NotSaved> {
  const values: Partial<SiteLook> = {};
  if (change.crtFilter !== undefined) values.crtFilter = change.crtFilter === true;
  if (change.crtStrength !== undefined) {
    const strength = Math.round(Number(change.crtStrength));
    if (!Number.isFinite(strength) || strength < CRT_STRENGTH.min || strength > CRT_STRENGTH.max)
      return { ok: false, errors: { crtStrength: `La force du filtre va de ${CRT_STRENGTH.min} à ${CRT_STRENGTH.max} %.` } };
    values.crtStrength = strength;
  }
  if (!Object.keys(values).length) return { ok: true, look: await getSiteLook(tx) };
  const [saved] = await tx.update(siteSettings).set(values).returning({ crtFilter: siteSettings.crtFilter, crtStrength: siteSettings.crtStrength });
  return saved ? { ok: true, look: saved } : { ok: false, errors: { form: NOT_ALLOWED } };
}

/**
 * Vérifie les phrases du bandeau jaune, dans l'ordre de l'écran : chacune sur une ligne, les espaces remis au propre,
 * les vides oubliées. Les erreurs : « phrases » pour la liste (trop de phrases), « phrases.2 » pour la troisième phrase
 * gardée (trop longue). Une liste vide est permise : elle cache le bandeau. Une phrase peut revenir plusieurs fois.
 */
export function readBannerPhrases(input: readonly unknown[]): { phrases: string[]; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const phrases = input
    .map((phrase) =>
      String(phrase ?? "")
        .replace(/[\s\p{Cc}]+/gu, " ")
        .trim(),
    )
    .filter(Boolean);
  if (phrases.length > BANNER_PHRASES.max) errors.phrases = `${BANNER_PHRASES.max} phrases au plus : il y en a ${phrases.length}.`;
  phrases.forEach((phrase, index) => {
    const length = [...phrase].length;
    if (length > BANNER_PHRASES.length) errors[`phrases.${index}`] = `${length} caractères : ${BANNER_PHRASES.length} au plus.`;
  });
  return { phrases, errors };
}

/** Remplace les phrases du bandeau jaune, dans l'ordre donné. Rend celles enregistrées. */
export async function saveBannerPhrases(tx: Tx, input: readonly unknown[]): Promise<{ ok: true; phrases: string[] } | NotSaved> {
  const { phrases, errors } = readBannerPhrases(input);
  if (Object.keys(errors).length) return { ok: false, errors };
  const [saved] = await tx.update(siteSettings).set({ bannerPhrases: phrases }).returning({ phrases: siteSettings.bannerPhrases });
  return saved ? { ok: true, phrases: saved.phrases } : { ok: false, errors: { form: NOT_ALLOWED } };
}

/**
 * Allume ou éteint l'accueil réservé : allumé, l'accueil ne montre que les vidéos de fond, qu'on zappe, et le globe en
 * haut à droite ; les autres pages restent ouvertes par leur adresse. Rend l'état enregistré.
 */
export async function saveHomeTeaser(tx: Tx, on: boolean): Promise<{ ok: true; teaser: boolean } | NotSaved> {
  const [saved] = await tx.update(siteSettings).set({ homeTeaser: on === true }).returning({ teaser: siteSettings.homeTeaser });
  return saved ? { ok: true, teaser: saved.teaser } : { ok: false, errors: { form: NOT_ALLOWED } };
}
