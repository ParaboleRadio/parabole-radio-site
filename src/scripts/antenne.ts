// ---------- L'ANTENNE LIBRE : le chat du site (CHAT_EN_DIRECT.md) ----------
// Depuis les retours du 15 décembre, elle vit sur l'accueil, dans un panneau à droite, au-dessus de la ligne du bas, à
// la place de l'ancien HISTORIQUE (Panels.astro) : la page 888, une page de télétexte où la conversation se lit, la plus
// récente en haut, et où l'on écrit, en bas, son pseudo puis son message. Le bandeau du haut, où ses messages
// défilaient, a disparu avec la navbar de la maquette : les messages ne passent plus que sur cette page. Ce module ne
// fait que l'antenne à l'écran : les messages viennent de sa source (antenne-source.ts), le canal temps réel de Supabase
// et notre API (antenne-supabase.ts). Hors de l'accueil, ni panneau ni connexion (la source se met en veille).
import { cle, COULEURS, lienPermis, type Couleur, type Ecoute, type Etat, type Message, type Source } from "./antenne-source";
import { creerSource } from "./antenne-supabase";
import { popups, togglePopup } from "./panels";
import { CHAT, STATION_TIMEZONE } from "./settings";

/** Ce que ce navigateur retient : le pseudo et sa couleur, les pseudos masqués, les règles acceptées. */
type Preferences = { pseudo: string; couleur: Couleur; masques: string[]; regles: boolean };
const RANGEMENT = "parabole_antenne";

function lirePreferences(): Preferences {
  const couleurs = Object.keys(COULEURS) as Couleur[];
  const defaut: Preferences = { pseudo: "", couleur: couleurs[Math.floor(Math.random() * couleurs.length)], masques: [], regles: false };
  try {
    const lu = JSON.parse(localStorage.getItem(RANGEMENT) || "{}") || {};
    return {
      ...defaut,
      pseudo: typeof lu.pseudo === "string" ? lu.pseudo : "",
      regles: lu.regles === true,
      couleur: lu.couleur in COULEURS ? lu.couleur : defaut.couleur,
      masques: Array.isArray(lu.masques) ? lu.masques : [],
    };
  } catch (e) {
    return defaut;
  }
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const surAccueil = () => document.documentElement.dataset.page === "accueil";
/** Un élément et son texte, sans jamais passer par du HTML. */
function bout<K extends keyof HTMLElementTagNameMap>(balise: K, classe = "", texte = "") {
  const el = document.createElement(balise);
  if (classe) el.className = classe;
  if (texte) el.textContent = texte;
  return el;
}

const REGLES = [
  "Ici on parle musique et on se respecte. Pas d'insultes envers les gens ; rien de raciste, sexiste, homophobe, transphobe ou validiste, rien sur la religion ou l'apparence de quelqu'un.",
  "Pas de harcèlement ni de menaces, envers personne : auditeur·ices, résident·es, invité·es, équipe.",
  "Pas de coordonnées : ni les tiennes ni celles des autres (téléphone, adresse, e-mail, comptes privés).",
  "Pas de pub ni de spam. Les liens se limitent aux plateformes de musique.",
  "Ce que tu envoies passe à l'antenne : ton pseudo et ton message s'affichent sur l'accueil, pour tous les visiteurs.",
  "Une modération automatique filtre les messages ; la régie peut brouiller un message, couper ton antenne ou te bannir, sans préavis.",
  "Un message te gêne ? « Signaler ».",
];
const NOMS_COULEURS: Record<Couleur, string> = { red: "Rouge", green: "Vert", yellow: "Jaune", blue: "Bleu", magenta: "Magenta", cyan: "Cyan", white: "Blanc" };

function brancher(source: Source) {
  const trouves = {
    form: element<HTMLFormElement>("antenneEcriture"),
    champPseudo: element<HTMLInputElement>("antennePseudo"),
    champMessage: element<HTMLInputElement>("antenneMessage"),
    ok: element<HTMLButtonElement>("antenneOk"),
    etiquette: element<HTMLButtonElement>("antenneEtiquette"),
    envoi: element<HTMLButtonElement>("antenneEnvoi"),
    compteur: element("antenneCompteur"),
    flash: element("antenneFlash"),
    page: element("antennePage"),
    fil: element<HTMLOListElement>("antenneFil"),
    avisZone: element("antenneAvis"),
    vue: element("antenneVue"),
    etatTexte: element("antenneEtat"),
    horloge: element("antenneHorloge"),
  };
  if (Object.values(trouves).some((el) => !el)) return; // l'antenne n'est pas dans cette page
  const { form, champPseudo, champMessage, ok, etiquette, envoi, compteur, flash, page, fil, avisZone, vue, etatTexte, horloge } = trouves as {
    [K in keyof typeof trouves]: NonNullable<(typeof trouves)[K]>;
  };
  const touches = [...page.querySelectorAll<HTMLButtonElement>(".antenne-touche")];

  const prefs = lirePreferences();
  const garder = () => {
    try {
      localStorage.setItem(RANGEMENT, JSON.stringify(prefs));
    } catch (e) {}
  };
  const calme = !!window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const heureCourte = new Intl.DateTimeFormat("fr-FR", { timeZone: STATION_TIMEZONE, hour: "2-digit", minute: "2-digit" });
  const heureLongue = new Intl.DateTimeFormat("fr-FR", { timeZone: STATION_TIMEZONE, hour: "2-digit", minute: "2-digit", second: "2-digit" });

  let etat: Etat = { ouvert: true, differe: 0, lent: 0, bandeau: true, signal: true };
  let pseudoConfirme = !!prefs.pseudo; // le pseudo est passé : on écrit le message (en deux temps, antenne.css)
  let dernierEnvoi = 0;
  const messages = new Map<string, Message>(); // ce qui est passé, ou passera, dans l'ordre d'arrivée
  const brouilles = new Set<string>();
  const miens = new Set<string>();
  const minuteries = new Map<string, ReturnType<typeof setTimeout>>(); // le différé : ce qui n'est pas encore passé

  const masque = (m: Message) => !m.regie && prefs.masques.includes(cle(m.pseudo));
  const moiCite = (texte: string) =>
    !!prefs.pseudo && texte.split(/(@[\p{L}\p{N}_.-]+)/u).some((morceau) => morceau.startsWith("@") && cle(morceau.slice(1)) === cle(prefs.pseudo));

  // ---------- LES MORCEAUX D'UN MESSAGE ----------
  function quiParle(m: Message) {
    if (m.regie) return bout("b", "antenne-regie", "Parabole");
    const b = bout("b", "antenne-pseudo", m.pseudo);
    b.style.setProperty("--c", COULEURS[m.couleur]);
    return b;
  }
  /** Le texte : les mentions ressortent (la sienne en jaune) ; dans le fil, un lien permis devient cliquable. */
  function texteDe(texte: string, liens: boolean) {
    const span = bout("span", "antenne-texte");
    for (const morceau of texte.split(/(https?:\/\/\S+|@[\p{L}\p{N}_.-]+)/u)) {
      if (!morceau) continue;
      if (morceau.startsWith("@")) {
        span.append(bout(prefs.pseudo && cle(morceau.slice(1)) === cle(prefs.pseudo) ? "mark" : "span", "antenne-mention", morceau));
      } else if (liens && /^https?:\/\//.test(morceau) && lienPermis(morceau)) {
        const a = bout("a", "", morceau);
        a.href = morceau;
        a.target = "_blank";
        a.rel = "nofollow ugc noopener noreferrer";
        span.append(a);
      } else span.append(morceau);
    }
    return span;
  }

  // ---------- LA PAGE 888 : toute la conversation, la plus récente en haut ----------
  function statut(li: Element, texte: string) {
    const s = li.querySelector(".fil-statut");
    if (s) s.textContent = texte;
  }
  function ligne(m: Message) {
    const li = bout("li", "fil-msg");
    li.dataset.id = m.id;
    const quand = bout("time", "", heureCourte.format(m.heure));
    quand.dateTime = new Date(m.heure).toISOString();
    const corps = bout("div", "fil-corps");
    corps.append(quiParle(m), texteDe(m.texte, true), bout("span", "fil-statut"));
    li.append(quand, corps);
    if (!m.regie && !miens.has(m.id)) li.append(actions(m));
    if (moiCite(m.texte) && !miens.has(m.id)) li.classList.add("mention");
    if (masque(m)) li.hidden = true;
    // sur téléphone, un appui montre les actions
    li.addEventListener("click", (e) => {
      if (!(e.target as Element).closest("a, button")) li.classList.toggle("actions");
    });
    return li;
  }
  function actions(m: Message) {
    const boite = bout("div", "fil-actions");
    const touche = (texte: string, faire: (b: HTMLButtonElement) => void) => {
      const b = bout("button", "", texte);
      b.type = "button";
      b.addEventListener("click", () => faire(b));
      boite.append(b);
    };
    touche("Signaler", async (b) => {
      b.disabled = true;
      const refus = await source.signaler(m.id);
      if (refus) {
        b.disabled = false;
        return avis(`Signalement : ${refus}`);
      }
      b.textContent = "Signalé";
      avis("Signalé : la régie va regarder.");
    });
    touche("Répondre", () => repondre(m));
    touche("Masquer", () => masquer(m.pseudo));
    return boite;
  }
  function afficher(li: HTMLElement) {
    fil.prepend(li);
    while (fil.children.length > 50) fil.lastElementChild?.remove();
  }
  const ligneDe = (id: string) => fil.querySelector<HTMLElement>(`.fil-msg[data-id="${CSS.escape(id)}"]`);

  /** Un avis de la régie, en haut de la page, quelques secondes. */
  function avis(texte: string, duree = 7000, action?: { libelle: string; faire: () => void }) {
    const p = bout("p", "", texte);
    if (action) {
      const b = bout("button", "", action.libelle);
      b.type = "button";
      b.addEventListener("click", () => {
        action.faire();
        p.remove();
      });
      p.append(b);
    }
    avisZone.prepend(p);
    while (avisZone.children.length > 2) avisZone.lastElementChild?.remove();
    setTimeout(() => p.remove(), duree);
  }

  // ---------- CE QUE LA SOURCE ANNONCE ----------
  /** Un message passe à l'antenne : la page 888 l'affiche (ou met à jour celui qu'on avait envoyé). */
  function passer(m: Message) {
    const deja = ligneDe(m.id);
    if (deja) {
      deja.classList.remove("envoi", "attente", "differe");
      statut(deja, "");
    } else afficher(ligne(m));
  }
  function recevoir(m: Message) {
    if (brouilles.has(m.id)) return;
    messages.set(m.id, m);
    const reste = m.antenne - Date.now();
    if (reste <= 0) return passer(m);
    // en différé : personne ne le voit avant son heure, sauf son auteur
    clearTimeout(minuteries.get(m.id));
    minuteries.set(
      m.id,
      setTimeout(() => {
        minuteries.delete(m.id);
        passer(m);
      }, reste),
    );
  }
  function retirer(id: string) {
    brouilles.add(id);
    clearTimeout(minuteries.get(id));
    minuteries.delete(id);
    const li = ligneDe(id);
    if (!li) return; // en différé chez les autres : il ne passera jamais
    li.classList.remove("envoi", "attente", "differe", "actions", "mention");
    li.classList.add("brouille");
    li.querySelector(".fil-actions")?.remove();
    const texte = li.querySelector(".antenne-texte");
    if (texte) texte.textContent = "▒▒▒ Brouillé par la régie ▒▒▒";
    statut(li, "");
  }
  function vider() {
    for (const t of minuteries.values()) clearTimeout(t);
    minuteries.clear();
    for (const id of messages.keys()) brouilles.add(id);
    messages.clear();
    neigeSur(page, 900);
    setTimeout(() => {
      fil.replaceChildren();
      avis("La régie a remis l'antenne à zéro.");
    }, 650);
  }
  function changerEtat(nouvel: Etat) {
    etat = nouvel;
    majEtat();
  }

  // ---------- L'ÉTAT, LES VUES DE LA PAGE ----------
  let vueChoisie: "regles" | "pseudo" | null = null;
  let arreterNeige: (() => void) | null = null;
  function majEtat() {
    etatTexte.textContent = !etat.signal
      ? "Pas de signal"
      : !etat.ouvert
        ? "Fermée"
        : (etat.differe ? "En différé" : "En direct") + (etat.lent ? ` · lent ${etat.lent} s` : "");
    page.dataset.etat = !etat.signal ? "signal" : !etat.ouvert ? "ferme" : etat.differe ? "differe" : "direct";
    majVue();
    majEnvoi();
  }
  function majVue(refaire = false) {
    const quoi = !etat.signal ? "signal" : !etat.ouvert ? "carton" : (vueChoisie ?? "");
    for (const b of touches) if (b.dataset.touche === "regles" || b.dataset.touche === "pseudo") b.setAttribute("aria-pressed", String(b.dataset.touche === vueChoisie));
    if (!refaire && vue.dataset.quoi === quoi) return;
    arreterNeige?.();
    arreterNeige = null;
    vue.dataset.quoi = quoi;
    vue.replaceChildren();
    vue.hidden = !quoi;
    page.classList.toggle("vue-ouverte", !!quoi);
    if (quoi === "signal") {
      vue.append(bout("p", "antenne-signal", "Recherche du signal…"));
      arreterNeige = neigeSur(vue);
    } else if (quoi === "carton") {
      const carton = bout("div", "antenne-carton");
      carton.append(bout("strong", "", "Interruption momentanée"), bout("span", "", "de l'antenne libre"), bout("small", "", "La régie revient vite. Le son, lui, continue."));
      vue.append(carton);
    } else if (quoi === "regles") {
      const liste = bout("ol", "antenne-regles");
      for (const regle of REGLES) liste.append(bout("li", "", regle));
      vue.append(bout("h3", "", "Les règles de l'antenne"), liste, retour());
    } else if (quoi === "pseudo") vue.append(...vuePseudo());
  }
  function retour() {
    const b = bout("button", "vue-touche", "Retour aux messages");
    b.type = "button";
    b.addEventListener("click", () => {
      vueChoisie = null;
      majVue();
    });
    return b;
  }
  function vuePseudo() {
    const moi = bout("p", "antenne-moi", prefs.pseudo || "Pas encore de pseudo");
    moi.style.setProperty("--c", COULEURS[prefs.couleur]);
    const nuancier = bout("div", "antenne-nuancier");
    for (const couleur of Object.keys(COULEURS) as Couleur[]) {
      const b = bout("button");
      b.type = "button";
      b.style.setProperty("--c", COULEURS[couleur]);
      b.setAttribute("aria-label", NOMS_COULEURS[couleur]);
      b.setAttribute("aria-pressed", String(couleur === prefs.couleur));
      b.addEventListener("click", () => {
        prefs.couleur = couleur;
        garder();
        majPseudo();
        majVue(true);
      });
      nuancier.append(b);
    }
    const changer = bout("button", "vue-touche", "Changer de pseudo");
    changer.type = "button";
    changer.addEventListener("click", () => {
      vueChoisie = null;
      majVue();
      pseudoConfirme = false;
      ouvrir();
      champPseudo.select();
    });
    return [bout("h3", "", "Ton pseudo"), moi, bout("p", "antenne-aide", "Sa couleur :"), nuancier, changer, retour()];
  }
  for (const b of touches)
    b.addEventListener("click", () => {
      const touche = b.dataset.touche as "regles" | "pseudo";
      vueChoisie = vueChoisie === touche ? null : touche;
      majVue();
    });

  /** La neige d'un téléviseur, sur une partie de la page, le temps d'une coupure. */
  function neigeSur(sur: HTMLElement, duree?: number) {
    const canevas = bout("canvas", "antenne-neige");
    canevas.width = 120;
    canevas.height = 90;
    const ctx = canevas.getContext("2d");
    const image = ctx?.createImageData(canevas.width, canevas.height);
    const points = image && new Uint32Array(image.data.buffer);
    let raf = 0,
      dernier = 0;
    const dessiner = (t: number) => {
      if (!calme) raf = requestAnimationFrame(dessiner);
      if (!ctx || !image || !points || t - dernier < 40) return;
      dernier = t;
      for (let i = 0; i < points.length; i++) {
        const v = (Math.random() * 210) | 0;
        points[i] = 0xff000000 | (v << 16) | (v << 8) | v;
      }
      ctx.putImageData(image, 0, 0);
    };
    sur.append(canevas);
    raf = requestAnimationFrame(dessiner);
    const arreter = () => {
      cancelAnimationFrame(raf);
      canevas.remove();
    };
    if (duree) setTimeout(arreter, duree);
    return arreter;
  }

  // ---------- ÉCRIRE : le pseudo, puis le message, en bas de la page ----------
  const visible = () => page.getClientRects().length > 0;
  /** Amène à l'écriture : la page ouverte (sur téléphone, elle s'ouvre par sa touche ; sur ordinateur, dépliée), le bon champ prêt. */
  function ouvrir() {
    if (!visible()) togglePopup("antenne");
    if (page.classList.contains("replie")) page.querySelector<HTMLElement>("[data-replier]")?.click();
    if (!prefs.regles) avis("En passant à l'antenne, tu acceptes les règles (touche rouge).", 9000);
    majPseudo();
    majEtat();
    tic();
    (form.dataset.etape === "pseudo" || !champPseudo.value ? champPseudo : champMessage).focus();
  }
  // l'horloge à la seconde, le mode lent et le différé, tant que la page se voit
  setInterval(() => {
    if (visible() && !document.hidden) tic();
  }, 1000);

  function majPseudo() {
    form.dataset.etape = pseudoConfirme ? "message" : "pseudo";
    champPseudo.style.setProperty("--c", COULEURS[prefs.couleur]);
    etiquette.textContent = prefs.pseudo || champPseudo.value || "Pseudo";
    etiquette.style.setProperty("--c", COULEURS[prefs.couleur]);
  }
  function majCompteur() {
    const n = [...champMessage.value].length;
    compteur.textContent = n >= 140 ? String(160 - n) : "";
  }
  function majEnvoi() {
    const reste = Math.ceil((dernierEnvoi + etat.lent * 1000 - Date.now()) / 1000);
    const coupe = !etat.ouvert || !etat.signal;
    envoi.disabled = coupe || reste > 0 || !champPseudo.value.trim() || !champMessage.value.trim();
    envoi.textContent = reste > 0 && !coupe ? `${reste} s` : "Envoi";
    champMessage.placeholder = !etat.signal ? "recherche du signal…" : !etat.ouvert ? "l'antenne est fermée" : "ton message à l'antenne";
    ok.disabled = !champPseudo.value.trim();
  }
  /** Chaque seconde, la page visible : l'horloge, le mode lent, le compte à rebours du différé. */
  function tic() {
    horloge.textContent = heureLongue.format(Date.now());
    for (const li of fil.querySelectorAll<HTMLElement>(".fil-msg.differe"))
      statut(li, `en différé · ${Math.max(0, Math.ceil((Number(li.dataset.antenne) - Date.now()) / 1000))} s`);
    majEnvoi();
  }

  /** Le pseudo d'abord : vérifié tout de suite, puis gardé dans ce navigateur. */
  function validerPseudo() {
    const pseudo = champPseudo.value.trim();
    const refus = pseudo ? source.verifierPseudo(pseudo) : "choisis d'abord un pseudo.";
    if (refus) {
      avis(`Pseudo : ${refus}`);
      pseudoConfirme = false;
      majPseudo();
      champPseudo.focus();
      return false;
    }
    pseudoConfirme = true;
    if (pseudo !== prefs.pseudo) {
      prefs.pseudo = pseudo;
      garder();
    }
    majPseudo();
    return true;
  }
  champPseudo.addEventListener("input", majEnvoi);
  champPseudo.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (validerPseudo()) champMessage.focus();
  });
  ok.addEventListener("click", () => {
    if (validerPseudo()) champMessage.focus();
  });
  etiquette.addEventListener("click", () => {
    pseudoConfirme = false;
    majPseudo();
    champPseudo.focus();
    champPseudo.select();
  });
  champMessage.addEventListener("input", () => {
    majCompteur();
    majEnvoi();
  });

  /** Après l'envoi, deux secondes : le message passe à l'antenne, sur la ligne d'écriture même. Le champ, dessous, garde la main. */
  let flashId: ReturnType<typeof setTimeout> | undefined;
  function flasher(m: Message, quoi: string) {
    flash.replaceChildren(bout("span", "flash-quoi", quoi), quiParle(m), bout("span", "antenne-fleche", "▸"), texteDe(m.texte, false));
    form.classList.add("flash");
    clearTimeout(flashId);
    flashId = setTimeout(() => form.classList.remove("flash"), 2400);
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const texte = champMessage.value.trim();
    if (!texte || envoi.disabled || !validerPseudo()) return;
    const brouillon = ligne({ id: "envoi-" + Date.now(), pseudo: prefs.pseudo, couleur: prefs.couleur, texte, heure: Date.now(), antenne: Date.now() });
    brouillon.classList.add("envoi");
    brouillon.querySelector(".fil-actions")?.remove();
    statut(brouillon, "envoi…");
    afficher(brouillon);
    champMessage.value = "";
    majCompteur();
    envoi.disabled = true;
    const reponse = await source.envoyer({ pseudo: prefs.pseudo, couleur: prefs.couleur, texte });
    brouillon.remove();
    if (reponse.issue === "refuse") {
      champMessage.value = texte;
      majCompteur();
      majEnvoi();
      if (reponse.code === "pseudo") {
        // le pseudo ne passe pas : on le corrige, le message attend dans son champ
        avis(`Pseudo : ${reponse.raison}`, 9000);
        pseudoConfirme = false;
        majPseudo();
        champPseudo.focus();
        champPseudo.select();
        return;
      }
      avis(`La régie n'a pas passé ton message : ${reponse.raison}`, 9000);
      champMessage.focus();
      return;
    }
    prefs.regles = true;
    garder();
    dernierEnvoi = Date.now();
    const m = reponse.message;
    miens.add(m.id);
    if (reponse.issue === "attente") {
      const li = ligne(m);
      li.classList.add("attente");
      statut(li, "en attente de la régie");
      afficher(li);
      flasher(m, "En attente de la régie");
    } else if (m.antenne > Date.now()) {
      const li = ligne(m);
      li.classList.add("differe");
      li.dataset.antenne = String(m.antenne);
      afficher(li);
      recevoir(m);
      flasher(m, `En différé · ${Math.round((m.antenne - Date.now()) / 1000)} s`);
    } else {
      recevoir(m);
      flasher(m, "À l'antenne");
    }
    tic();
  });

  // ---------- RÉPONDRE, MASQUER ----------
  function repondre(m: Message) {
    ouvrir();
    const debut = `@${m.pseudo} `;
    if (!champMessage.value.startsWith(debut)) champMessage.value = debut + champMessage.value;
    majCompteur();
    majEnvoi();
    if (form.dataset.etape === "pseudo") return champPseudo.focus();
    champMessage.focus();
    champMessage.setSelectionRange(champMessage.value.length, champMessage.value.length);
  }
  function masquer(pseudo: string) {
    const k = cle(pseudo);
    if (!prefs.masques.includes(k)) prefs.masques.push(k);
    garder();
    appliquerMasques();
    avis(`Les messages de ${pseudo} sont masqués dans ce navigateur.`, 9000, {
      libelle: "Annuler",
      faire: () => {
        prefs.masques = prefs.masques.filter((x) => x !== k);
        garder();
        appliquerMasques();
      },
    });
  }
  function appliquerMasques() {
    for (const li of fil.querySelectorAll<HTMLElement>(".fil-msg")) {
      const m = messages.get(li.dataset.id || "");
      li.hidden = !!m && masque(m);
    }
  }

  // ---------- EN ROUTE ----------
  const ecoute: Ecoute = {
    message: recevoir,
    retrait: retirer,
    vidage: vider,
    etat: changerEtat,
    rejet(id, raison) {
      ligneDe(id)?.remove();
      avis(`La régie n'a pas passé ton message : ${raison}`, 9000);
    },
  };
  /** Sur l'accueil, l'antenne se branche ; ailleurs, elle se range et la connexion se met en veille. */
  let demarree = false;
  function majPage() {
    if (!surAccueil()) {
      page.classList.remove("open");
      if (demarree) source.veille(true);
    } else if (!demarree) {
      demarree = true;
      source.demarrer(ecoute);
    } else source.veille(false);
  }
  champPseudo.value = prefs.pseudo;
  majPseudo();
  majEtat();
  tic();
  majPage();
  document.addEventListener("astro:after-swap", majPage);
}

if (CHAT === "antenne" && popups.antenne) brancher(creerSource());
