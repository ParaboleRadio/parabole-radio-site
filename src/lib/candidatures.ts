/**
 * Les candidatures (/candidater, cms/README.md, 9.17), côté serveur : le CMS des candidatures sur la base du site (le
 * dépôt, les réglages, les styles à cocher).
 */
import { createCandidatures, type Candidatures } from "@parabole/cms";
import { database } from "./cms";

export const candidaturesDuSite = async (): Promise<Candidatures> => createCandidatures(await database());

/** L'action du widget Turnstile de la page : un jeton d'un autre widget (celui de l'antenne) ne vaut rien ici. */
export const ACTION_CANDIDATURE = "candidature";

/**
 * Ce que la radio dit à qui veut candidater : le chapeau de la page Candidater, repris mot pour mot dans le bandeau
 * CANDIDATER de la page À propos. Une seule écriture : les deux pages disent toujours la même chose.
 */
export const CHAPEAU_CANDIDATER: readonly string[] = [
  "DJ set, podcast ou playlist : envoie ton émission à Parabole Radio.",
  "Ce n'est pas une garantie de passer, mais si on valide ton émission, tu recevras une réponse par mail\u00a0!",
];
