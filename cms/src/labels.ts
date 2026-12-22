/** Les libellés français des valeurs de la base, pour les écrans d'admin (le site a les siens, en anglais : SHOW…). */
import type { ArtistRole, AudioStatus, ContentStatus, FacetScope, ShowType, TeamRole } from "./schema.ts";

export const LABELS = {
  status: { draft: "Brouillon", published: "Publié" } satisfies Record<ContentStatus, string>,
  showType: { dj_set: "DJ set", playlist: "Playlist", podcast: "Podcast" } satisfies Record<ShowType, string>,
  artistRole: { resident: "Résident·e", guest: "Invité·e" } satisfies Record<ArtistRole, string>,
  teamRole: { admin: "Admin", editor: "Éditeur" } satisfies Record<TeamRole, string>,
  /** Ce que range un filtre. */
  facetScope: { show: "Émissions", artist: "Résident·es", event: "Événements" } satisfies Record<FacetScope, string>,
  /** Où en est un fichier son envoyé par un résident (audio_file.status). */
  audioStatus: {
    uploading: "En route",
    received: "À écouter",
    approved: "Validé",
    sending: "Envoi vers SoundCloud",
    sent: "Sur SoundCloud",
    failed: "Envoi en échec",
  } satisfies Record<AudioStatus, string>,
  /** Les deux bouts de l'échelle du mood (show.energy). */
  energy: { low: "Calme", high: "Énergique" },
};

/**
 * L'échelle du mood d'une émission : de 1 (calme) à 4 (énergique), quatre crans depuis le 4 nov. 2026. La base accepte
 * encore 5 (contrainte show_energy, d'avant) : un 5 enregistré se lit 4 partout (clampEnergy).
 */
export const ENERGY = { min: 1, max: 4 } as const;

/** Un mood tel qu'on l'affiche : dans l'échelle, un ancien 5 compté 4 ; null reste null. */
export const clampEnergy = (value: number | null): number | null => (value == null ? null : Math.min(Math.max(value, ENERGY.min), ENERGY.max));

/**
 * Les pronoms d'un artiste : ceux qu'on propose d'un clic (sa fiche dans l'admin, sa page d'envoi), et la longueur au
 * plus. On peut en écrire d'autres (« she/they ») : la personne les donne comme elle veut.
 */
export const PRONOUNS = { max: 40, choices: ["elle", "il", "iel", "elle/iel", "il/iel", "elles", "ils", "iels"] } as const;

/** Des pronoms remis au propre : une seule ligne, sans les parenthèses qui les entourent souvent (« (elle) »). */
export const tidyPronouns = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/^\(([^()]*)\)$/, "$1").trim();
