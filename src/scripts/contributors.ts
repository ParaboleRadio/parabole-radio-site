// ---------- LE BANDEAU JAUNE DE LA LIGNE DU BAS (l'ancien bouton contributeurs) ----------
// Des phrases qui se relaient toutes les 1,5 s, sur un bandeau jaune qui ne se clique pas (retours du 15 décembre).
// Elles se tiennent dans l'admin (Vidéos de fond) et arrivent avec la liste des vidéos (/api/fond) : background.ts les
// passe à setPhrases. En attendant, ou si l'admin ne répond pas, celles de settings.ts. Une liste vide cache le bandeau.
import { phrases as PHRASES_DE_SECOURS } from "./settings";

const bandeau = document.getElementById("rotatingText");
let phrases = PHRASES_DE_SECOURS.slice();
let rang = 0;

function montrer() {
  if (!bandeau) return;
  bandeau.hidden = !phrases.length;
  if (phrases.length) bandeau.textContent = phrases[rang % phrases.length];
}

/** Les phrases de l'admin, dans leur ordre : elles remplacent celles de secours dès leur arrivée. */
export function setPhrases(liste: string[]) {
  const propres = liste.map((phrase) => String(phrase).trim()).filter(Boolean);
  if (propres.join("\n") === phrases.join("\n")) return;
  phrases = propres;
  rang = 0;
  montrer();
}

if (bandeau) {
  montrer();
  bandeau.style.transition = "opacity 0.15s";
  setInterval(() => {
    if (phrases.length < 2) return;
    rang = (rang + 1) % phrases.length;
    bandeau.style.opacity = "0";
    setTimeout(() => {
      montrer();
      bandeau.style.opacity = "1";
    }, 150);
  }, 1500);
}
