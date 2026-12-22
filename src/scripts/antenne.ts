// ---------- LE CHAT : l'antenne libre du site (CHAT_EN_DIRECT.md) ----------
// Il vit sur l'accueil, dans un petit panneau en bas à droite, juste au-dessus de la ligne du bas (Panels.astro) : la
// conversation s'y lit, la plus récente en haut, et l'on y écrit sans étapes (retours du 23 décembre) : son pseudo, sa
// couleur parmi les sept pastilles, son message, puis Entrée ou ENVOI. Le pseudo et la couleur sont gardés dans ce
// navigateur. Ses messages courts passent aussi, au hasard, dans le bandeau jaune de la ligne du bas : ce module dit
// lesquels à contributors.ts (majBandeau), qui choisit ceux qui y tiennent en entier. Il ne fait que le chat à
// l'écran : les messages viennent de sa source (antenne-source.ts), le canal temps réel de Supabase et notre API
// (antenne-supabase.ts), où le serveur décide de tout. Hors de l'accueil, ni panneau ni connexion (la source se met en
// veille).
import { cle, COULEURS, lienPermis, LIENS_PERMIS, type Couleur, type Ecoute, type Etat, type Message, type Source } from "./antenne-source";
import { creerSource } from "./antenne-supabase";
import { setMessages } from "./contributors";
import { popups, togglePopup } from "./panels";
import { CHAT, STATION_TIMEZONE } from "./settings";

/** Ce que ce navigateur retient : le pseudo et sa couleur, les pseudos masqués. */
type Preferences = { pseudo: string; couleur: Couleur; masques: string[] };
const RANGEMENT = "parabole_antenne";

function lirePreferences(): Preferences {
  const couleurs = Object.keys(COULEURS) as Couleur[];
  const defaut: Preferences = { pseudo: "", couleur: couleurs[Math.floor(Math.random() * couleurs.length)], masques: [] };
  try {
    const lu = JSON.parse(localStorage.getItem(RANGEMENT) || "{}") || {};
    return {
      pseudo: typeof lu.pseudo === "string" ? lu.pseudo : "",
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
  "Ce que tu envoies se voit sur l'accueil, par tous les visiteurs : ton pseudo et ton message, dans le chat et, s'il est court, dans le bandeau jaune.",
  "Une modération automatique filtre les messages ; la régie peut brouiller un message, te couper le chat un moment ou te bannir, sans préavis.",
  "Un message te gêne ? « Signaler ».",
];
/** Ce qui ressemble à un lien : le bandeau jaune n'en fait passer aucun, même permis, même non cliquable. */
const aUnLien = (texte: string) => /https?:\/\/|www\./i.test(texte) || LIENS_PERMIS.some((domaine) => texte.toLowerCase().includes(domaine));
/** Le bandeau jaune ne pioche que dans les derniers messages : ceux que le chat montre aussi. */
const GARDES = 50;

function brancher(source: Source) {
  const trouves = {
    form: element<HTMLFormElement>("antenneEcriture"),
    champPseudo: element<HTMLInputElement>("antennePseudo"),
    champMessage: element<HTMLInputElement>("antenneMessage"),
    nuancier: element("antenneCouleurs"),
    envoi: element<HTMLButtonElement>("antenneEnvoi"),
    compteur: element("antenneCompteur"),
    toucheRegles: element<HTMLButtonElement>("antenneRegles"),
    page: element("antennePage"),
    fil: element<HTMLOListElement>("antenneFil"),
    avisZone: element("antenneAvis"),
    vue: element("antenneVue"),
    etatTexte: element("antenneEtat"),
  };
  if (Object.values(trouves).some((el) => !el)) return; // le chat n'est pas dans cette page
  const { form, champPseudo, champMessage, nuancier, envoi, compteur, toucheRegles, page, fil, avisZone, vue, etatTexte } = trouves as {
    [K in keyof typeof trouves]: NonNullable<(typeof trouves)[K]>;
  };
  const pastilles = [...nuancier.querySelectorAll<HTMLButtonElement>("button[data-couleur]")];

  const prefs = lirePreferences();
  const garder = () => {
    try {
      localStorage.setItem(RANGEMENT, JSON.stringify(prefs));
    } catch (e) {}
  };
  const calme = !!window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const heureCourte = new Intl.DateTimeFormat("fr-FR", { timeZone: STATION_TIMEZONE, hour: "2-digit", minute: "2-digit" });

  let etat: Etat = { ouvert: true, differe: 0, lent: 0, bandeau: true, signal: true };
  let dernierEnvoi = 0;
  const messages = new Map<string, Message>(); // ce qui est passé, ou passera, dans l'ordre d'arrivée
  const passes = new Set<string>(); // ceux qui sont passés à l'antenne, dans l'ordre : le bandeau jaune ne prend que ceux-là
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
  /** Le texte : les mentions ressortent (la sienne en jaune), un lien permis devient cliquable. */
  function texteDe(texte: string) {
    const span = bout("span", "antenne-texte");
    for (const morceau of texte.split(/(https?:\/\/\S+|@[\p{L}\p{N}_.-]+)/u)) {
      if (!morceau) continue;
      if (morceau.startsWith("@")) {
        span.append(bout(prefs.pseudo && cle(morceau.slice(1)) === cle(prefs.pseudo) ? "mark" : "span", "antenne-mention", morceau));
      } else if (/^https?:\/\//.test(morceau) && lienPermis(morceau)) {
        const a = bout("a", "", morceau);
        a.href = morceau;
        a.target = "_blank";
        a.rel = "nofollow ugc noopener noreferrer";
        span.append(a);
      } else span.append(morceau);
    }
    return span;
  }

  // ---------- LE BANDEAU JAUNE : les messages qu'il peut faire passer ----------
  /**
   * Dit au bandeau jaune de la ligne du bas (contributors.ts) où piocher : les messages passés à l'antenne (jamais un
   * message en différé avant son heure, ni en attente de la régie), ni brouillés, ni masqués dans ce navigateur, sans
   * lien. Aucun si la régie a coupé (le chat fermé, ou ses messages retirés du bandeau) ou sans signal : on ne saurait
   * pas ce qu'elle retire. Regroupé : l'historique arrive par cinquante.
   */
  let bandeauPrevu = false;
  function majBandeau() {
    if (bandeauPrevu) return;
    bandeauPrevu = true;
    queueMicrotask(() => {
      bandeauPrevu = false;
      const permis = etat.signal && etat.ouvert && etat.bandeau;
      const liste = permis ? [...passes].map((id) => messages.get(id)).filter((m): m is Message => !!m && !masque(m) && !aUnLien(m.texte)) : [];
      setMessages(liste.map((m) => ({ id: m.id, qui: m.regie ? "Parabole" : m.pseudo, texte: m.texte })));
    });
  }

  // ---------- LE FIL : toute la conversation, la plus récente en haut ----------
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
    corps.append(quiParle(m), texteDe(m.texte), bout("span", "fil-statut"));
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
  /** Un message passe à l'antenne : le fil l'affiche (ou met à jour celui qu'on avait envoyé), le bandeau jaune peut le prendre. */
  function passer(m: Message) {
    const deja = ligneDe(m.id);
    if (deja) {
      deja.classList.remove("envoi", "attente", "differe");
      statut(deja, "");
    } else afficher(ligne(m));
    passes.add(m.id);
    for (const ancien of passes) {
      if (passes.size <= GARDES) break;
      passes.delete(ancien);
      messages.delete(ancien);
    }
    majBandeau();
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
    passes.delete(id);
    majBandeau(); // s'il passait dans le bandeau jaune, il en sort tout de suite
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
    passes.clear();
    majBandeau();
    neigeSur(page, 900);
    setTimeout(() => {
      fil.replaceChildren();
      avis("La régie a remis le chat à zéro.");
    }, 650);
  }
  function changerEtat(nouvel: Etat) {
    etat = nouvel;
    majEtat();
  }

  // ---------- L'ÉTAT, ET CE QUI PREND LA PLACE DU FIL : les règles, le carton, la perte du signal ----------
  let reglesOuvertes = false;
  let arreterNeige: (() => void) | null = null;
  function majEtat() {
    etatTexte.textContent = !etat.signal
      ? "Pas de signal"
      : !etat.ouvert
        ? "Fermé"
        : (etat.differe ? "En différé" : "En direct") + (etat.lent ? ` · lent ${etat.lent} s` : "");
    page.dataset.etat = !etat.signal ? "signal" : !etat.ouvert ? "ferme" : etat.differe ? "differe" : "direct";
    majVue();
    majEnvoi();
    majBandeau();
  }
  function majVue() {
    const quoi = !etat.signal ? "signal" : !etat.ouvert ? "carton" : reglesOuvertes ? "regles" : "";
    toucheRegles.setAttribute("aria-pressed", String(quoi === "regles"));
    if (vue.dataset.quoi === quoi) return;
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
      carton.append(bout("strong", "", "Interruption momentanée"), bout("span", "", "du chat"), bout("small", "", "La régie revient vite. Le son, lui, continue."));
      vue.append(carton);
    } else if (quoi === "regles") {
      const liste = bout("ol", "antenne-regles");
      for (const regle of REGLES) liste.append(bout("li", "", regle));
      const retour = bout("button", "vue-touche", "Retour aux messages");
      retour.type = "button";
      retour.addEventListener("click", () => montrerRegles(false));
      vue.append(bout("h3", "", "Les règles du chat"), liste, retour);
    }
  }
  /** Les règles, à la place du fil ; le lien sous l'écriture les ouvre et les referme. */
  function montrerRegles(oui: boolean) {
    reglesOuvertes = oui;
    majVue();
  }
  toucheRegles.addEventListener("click", () => montrerRegles(!reglesOuvertes));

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

  // ---------- ÉCRIRE : la couleur, le pseudo et le message sous les yeux, sans étapes ----------
  const visible = () => page.getClientRects().length > 0;
  /** Amène à l'écriture : le chat ouvert (sur téléphone, par sa touche), déplié, le fil à la place des règles. */
  function ouvrir() {
    if (!visible()) togglePopup("antenne");
    if (page.classList.contains("replie")) page.querySelector<HTMLElement>("[data-replier]")?.click();
    montrerRegles(false);
    tic();
  }
  // le mode lent et le différé, à la seconde, tant que le chat se voit
  setInterval(() => {
    if (visible() && !document.hidden) tic();
  }, 1000);

  /** La couleur choisie : le pseudo s'écrit avec, sa pastille s'allume. */
  function majCouleur() {
    champPseudo.style.setProperty("--c", COULEURS[prefs.couleur]);
    for (const b of pastilles) b.setAttribute("aria-pressed", String(b.dataset.couleur === prefs.couleur));
  }
  for (const b of pastilles)
    b.addEventListener("click", () => {
      const couleur = b.dataset.couleur as Couleur;
      if (!(couleur in COULEURS)) return;
      prefs.couleur = couleur; // gardée tout de suite ; elle part avec le prochain message
      garder();
      majCouleur();
    });

  function majCompteur() {
    const n = [...champMessage.value].length;
    compteur.textContent = n >= 140 ? String(160 - n) : "";
  }
  function majEnvoi() {
    const reste = Math.ceil((dernierEnvoi + etat.lent * 1000 - Date.now()) / 1000);
    const coupe = !etat.ouvert || !etat.signal;
    envoi.disabled = coupe || reste > 0 || !champMessage.value.trim();
    envoi.textContent = reste > 0 && !coupe ? `${reste} s` : "Envoi";
    champMessage.placeholder = !etat.signal ? "Recherche du signal…" : !etat.ouvert ? "Le chat est fermé" : "Ton message";
  }
  /** Chaque seconde, le chat visible : le mode lent, le compte à rebours du différé. */
  function tic() {
    for (const li of fil.querySelectorAll<HTMLElement>(".fil-msg.differe"))
      statut(li, `en différé · ${Math.max(0, Math.ceil((Number(li.dataset.antenne) - Date.now()) / 1000))} s`);
    majEnvoi();
  }

  /** Le pseudo ne va pas : son champ le montre et reprend la main. */
  function corrigerPseudo(raison: string, duree?: number) {
    avis(`Pseudo : ${raison}`, duree);
    champPseudo.setAttribute("aria-invalid", "true");
    champPseudo.focus();
    champPseudo.select();
  }
  /** Le pseudo tel qu'il est tapé, s'il a la bonne forme (le serveur revérifie tout à l'envoi) : gardé dans ce navigateur. */
  function pseudoPret(): string | null {
    const pseudo = champPseudo.value.trim();
    const refus = pseudo ? source.verifierPseudo(pseudo) : "choisis d'abord ton pseudo.";
    if (refus) {
      corrigerPseudo(refus);
      return null;
    }
    if (pseudo !== prefs.pseudo) {
      prefs.pseudo = pseudo;
      garder();
    }
    return pseudo;
  }
  champPseudo.addEventListener("input", () => champPseudo.removeAttribute("aria-invalid"));
  // quitté avec une bonne forme, il est gardé, même sans rien envoyer
  champPseudo.addEventListener("change", () => {
    const pseudo = champPseudo.value.trim();
    if (!pseudo || source.verifierPseudo(pseudo)) return;
    prefs.pseudo = pseudo;
    garder();
  });
  // Entrée dans le pseudo : au message, s'il reste à écrire ; sinon, le formulaire part
  champPseudo.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || champMessage.value.trim()) return;
    e.preventDefault();
    champMessage.focus();
  });
  champMessage.addEventListener("input", () => {
    majCompteur();
    majEnvoi();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const texte = champMessage.value.trim();
    if (!texte || envoi.disabled) return;
    const pseudo = pseudoPret();
    if (!pseudo) return;
    montrerRegles(false);
    const brouillon = ligne({ id: "envoi-" + Date.now(), pseudo, couleur: prefs.couleur, texte, heure: Date.now(), antenne: Date.now() });
    brouillon.classList.add("envoi");
    brouillon.querySelector(".fil-actions")?.remove();
    statut(brouillon, "envoi…");
    afficher(brouillon);
    champMessage.value = "";
    majCompteur();
    envoi.disabled = true;
    const reponse = await source.envoyer({ pseudo, couleur: prefs.couleur, texte });
    brouillon.remove();
    if (reponse.issue === "refuse") {
      // le message attend dans son champ, le temps de corriger
      if (!champMessage.value) champMessage.value = texte;
      majCompteur();
      majEnvoi();
      if (reponse.code === "pseudo") {
        // pris, réservé ou changé trop souvent : il n'est pas gardé
        prefs.pseudo = "";
        garder();
        return corrigerPseudo(reponse.raison, 9000);
      }
      avis(`La régie n'a pas passé ton message : ${reponse.raison}`, 9000);
      champMessage.focus();
      return;
    }
    dernierEnvoi = Date.now();
    const m = reponse.message;
    miens.add(m.id);
    if (reponse.issue === "attente") {
      const li = ligne(m);
      li.classList.add("attente");
      statut(li, "en attente de la régie");
      afficher(li);
    } else if (m.antenne > Date.now()) {
      const li = ligne(m);
      li.classList.add("differe");
      li.dataset.antenne = String(m.antenne);
      afficher(li);
      recevoir(m);
    } else recevoir(m);
    tic();
  });

  // ---------- RÉPONDRE, MASQUER ----------
  function repondre(m: Message) {
    ouvrir();
    const debut = `@${m.pseudo} `;
    if (!champMessage.value.startsWith(debut)) champMessage.value = debut + champMessage.value;
    majCompteur();
    majEnvoi();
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
    majBandeau(); // masqué ici, il ne passe plus non plus dans le bandeau jaune de ce navigateur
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
  /** Sur l'accueil, le chat se branche ; ailleurs, il se range et la connexion se met en veille. */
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
  majCouleur();
  majEtat();
  tic();
  majPage();
  document.addEventListener("astro:after-swap", majPage);
}

if (CHAT === "antenne" && popups.antenne) brancher(creerSource());
