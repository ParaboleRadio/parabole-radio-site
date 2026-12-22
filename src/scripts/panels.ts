// ---------- LES PANNEAUX : PROGRAMMATION et l'antenne libre (le chat) ----------
// PROGRAMMATION ne s'ouvre jamais seul (retours du 23 décembre) : c'est sa touche qui le montre, sur toutes les pages
// (PROGRAMME dans le menu de l'en-tête ; sur téléphone, PROGRAMMATION dans la ligne du bas et « Programme » dans le
// sommaire), et sa croix le ferme entièrement. Sur ordinateur, il s'accroche sous sa touche du menu (placerProgramme) ;
// sur téléphone, il prend la largeur, posé sur la ligne du bas. Le chat, lui, est toujours là sur l'accueil d'un
// ordinateur, à droite, au-dessus de la ligne du bas, et se replie sur sa barre de titre (data-replier), ce qui reste
// d'une visite à l'autre. Sur écran étroit, une touche de la ligne du bas ouvre son panneau juste au-dessus d'elle, un
// seul à la fois. Les panneaux sont dans la coque : ouverts, ils le restent, à leur place, d'une page à l'autre. Le
// chat de Radio Cult (CHAT = "radiocult") en est un aussi, en secours de l'antenne libre.
import { loadSchedule } from "./schedule";
import { CHAT, CHAT_URL } from "./settings";
import { finePointer } from "./util";

export const popups = {
  schedule: document.getElementById("schedulePopup")!,
  chat: document.getElementById("chatPopup"),
  antenne: document.getElementById("antennePage"),
};
type Which = keyof typeof popups;
const panneaux = () => Object.values(popups).filter((p): p is HTMLElement => !!p);

const wide = () => !!window.matchMedia && window.matchMedia("(min-width: 821px)").matches;

/**
 * La hauteur de la ligne du bas (--band-h ; celle de l'en-tête, --barre-h, est fixe), d'où --bas (socle.css) :
 * PROGRAMMATION s'arrête au-dessus, le chat s'y pose, et le contenu des rubriques s'arrête là. Elle change quand la
 * ligne passe à la ligne sur un écran étroit : suivie.
 */
function setBandHeight() {
  const band = document.getElementById("floatBottom");
  document.documentElement.style.setProperty("--band-h", (band ? band.offsetHeight : 0) + "px");
}
const bandEl = document.getElementById("floatBottom");
if (bandEl && "ResizeObserver" in window) new ResizeObserver(() => setBandHeight()).observe(bandEl);

/**
 * Sur ordinateur, PROGRAMMATION s'accroche sous sa touche du menu : on donne sa gauche au panneau (--sous-x), et
 * panneaux.css le retient dans la page, à gauche du chat (sur l'accueil) ou du globe. Sans menu à l'écran (téléphone),
 * rien : le panneau prend la largeur.
 */
function placerProgramme() {
  const touche = document.querySelector<HTMLElement>(".menu [data-programme]");
  if (touche?.getClientRects().length) popups.schedule.style.setProperty("--sous-x", Math.round(touche.getBoundingClientRect().left) + "px");
  else popups.schedule.style.removeProperty("--sous-x");
}

export function togglePopup(which: Which) {
  const target = popups[which];
  if (!target) return;
  const willOpen = !target.classList.contains("open");
  (Object.keys(popups) as Which[]).forEach((k) => {
    if (wide() && (k === "schedule") !== (which === "schedule")) return; // sur ordinateur, PROGRAMMATION va seule
    popups[k]?.classList.remove("open");
  });
  if (willOpen) {
    setBandHeight(); // les autres s'ouvrent au-dessus de la ligne du bas (--bas, panneaux.css), s'ils n'ont pas été déplacés
    if (which === "schedule") placerProgramme();
    target.classList.add("open");
    devant(target);
    restoreWindow(target, true);
    // la grille arrive après : le panneau grandit, et revient dans la fenêtre s'il en sort par le bas
    if (which === "schedule") loadSchedule().then(() => target.classList.contains("open") && restoreWindow(target, true));
    else if (which === "chat") loadChat();
  }
}
document.getElementById("scheduleToggle")?.addEventListener("click", (e) => {
  e.stopPropagation();
  togglePopup("schedule");
});
document.getElementById("scheduleClose")?.addEventListener("click", () => popups.schedule.classList.remove("open"));
document.getElementById("chatClose")?.addEventListener("click", () => popups.chat?.classList.remove("open"));
document.getElementById("antenneFermer")?.addEventListener("click", () => popups.antenne?.classList.remove("open"));

// La touche CHAT de la ligne du bas (sur téléphone : sur ordinateur, le chat est toujours là sur l'accueil) : l'antenne
// libre (CHAT = "antenne", antenne.ts), ou le chat de Radio Cult (CHAT = "radiocult"), dans un cadre créé à la
// première ouverture (rien de Radio Cult ne se charge avant), puis gardé, pour que la conversation reste telle quelle.
const chatToggle = document.getElementById("chatToggle");
const chatPanel: Which | null = CHAT === "antenne" && popups.antenne ? "antenne" : CHAT === "radiocult" && CHAT_URL && popups.chat ? "chat" : null;
if (chatToggle && chatPanel) {
  chatToggle.hidden = false;
  chatToggle.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePopup(chatPanel);
  });
}
function loadChat() {
  const body = document.getElementById("chatBody");
  if (!body || body.firstChild) return;
  const frame = document.createElement("iframe");
  frame.src = CHAT_URL;
  frame.title = "Chat de Parabole Radio";
  body.appendChild(frame);
}

// ---------- REPLIER : le chat se range sur sa barre de titre (retours du 15 décembre) ----------
// La touche ▴ de sa barre de titre le replie, ▾ le déplie ; l'état est gardé dans ce navigateur. Seuls les panneaux qui
// ont cette touche se replient : PROGRAMMATION ne l'a plus (retours du 23 décembre), sa croix le ferme. Ce qu'un
// navigateur avait gardé pour lui (replié, du temps où il était épinglé sur l'accueil) est oublié : sa touche le
// montrerait sinon réduit à sa barre de titre.
const REPLIES = "parabole_replies";
let replies: Record<string, boolean> = {};
try {
  replies = JSON.parse(localStorage.getItem(REPLIES) || "{}") || {};
} catch (e) {}
function garderReplies() {
  try {
    localStorage.setItem(REPLIES, JSON.stringify(replies));
  } catch (e) {}
}
function montrerReplie(panel: HTMLElement) {
  const replie = !!replies[panel.id];
  panel.classList.toggle("replie", replie);
  const touche = panel.querySelector<HTMLElement>("[data-replier]");
  if (!touche) return;
  touche.setAttribute("aria-expanded", String(!replie));
  const nom = touche.querySelector(".sr-only");
  if (nom) nom.textContent = `${replie ? "Déplier" : "Replier"} ${touche.dataset.replier}`;
  touche.title = replie ? "Déplier" : "Replier";
}
/** Replie un panneau sur sa barre de titre, ou le déplie, et s'en souvient. */
function plier(panel: HTMLElement, oui: boolean) {
  replies[panel.id] = oui;
  garderReplies();
  montrerReplie(panel);
}
panneaux().forEach((panel) => {
  const touche = panel.querySelector<HTMLElement>("[data-replier]");
  if (!touche) {
    if (panel.id in replies) {
      delete replies[panel.id];
      garderReplies();
    }
    return;
  }
  montrerReplie(panel);
  touche.addEventListener("click", (e) => {
    e.stopPropagation();
    plier(panel, !replies[panel.id]);
  });
});

// ---------- PROGRAMME : la touche du menu, sur toutes les pages (croquis du 22 décembre) ----------
// Elle ouvre PROGRAMMATION, ou le ferme, et reste allumée tant qu'il est ouvert, quoi qui l'ait ouvert ou fermé (sa
// croix, la ligne du bas). Celle du sommaire, sur téléphone, ne fait que l'ouvrir.
const programmeTouches = [...document.querySelectorAll<HTMLElement>("[data-programme]")];
const programmeVisible = () => popups.schedule.classList.contains("open");
const suivreProgramme = () => programmeTouches.forEach((touche) => touche.setAttribute("aria-expanded", String(programmeVisible())));
programmeTouches.forEach((touche) =>
  touche.addEventListener("click", () => {
    const ouvrir = touche.dataset.programme === "ouvrir" || !programmeVisible();
    if (ouvrir !== programmeVisible()) togglePopup("schedule");
  }),
);
new MutationObserver(suivreProgramme).observe(popups.schedule, { attributes: true, attributeFilter: ["class"] });

// ---------- FENÊTRES : les panneaux se déplacent comme des fenêtres d'ordinateur ----------
// On en déplace un par sa barre de titre ; celui qu'on touche passe devant ; il ne peut pas quitter la fenêtre (un bout
// de sa barre reste toujours visible) ; un double-clic sur la barre le remet à sa place. Sa place est gardée dans ce
// navigateur (localStorage), d'une page et d'une visite à l'autre. Seulement à la souris ou au pavé tactile : sur
// téléphone, les panneaux prennent la largeur. Les places gardées avant le 23 décembre (« parabole_panneaux ») sont
// oubliées : elles valaient pour PROGRAMMATION épinglé en haut à gauche et pour le grand chat.
const SAVED_KEY = "parabole_fenetres";
/** Un panneau passe devant les autres (qui restent à 40, panneaux.css) : celui qu'on touche, celui qu'on vient d'ouvrir. */
const devant = (panel: HTMLElement) => panneaux().forEach((autre) => (autre.style.zIndex = autre === panel ? "41" : ""));
try {
  localStorage.removeItem("parabole_panneaux");
} catch (e) {}
const windowsOn = finePointer();
let saved: Record<string, { left: number; top: number }> = {};
try {
  saved = JSON.parse(localStorage.getItem(SAVED_KEY) || "{}") || {};
} catch (e) {}
function save() {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(saved));
  } catch (e) {}
}
// sous l'en-tête (bandeau et menu compris) : sa hauteur mesurée, --barre-h n'étant qu'un calcul pas encore résolu
const barBottom = () => document.querySelector(".tete")?.getBoundingClientRect().bottom ?? 0;
const place = (panel: HTMLElement, left: number, top: number) => {
  // un bout de la barre de titre reste à portée
  const width = panel.offsetWidth;
  panel.style.left = Math.min(Math.max(left, 80 - width), innerWidth - 80) + "px";
  panel.style.top = Math.min(Math.max(top, barBottom()), innerHeight - 48) + "px";
};
/**
 * Remet un panneau à la place où on l'a laissé (rien s'il n'a jamais été déplacé). `entier` : à son ouverture, il
 * revient tout entier dans la fenêtre s'il y tient (une place gardée sur un écran plus grand, ou à moitié dehors).
 */
function restoreWindow(panel: HTMLElement, entier = false) {
  const s = windowsOn && saved[panel.id];
  if (!s) return;
  Object.assign(panel.style, { right: "auto", bottom: "auto", transform: "none" });
  panel.dataset.moved = "";
  if (!panel.offsetWidth) return void Object.assign(panel.style, { left: s.left + "px", top: s.top + "px" }); // fermé : ajusté à son ouverture
  if (!entier) return place(panel, s.left, s.top);
  place(panel, Math.max(0, Math.min(s.left, innerWidth - panel.offsetWidth)), Math.max(barBottom(), Math.min(s.top, innerHeight - panel.offsetHeight)));
}
function resetWindow(panel: HTMLElement) {
  (["left", "top", "right", "bottom", "transform"] as const).forEach((k) => {
    panel.style[k] = "";
  });
  delete panel.dataset.moved;
}

if (windowsOn) {
  panneaux().forEach((panel) => {
    const bar = panel.querySelector<HTMLElement>(".popup-head, .sched-head");
    if (!bar) return;
    bar.classList.add("window-bar");
    bar.title = "Glisser pour déplacer · double-clic pour remettre en place";
    panel.addEventListener("pointerdown", () => devant(panel));
    bar.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || (e.target as Element).closest("button, a")) return;
      e.preventDefault();
      const r = panel.getBoundingClientRect(),
        dx = e.clientX - r.left,
        dy = e.clientY - r.top;
      Object.assign(panel.style, { right: "auto", bottom: "auto", transform: "none" });
      place(panel, r.left, r.top);
      panel.dataset.moved = "";
      panel.classList.add("dragging");
      bar.setPointerCapture(e.pointerId);
      let dragged = false; // un simple clic sur la barre (pour passer devant) n'est pas un déplacement
      const move = (ev: PointerEvent) => {
        if (!dragged && Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 4) return;
        dragged = true;
        place(panel, ev.clientX - dx, ev.clientY - dy);
      };
      const end = () => {
        panel.classList.remove("dragging");
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", end);
        bar.removeEventListener("pointercancel", end);
        if (dragged) {
          saved[panel.id] = { left: parseFloat(panel.style.left), top: parseFloat(panel.style.top) };
          save();
        } else if (!saved[panel.id]) resetWindow(panel); // jamais déplacé : il garde sa place par défaut
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", end);
      bar.addEventListener("pointercancel", end);
    });
    bar.addEventListener("dblclick", (e) => {
      if ((e.target as Element).closest("button, a")) return;
      resetWindow(panel);
      delete saved[panel.id];
      save();
    });
    restoreWindow(panel, true);
  });
}

// À l'arrivée sur une page (au chargement, puis après chaque navigation, router.ts) : la hauteur de la ligne du bas,
// les panneaux à leur place. Rien ne s'ouvre : PROGRAMMATION attend sa touche.
export function pageChanged() {
  setBandHeight();
  panneaux().forEach((panel) => restoreWindow(panel));
  suivreProgramme();
}
window.addEventListener("resize", () => {
  setBandHeight();
  if (programmeVisible()) placerProgramme(); // le menu a pu bouger
  if (windowsOn) panneaux().forEach((panel) => panel.offsetWidth && restoreWindow(panel));
  suivreProgramme();
});
