// ---------- L'ACCUEIL RÉSERVÉ : les vidéos qu'on zappe, et le logo de la chaîne qui bat avec la radio ----------
// La page à part de src/layouts/Arrivee.astro, sans la coque des autres rubriques : elle ne charge que le son (audio.ts),
// le fond et son zapping (background.ts), le pouls de la musique (beat.ts) et le globe (globe.ts, qui règle déjà sa
// vitesse sur les basses et pulse à chaque beat). Ici, en plus :
// - le globe entier gonfle avec la musique : un peu avec le niveau des basses, d'un coup à chaque beat, et sa lueur
//   bleue s'allume avec lui. Sans analyse du son (téléphone, Safari, Firefox : voir audio.ts), il respire doucement
//   tant que la radio joue. Radio arrêtée, ou avec « réduire les animations », il reste à sa taille ;
// - les flèches du clavier (et Page précédente / suivante) zappent, comme un clic sur l'image ;
// - la touche posée sur le globe dit ce qu'elle fait : écouter, ou arrêter la radio.
import "./audio";
import "./background";
import "./beat";
import "./globe";
import { station } from "./state";

(function arrivee() {
  const player = document.getElementById("player");
  const fond = document.getElementById("fond");
  const ecouter = document.getElementById("ecouterGlobe");
  const halo = document.querySelector<HTMLElement>(".arrivee-halo");
  // seulement sur la page d'arrivée : les flèches ne zappent pas sur l'accueil complet
  if (document.documentElement.dataset.page !== "arrivee" || !player || !fond) return;
  const calme = !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const joue = () => player.dataset.state === "playing";

  /** La touche du globe : écouter, ou arrêter la radio qui joue (ou se connecte). */
  function dire() {
    const allumee = player!.dataset.state === "playing" || player!.dataset.state === "loading";
    const geste = allumee ? "Arrêter la radio" : "Écouter Parabole Radio en direct";
    ecouter?.setAttribute("aria-pressed", String(allumee));
    ecouter?.setAttribute("aria-label", geste);
    ecouter?.setAttribute("title", geste); // dans son coin, le logo ne dit pas qu'il se clique : le survol le dit
  }

  // Les flèches zappent ; une touche avec Ctrl, Alt ou Cmd reste au navigateur.
  const ZAP = new Set(["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "PageUp", "PageDown"]);
  document.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !ZAP.has(e.key)) return;
    e.preventDefault();
    document.dispatchEvent(new Event("parabole:zapper"));
  });

  // Le globe et sa lueur, à chaque image tant que la radio joue.
  let pouls = 0, // l'élan d'un beat, qui retombe en un quart de seconde environ
    niveau = 0, // le niveau des basses, lissé
    avant = 0,
    tourne = false;
  function poser(echelle: number, eclat: number) {
    fond!.style.setProperty("--globe-echelle", echelle.toFixed(3));
    if (halo) halo.style.opacity = eclat.toFixed(3);
  }
  function image(now: number) {
    if (!joue()) {
      tourne = false;
      pouls = niveau = 0;
      poser(1, 0.15);
      return;
    }
    const dt = Math.min(0.1, (now - (avant || now)) / 1000);
    avant = now;
    pouls *= Math.pow(0.0005, dt);
    // avec l'analyse, le niveau des basses (beat.ts) ; sans elle, une respiration lente
    const cible = station.level ?? 0.3 + 0.2 * Math.sin((now / 1000) * Math.PI * 2 * 0.45);
    niveau += (cible - niveau) * (1 - Math.pow(0.002, dt));
    poser(1 + 0.1 * niveau + 0.12 * pouls, Math.min(1, 0.2 + 0.5 * niveau + 0.45 * pouls));
    requestAnimationFrame(image);
  }
  function lancer() {
    if (calme || tourne || !joue()) return;
    tourne = true;
    avant = 0;
    requestAnimationFrame(image);
  }
  player.addEventListener("beat", () => {
    pouls = 1;
  });
  new MutationObserver(() => {
    dire();
    lancer();
  }).observe(player, { attributes: true, attributeFilter: ["data-state"] });
  dire();
})();
