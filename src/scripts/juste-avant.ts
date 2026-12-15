// ---------- JUSTE AVANT (le PREVIOUS de la maquette), dans la ligne ON AIR ----------
// La touche JUSTE AVANT, ou un clic sur le texte qui défile (la seule façon sur téléphone, où la touche n'a pas la
// place), déplie une page de télétexte sous la ligne. Depuis les retours du 15 décembre, elle porte tout le détail de
// l'historique, dont le panneau a disparu : le morceau qui passe (et l'émission à l'antenne), puis les morceaux déjà
// diffusés, le plus récent en tête, chacun avec son heure, son artiste, son album et les logos des plateformes où Hopper
// le trouve (hopper.ts). L'historique vient de la station (HISTORY_URL), complété des morceaux vus passer sur cette page
// (history.ts). Ouverte, elle suit le direct (nowplaying.ts) et se relit toutes les 20 s. Échap, un clic ailleurs ou un
// changement de page la referment.
import type { Track } from "../lib/station/types";
import { dejaDiffuses } from "./history";
import { askHopper, fillLogos } from "./hopper";
import { STATION_TIMEZONE } from "./settings";
import { station } from "./state";
import { mettreALHeure } from "./teletexte";
import { escapeHtml } from "./util";

const page = document.getElementById("avantPage");
const morceaux = document.getElementById("avantMorceaux");
const touche = document.getElementById("avantTouche");
const ticker = document.getElementById("playerTicker");
const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: STATION_TIMEZONE, hour: "2-digit", minute: "2-digit" });

/** Le morceau à l'antenne, s'il y en a un (pas « en attente »). */
function enCours(): Track | null {
  const np = station.now;
  return np && np.title && !/en attente/i.test(np.title) ? np : null;
}

const heureDe = (t: Track) => (t.played_at && Number.isFinite(Date.parse(t.played_at)) ? heure.format(new Date(t.played_at)) : "");
/** L'artiste et l'album, sous le titre. */
const qui = (t: Track) => [t.artist, t.album].filter(Boolean).join(" · ");
const logos = `<span class="direct-plateformes hppr-logos" hidden></span>`;
const section = (texte: string) => `<p class="avant-section">${escapeHtml(texte)}</p>`;
const message = (texte: string) => `<p class="avant-message">${escapeHtml(texte)}</p>`;

/** En tête : ce qui passe, en grand ; sans morceau, l'émission à l'antenne, ou le nom de la radio. */
function maintenant(passe: Track | null) {
  const emission = station.now?.show || "";
  const titre = passe ? passe.title : emission || "Parabole Radio";
  const dessous = passe ? qui(passe) : emission ? "" : "Paris 18 · 24/7";
  return (
    `<div class="avant-morceau avant-maintenant"><p class="avant-quand"><span>${escapeHtml(passe && emission ? "En ce moment · " + emission : "En ce moment")}</span>` +
    `<span>${escapeHtml(passe ? heureDe(passe) : "")}</span></p>` +
    `<p class="avant-titre">${escapeHtml(titre)}</p>${dessous ? `<p class="avant-artiste">${escapeHtml(dessous)}</p>` : ""}${passe ? logos : ""}</div>`
  );
}
/** Un morceau déjà diffusé : son heure à gauche, puis le titre, l'artiste et l'album, et ses plateformes. */
const ligne = (t: Track, i: number) =>
  `<div class="avant-ligne${i === 0 ? " avant-dernier" : ""}"><time class="avant-heure">${escapeHtml(heureDe(t))}</time><div class="avant-quoi">` +
  `<p class="avant-titre">${escapeHtml(t.title)}</p>${qui(t) ? `<p class="avant-artiste">${escapeHtml(qui(t))}</p>` : ""}${logos}</div></div>`;

let lecture = 0; // la dernière lecture : une plus ancienne qui répond après elle ne l'écrase pas
export async function remplirJusteAvant() {
  if (!morceaux) return;
  const id = ++lecture;
  const passe = enCours();
  // d'abord ce qu'on sait déjà (la liste d'avant reste en place pendant qu'on la relit), puis l'historique
  if (!morceaux.innerHTML) morceaux.innerHTML = maintenant(passe) + section("Déjà diffusés") + message("Recherche des morceaux…");
  let liste: Track[] | null = null;
  try {
    liste = await dejaDiffuses(passe, 20);
  } catch (e) {
    /* historique injoignable : on le dit */
  }
  if (id !== lecture || page?.hidden) return;
  const defile = morceaux.scrollTop; // relue en place, la liste garde sa position
  morceaux.innerHTML =
    maintenant(passe) +
    section("Déjà diffusés") +
    (!liste ? message("Historique indisponible pour le moment.") : liste.length ? liste.map(ligne).join("") : message("Rien d'enregistré pour l'instant."));
  morceaux.scrollTop = defile;
  const pistes = [passe, ...(liste ?? [])].filter(Boolean) as Track[];
  morceaux.querySelectorAll<HTMLElement>(".hppr-logos").forEach((slot, i) => fillLogos(slot, pistes[i] ?? null));
  askHopper(pistes);
}

export const justeAvantOuvert = () => !!page && !page.hidden;

// la touche et le texte qui défile ouvrent la même page : les deux disent si elle est ouverte
const deplie = (oui: boolean) => [touche, ticker].forEach((el) => el?.setAttribute("aria-expanded", String(oui)));
function ouvrir() {
  if (!page || !morceaux) return;
  page.hidden = false;
  deplie(true);
  mettreALHeure();
  morceaux.innerHTML = "";
  morceaux.scrollTop = 0;
  remplirJusteAvant();
}
function fermer(rendreFocus?: HTMLElement | null) {
  if (!page || page.hidden) return;
  page.hidden = true;
  deplie(false);
  rendreFocus?.focus();
}
const basculer = () => (page?.hidden ? ouvrir() : fermer());

touche?.addEventListener("click", basculer);
ticker?.addEventListener("click", basculer);
setInterval(() => {
  if (justeAvantOuvert()) remplirJusteAvant();
}, 20000);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !page || page.hidden) return;
  const dedans = page.contains(document.activeElement) || document.activeElement === touche || document.activeElement === ticker;
  fermer(dedans ? (document.activeElement === ticker ? ticker : touche) : null);
});
document.addEventListener("pointerdown", (e) => {
  const cible = e.target as Node;
  if (page && !page.hidden && !page.contains(cible) && !touche?.contains(cible) && !ticker?.contains(cible)) fermer();
});
document.addEventListener("astro:before-preparation", () => fermer());
