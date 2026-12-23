// ---------- À PROPOS : LES SYNTHÉS QUI S'INCRUSTENT ----------
// Sur la page À propos (src/pages/a-propos.astro), les synthés de l'équipe s'incrustent quand ils arrivent à l'écran,
// comme un nom à l'antenne : ceux d'une même rangée l'un après l'autre (--rang, src/styles/a-propos.css). Sans script,
// ou avec « réduire les animations », ils sont là d'entrée. Branché sur astro:page-load : à chaque arrivée sur la page.

const calme = () => !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Celui qui regarde les synthés de la page ouverte ; il s'arrête quand on la quitte. */
let regard: IntersectionObserver | null = null;

document.addEventListener("astro:page-load", () => {
  regard?.disconnect();
  regard = null;
  const synthes = document.querySelector<HTMLElement>("[data-apropos] [data-synthes]");
  if (!synthes || calme() || !("IntersectionObserver" in window)) return;
  synthes.dataset.anime = "";
  const observateur = new IntersectionObserver(
    (vus) => {
      let rang = 0;
      for (const vu of vus) {
        if (!vu.isIntersecting) continue;
        const synthe = vu.target as HTMLElement;
        synthe.style.setProperty("--rang", String(rang++));
        synthe.classList.add("vu");
        observateur.unobserve(synthe);
      }
    },
    { root: document.getElementById("page"), threshold: 0.35 },
  );
  for (const synthe of synthes.querySelectorAll<HTMLElement>(".synthe")) observateur.observe(synthe);
  regard = observateur;
});
document.addEventListener("astro:before-swap", () => {
  regard?.disconnect();
  regard = null;
});
