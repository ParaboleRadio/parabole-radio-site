// ---------- LE DIRECT (ce qui passe, NOWPLAYING_URL dans settings.ts) ----------
// Lit {title, artist, album, show, source, elapsed, received_at, previous, next_autodj} toutes les 10 s, ou le reçoit en
// temps réel quand la station le pousse, pour la ligne ON AIR de l'en-tête (ce qui passe, qui défile : le titre,
// l'artiste et l'album, sur toutes les pages) et JUSTE AVANT, qui déplie l'historique.
import { subscribe } from "../lib/station";
import type { NowPlaying } from "../lib/station/types";
import { radioControl } from "./audio";
import { justeAvantOuvert, remplirJusteAvant } from "./juste-avant";
import { NOWPLAYING_URL } from "./settings";
import { station, type Play } from "./state";
import { escapeHtml, fetchJson } from "./util";

// ---------- LA LIGNE ON AIR : ce qui passe, qui défile en continu, comme le bandeau d'une chaîne d'info ----------
// Un passage du texte (les morceaux, chacun suivi d'un carré jaune) est répété autant qu'il faut pour couvrir la ligne :
// c'est une moitié de la piste ; la seconde moitié la recopie, et la piste glisse d'une moitié, en boucle, à 40 px par
// seconde. Seul le premier passage se lit (les copies sont cachées aux lecteurs d'écran). Avec « réduire les
// animations », un seul passage, immobile, coupé proprement. L'accueil fait comme les autres pages depuis les retours
// du 15 décembre : l'affichage de ce qui passe en grand, en bas à gauche, a disparu, la ligne le dit à sa place.
const VITESSE = 40; // px par seconde, celle de l'ancien bandeau
let direct = [`<span class="titre">Parabole Radio</span>`, "Paris 18"]; // les morceaux de la ligne, en HTML échappé
let affiche = "";
const calme = () => !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Remet la ligne ON AIR à jour (appelé aussi après chaque navigation). */
export function refreshTicker(force = false) {
  const ticker = document.getElementById("playerTicker");
  const piste = document.getElementById("playerTickerTrack");
  if (!ticker || !piste) return;
  const passage = direct.map((m) => `<span class="ecoute-morceau">${m}</span><i class="ecoute-carre" aria-hidden="true"></i>`).join("");
  const cle = passage + "|" + ticker.clientWidth + "|" + calme();
  if (!force && cle === affiche) return;
  affiche = cle;
  piste.innerHTML = `<span class="ecoute-moitie"><span class="ecoute-lu">${passage}</span></span>`;
  if (calme()) {
    ticker.classList.remove("defile");
    return;
  }
  // assez de passages pour couvrir la ligne, puis la même moitié une seconde fois : la boucle est sans couture (mesuré
  // en mode défilant, où rien ne coupe le passage)
  ticker.classList.add("defile");
  const largeur = piste.firstElementChild!.getBoundingClientRect().width || 1;
  const fois = Math.max(1, Math.ceil(ticker.clientWidth / largeur));
  const copies = passage.repeat(fois - 1);
  piste.innerHTML =
    `<span class="ecoute-moitie"><span class="ecoute-lu">${passage}</span>${copies ? `<span class="ecoute-copies" aria-hidden="true">${copies}</span>` : ""}</span>` +
    `<span class="ecoute-moitie" aria-hidden="true">${passage.repeat(fois)}</span>`;
  piste.style.setProperty("--duree", ((largeur * fois) / VITESSE).toFixed(1) + "s");
}
/**
 * Ce que dit le direct, en morceaux de la ligne : le titre, l'artiste et l'album (retours du 15 décembre), précédés de
 * l'émission s'il y en a une à l'antenne ; en attente d'un morceau, l'émission seule, ou le nom de la radio.
 */
function setTicker(d: NowPlaying | null, waiting: boolean) {
  const entre = (signe: string) => `<span class="entre"> ${signe} </span>`;
  const morceau =
    d && !waiting
      ? `<span class="titre">${escapeHtml(d.title)}</span>` +
        (d.artist ? entre("—") + escapeHtml(d.artist) : "") +
        (d.album ? entre("·") + `<span class="album">${escapeHtml(d.album)}</span>` : "")
      : "";
  if (d && d.show) direct = [`<span class="emission">${escapeHtml(d.show)}</span>${morceau ? entre("▸") + morceau : ""}`];
  else direct = morceau ? [morceau] : [`<span class="titre">Parabole Radio</span>`, "Paris 18"];
  refreshTicker();
}
if ("ResizeObserver" in window) {
  const ticker = document.getElementById("playerTicker");
  let largeur = -1;
  if (ticker)
    new ResizeObserver(() => {
      if (ticker.clientWidth === largeur) return;
      largeur = ticker.clientWidth;
      refreshTicker();
    }).observe(ticker);
}
window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => refreshTicker(true));

(function nowPlaying() {
  refreshTicker();
  // le morceau à l'antenne, et ce qui était à l'antenne au dernier coup d'œil (JUSTE AVANT)
  let current: Play | null = null,
    shownOnAir = "";
  if (!NOWPLAYING_URL) return;
  function apply(d: NowPlaying & { played_at?: string }) {
    station.now = d;
    const waiting = !d.title || /en attente/i.test(d.title);
    setTicker(d, waiting);
    const key = waiting ? null : (d.artist || "") + "|" + d.title;
    if (current && key && key !== current.key) station.played = [current, ...station.played].slice(0, 20); // JUSTE AVANT : le morceau qui vient de finir
    if (key && (!current || key !== current.key)) {
      // son heure de début : Radio Cult donne le début, Radiocompas l'avancement
      const start = Date.parse(d.received_at!) - (Number(d.elapsed) || 0) * 1000;
      current = {
        key,
        title: d.title,
        artist: d.artist,
        album: d.album,
        played_at: new Date(Number.isFinite(start) && start < Date.now() + 60000 ? start : Date.now()).toISOString(),
      };
    }
    if (key) d.played_at = current!.played_at;
    // JUSTE AVANT ouvert suit tout de suite quand le morceau ou l'émission change
    const onAir = (d.show || "") + "|" + (key || "");
    if (onAir !== shownOnAir) {
      shownOnAir = onAir;
      if (justeAvantOuvert()) remplirJusteAvant();
    }
    if (radioControl) {
      radioControl.setOnAir(d.source !== "off");
      radioControl.setMeta(waiting ? (d.show ? { title: d.show } : null) : d);
    }
  }
  let pushed = 0; // l'heure du dernier message du temps réel
  async function poll() {
    try {
      const d = await fetchJson<NowPlaying>(NOWPLAYING_URL, { cache: "no-store" });
      // notre API garde ce qui passe quelques secondes : juste après un message du temps réel, elle peut être en retard
      if (Date.now() - pushed > 15000) apply(d);
    } catch (e) {
      /* garder les dernières valeurs ; la prochaine lecture réessaie */
    }
  }
  // Quand la station pousse le direct en temps réel (subscribe, lib/station), chaque changement arrive tout de suite et
  // une lecture par minute suffit pour rattraper un message perdu ; sinon, ou quand le lien tombe, une toutes les 10 s.
  let live = false,
    since = 0;
  subscribe(
    (d) => {
      pushed = Date.now();
      apply(d);
    },
    (up) => (live = up),
  );
  poll();
  setInterval(() => {
    since += 10;
    if (live && since < 60) return;
    since = 0;
    poll();
  }, 10000);
})();
