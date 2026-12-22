// ---------- LE BANDEAU JAUNE DE LA LIGNE DU BAS (l'ancien bouton contributeurs) ----------
// Des phrases qui se relaient toutes les 1,5 s, sur un bandeau jaune qui ne se clique pas (retours du 15 décembre).
// Elles se tiennent dans l'admin (Vidéos de fond) et arrivent avec la liste des vidéos (/api/fond) : background.ts les
// passe à setPhrases. En attendant, ou si l'admin ne répond pas, celles de settings.ts. Une liste vide cache le bandeau.
//
// Depuis les retours du 23 décembre, des messages du chat passent entre elles, pris au hasard, sous la forme
// « pseudo : message » : un message toutes les deux phrases, qui reste le temps d'être lu. Le chat (antenne.ts) dit
// lesquels peuvent passer (setMessages) : ceux qui sont à l'antenne, que la régie n'a ni brouillés ni coupés. Ici, on
// ne garde que ceux qui tiennent en entier dans le bandeau, mesurés à sa largeur du moment (ordinateur ou téléphone) :
// jamais de coupure ni de points de suspension. Un message un peu long rétrécit (jusqu'à TAILLE_MIN) ; plus long, il
// ne passe pas, et reste à lire dans le chat. Sans message qui tienne, les phrases seules. Tout est écrit en texte :
// rien ne se clique.
import { phrases as PHRASES_DE_SECOURS } from "./settings";

/** Un message du chat tel que le bandeau le montre : « qui : texte ». */
export type Passage = { id: string; qui: string; texte: string };

/** Une phrase reste 1,5 s. */
const DUREE_PHRASE = 1500;
/** Un message reste le temps d'être lu : 2,5 s, plus 70 ms par caractère, 6,5 s au plus. */
const dureeDe = (m: Passage) => Math.min(6500, 2500 + 70 * (m.qui.length + m.texte.length));
/** Un message toutes les deux phrases (à chaque phrase, s'il n'y en a qu'une). */
const PHRASES_ENTRE_DEUX = 2;
/** Jusqu'où un texte trop large rétrécit pour tenir, par rapport à la taille du bandeau. */
const TAILLE_MIN = 0.8;
/** Le fondu entre deux textes. */
const FONDU = 150;

const bandeau = document.getElementById("rotatingText");
const texte = bandeau?.querySelector<HTMLElement>(".bandeau-texte") ?? null;
const mesure = bandeau?.querySelector<HTMLElement>(".bandeau-mesure") ?? null;

let phrases = PHRASES_DE_SECOURS.slice();
let rang = 0;
let messages: Passage[] = [];
/** Le message à l'écran, s'il y en a un. */
let montre: Passage | null = null;
/** Le dernier message passé : pas deux fois de suite, s'il y en a d'autres. */
let dernier = "";
/** Les phrases passées depuis le dernier message (celle du départ compte). */
let depuis = 1;
/** Les messages déjà tirés dans ce tour : chacun passe une fois avant qu'un autre revienne. */
const tires = new Set<string>();
/** La largeur de chaque texte à la taille du bandeau, mesurée une fois (la police chargée). */
const largeurs = new Map<string, number>();
let policePrete = false;
let suite: ReturnType<typeof setTimeout> | undefined;

/** Écrit une phrase, ou un message (« pseudo : message »), en texte seulement. */
function ecrire(dans: HTMLElement, quoi: string | Passage) {
  if (typeof quoi === "string") return void dans.replaceChildren(quoi);
  const qui = document.createElement("b");
  qui.textContent = quoi.qui;
  dans.replaceChildren(qui, "\u00a0: " + quoi.texte);
}

/** La place du texte dans le bandeau, entre ses marges, en pixels ; 0 s'il n'est pas à l'écran (hors de l'accueil). */
function placeLibre(): number {
  if (!bandeau?.clientWidth) return 0;
  const style = getComputedStyle(bandeau);
  return Math.max(0, bandeau.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 1); // 1 px : les arrondis
}

/**
 * La taille à laquelle un texte tient en entier dans le bandeau : 1 (celle du bandeau), moins s'il faut le rétrécir,
 * 0 s'il n'y tient pas même à TAILLE_MIN ; null si le bandeau n'est pas à l'écran. Mesuré pour de bon : le texte est
 * écrit, invisible, avec la police, la graisse, les capitales et l'espacement du bandeau, et sa largeur comparée à la
 * place entre les marges du bandeau ; rétréci, il est mesuré de nouveau à sa taille.
 */
function tailleDe(cle: string, quoi: string | Passage): number | null {
  const libre = placeLibre();
  if (!mesure || !libre) return null;
  let largeur = largeurs.get(cle);
  if (largeur !== undefined && largeur <= libre) return 1;
  if (largeur !== undefined && largeur * TAILLE_MIN > libre + 8) return 0; // bien trop large : inutile de le remesurer
  ecrire(mesure, quoi);
  mesure.style.fontSize = "";
  largeur = mesure.getBoundingClientRect().width;
  if (policePrete) largeurs.set(cle, largeur);
  let taille = 1;
  if (largeur > libre) {
    // l'espacement des lettres est en em (ligne-du-bas.css) : la largeur suit la taille, à un pixel près
    taille = Math.floor((libre / largeur) * 100) / 100;
    for (; taille >= TAILLE_MIN; taille = Math.round((taille - 0.01) * 100) / 100) {
      mesure.style.fontSize = `${taille}em`;
      if (mesure.getBoundingClientRect().width <= libre) break;
    }
  }
  mesure.replaceChildren();
  return taille >= TAILLE_MIN ? taille : 0;
}

type Tirage = { message: Passage; taille: number };
/**
 * Un message au hasard parmi ceux qui tiennent en entier, pas encore passés dans ce tour ; quand tous sont passés, un
 * nouveau tour commence, sans redonner tout de suite celui qu'on vient de voir. null si aucun ne peut passer.
 */
function tirer(): Tirage | null {
  if (!messages.length || !placeLibre()) return null;
  for (const nouveauTour of [false, true]) {
    if (nouveauTour) tires.clear();
    const candidats = messages.filter((m) => !tires.has(m.id) && !(nouveauTour && messages.length > 1 && m.id === dernier));
    while (candidats.length) {
      const [message] = candidats.splice(Math.floor(Math.random() * candidats.length), 1);
      tires.add(message.id); // trop long : écarté pour ce tour aussi
      const taille = tailleDe(message.id, message);
      if (taille) return { message, taille };
    }
  }
  return null;
}

/** Met un texte dans le bandeau, à la taille où il tient. */
function poser(quoi: string | Passage, taille: number) {
  if (!texte) return;
  ecrire(texte, quoi);
  texte.style.fontSize = taille < 1 ? `${taille}em` : "";
}
/** La phrase du rang courant ; trop large, elle rétrécit pour tenir, jusqu'à TAILLE_MIN au plus (elle passe toujours). */
function poserPhrase() {
  if (!bandeau) return;
  montre = null;
  bandeau.hidden = !phrases.length;
  if (!phrases.length) return;
  const phrase = phrases[rang % phrases.length];
  // 0 : trop large même rétrécie, elle passe quand même, au plus petit ; null : bandeau hors de l'écran, sa taille
  poser(phrase, (tailleDe("phrase:" + phrase, phrase) ?? 1) || TAILLE_MIN);
}
/** Le message tiré, s'il peut toujours passer (la régie a pu le retirer pendant le fondu) et tient bien une fois posé. */
function poserMessage({ message, taille }: Tirage): boolean {
  if (!texte || !messages.some((m) => m.id === message.id)) return false;
  poser(message, taille);
  // vérifié une fois posé : un texte qui déborderait malgré la mesure (une police arrivée entre-temps) ne passe pas
  if (texte.getBoundingClientRect().width > placeLibre() + 1) {
    largeurs.delete(message.id);
    return false;
  }
  montre = message;
  dernier = message.id;
  depuis = 0;
  return true;
}

/**
 * Fait tourner le bandeau : un fondu, le texte suivant (un message du chat toutes les deux phrases, s'il y en a un qui
 * tienne ; sinon la phrase suivante), puis le suivant quand celui-ci a fait son temps.
 */
function tourner() {
  clearTimeout(suite);
  if (!bandeau) return;
  const tirage = phrases.length && depuis >= Math.min(PHRASES_ENTRE_DEUX, phrases.length) ? tirer() : null;
  if (!tirage && !montre && phrases.length < 2) {
    // une seule phrase (ou aucune) et pas de message à passer : rien à relayer
    depuis++;
    return void (suite = setTimeout(tourner, DUREE_PHRASE));
  }
  bandeau.style.opacity = "0";
  suite = setTimeout(() => {
    let duree = DUREE_PHRASE;
    if (tirage && poserMessage(tirage)) duree = dureeDe(tirage.message);
    else {
      rang = (rang + 1) % Math.max(phrases.length, 1);
      depuis++;
      poserPhrase();
    }
    bandeau.style.opacity = "1";
    suite = setTimeout(tourner, duree);
  }, FONDU);
}

/** Les phrases de l'admin, dans leur ordre : elles remplacent celles de secours dès leur arrivée. */
export function setPhrases(liste: string[]) {
  const propres = liste.map((phrase) => String(phrase).trim()).filter(Boolean);
  if (propres.join("\n") === phrases.join("\n")) return;
  phrases = propres;
  rang = 0;
  depuis = 1;
  if (!bandeau) return;
  clearTimeout(suite);
  poserPhrase();
  bandeau.style.opacity = "1";
  suite = setTimeout(tourner, DUREE_PHRASE);
}

/**
 * Les messages du chat qui peuvent passer (antenne.ts les tient à jour) ; aucun : les phrases seules. Celui qui est à
 * l'écran et n'y figure plus (brouillé par la régie, antenne vidée ou fermée, pseudo masqué) cède tout de suite sa
 * place à une phrase.
 */
export function setMessages(liste: Passage[]) {
  messages = liste;
  const presents = new Set(liste.map((m) => m.id));
  for (const id of tires) if (!presents.has(id)) tires.delete(id);
  for (const id of largeurs.keys()) if (!id.startsWith("phrase:") && !presents.has(id)) largeurs.delete(id);
  if (!montre || presents.has(montre.id)) return;
  depuis = 0; // une phrase, pas un autre message
  tourner();
}

if (bandeau && texte && mesure) {
  bandeau.style.transition = `opacity ${FONDU}ms`;
  poserPhrase();
  suite = setTimeout(tourner, DUREE_PHRASE);
  // les largeurs mesurées avant l'arrivée de la police ne valent rien : on ne les garde qu'après
  const pret = () => {
    policePrete = true;
    largeurs.clear();
  };
  if (document.fonts?.ready) document.fonts.ready.then(pret);
  else pret();
  // la largeur du bandeau change avec la fenêtre : la phrase à l'écran reprend sa taille ; un message qui ne tient
  // plus cède sa place
  window.addEventListener("resize", () => {
    if (!montre) return poserPhrase();
    const taille = tailleDe(montre.id, montre);
    if (taille) return poser(montre, taille);
    depuis = 0;
    tourner();
  });
}
