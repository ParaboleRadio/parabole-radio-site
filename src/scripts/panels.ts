// ---------- LES PANNEAUX : PROGRAMMATION et l'antenne libre (le chat) ----------
// Sur ordinateur et sur l'accueil, les deux sont toujours là (styles, html[data-page="accueil"]) : PROGRAMMATION en
// haut à gauche, le chat à droite, au-dessus de la ligne du bas, à la place de l'ancien HISTORIQUE (retours du
// 15 décembre ; son détail est dans JUSTE AVANT). Chacun se replie sur sa barre de titre (data-replier), et le reste
// d'une visite à l'autre. Ailleurs, PROGRAMMATION s'ouvre à la demande, sans fermer le reste. Sur écran étroit, une
// touche de la ligne du bas ouvre son panneau juste au-dessus d'elle, un seul à la fois. PROGRAMME, dans le menu de
// l'en-tête et dans le sommaire des téléphones, montre et range PROGRAMMATION sur toutes les pages (croquis du
// 22 décembre). Les panneaux sont dans la coque : ils restent ouverts, à leur place, d'une page à l'autre. Le chat de
// Radio Cult (CHAT = "radiocult") en est un aussi, en secours de l'antenne libre.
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
/** PROGRAMMATION est-il épinglé (ordinateur, sur l'accueil) ? */
const schedulePinned = () => wide() && document.documentElement.dataset.page === "accueil";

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
    target.classList.add("open");
    restoreWindow(target);
    if (which === "schedule") loadSchedule();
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

// ---------- REPLIER : un panneau se range sur sa barre de titre (retours du 15 décembre) ----------
// La touche ▴ de sa barre de titre le replie, ▾ le déplie ; l'état est gardé dans ce navigateur, panneau par panneau.
const REPLIES = "parabole_replies";
let replies: Record<string, boolean> = {};
try {
  replies = JSON.parse(localStorage.getItem(REPLIES) || "{}") || {};
} catch (e) {}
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
  try {
    localStorage.setItem(REPLIES, JSON.stringify(replies));
  } catch (e) {}
  montrerReplie(panel);
  if (!oui && panel === popups.schedule) loadSchedule();
}
panneaux().forEach((panel) => {
  const touche = panel.querySelector<HTMLElement>("[data-replier]");
  if (!touche) return;
  montrerReplie(panel);
  touche.addEventListener("click", (e) => {
    e.stopPropagation();
    plier(panel, !replies[panel.id]);
  });
});

// ---------- PROGRAMME : la touche du menu, sur toutes les pages (croquis du 22 décembre) ----------
// Elle montre PROGRAMMATION, ou le range : épinglé sur l'accueil (ordinateur), il se replie sur sa barre de titre ;
// ailleurs, il s'ouvre et se ferme. Elle reste allumée tant qu'on le voit déplié, quoi qui l'ait ouvert ou fermé (sa
// croix, sa touche ▴, la ligne du bas). Celle du sommaire, sur téléphone, ne fait que l'ouvrir.
const programmeTouches = [...document.querySelectorAll<HTMLElement>("[data-programme]")];
const programmeVisible = () =>
  (schedulePinned() || popups.schedule.classList.contains("open")) && !(wide() && popups.schedule.classList.contains("replie"));
const suivreProgramme = () => programmeTouches.forEach((touche) => touche.setAttribute("aria-expanded", String(programmeVisible())));
function montrerProgramme(oui: boolean) {
  if (oui === programmeVisible()) return;
  if (oui && replies[popups.schedule.id]) plier(popups.schedule, false);
  if (schedulePinned()) {
    if (!oui) plier(popups.schedule, true);
  } else if (oui !== popups.schedule.classList.contains("open")) togglePopup("schedule");
}
programmeTouches.forEach((touche) =>
  touche.addEventListener("click", () => montrerProgramme(touche.dataset.programme === "ouvrir" || !programmeVisible())),
);
new MutationObserver(suivreProgramme).observe(popups.schedule, { attributes: true, attributeFilter: ["class"] });

// ---------- FENÊTRES : les panneaux se déplacent comme des fenêtres d'ordinateur ----------
// On en déplace un par sa barre de titre ; celui qu'on touche passe devant ; il ne peut pas quitter la fenêtre (un bout
// de sa barre reste toujours visible) ; un double-clic sur la barre le remet à sa place. Sa place est gardée dans ce
// navigateur (localStorage), d'une page et d'une visite à l'autre. Seulement à la souris ou au pavé tactile : sur
// téléphone, les panneaux prennent la largeur.
const SAVED_KEY = "parabole_panneaux";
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
/** Remet un panneau à la place où on l'a laissé (rien s'il n'a jamais été déplacé). */
function restoreWindow(panel: HTMLElement) {
  const s = windowsOn && saved[panel.id];
  if (!s) return;
  Object.assign(panel.style, { right: "auto", bottom: "auto", transform: "none" });
  panel.dataset.moved = "";
  if (panel.offsetWidth) place(panel, s.left, s.top);
  else Object.assign(panel.style, { left: s.left + "px", top: s.top + "px" }); // fermé : ajusté à son ouverture
}
function resetWindow(panel: HTMLElement) {
  (["left", "top", "right", "bottom", "transform"] as const).forEach((k) => {
    panel.style[k] = "";
  });
  delete panel.dataset.moved;
}

if (windowsOn) {
  let front = 40;
  panneaux().forEach((panel) => {
    const bar = panel.querySelector<HTMLElement>(".popup-head, .sched-head");
    if (!bar) return;
    bar.classList.add("window-bar");
    bar.title = "Glisser pour déplacer · double-clic pour remettre en place";
    panel.addEventListener("pointerdown", () => {
      panel.style.zIndex = String(++front);
    });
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
    restoreWindow(panel);
  });
}

// À l'arrivée sur une page (au chargement, puis après chaque navigation, router.ts) : la hauteur de la ligne du bas, la
// PROGRAMMATION de l'accueil remplie, les panneaux à leur place.
let wasPinned = false;
export function pageChanged() {
  setBandHeight();
  wasPinned = schedulePinned();
  if (wasPinned) loadSchedule();
  panneaux().forEach(restoreWindow);
  suivreProgramme();
}
window.addEventListener("resize", () => {
  setBandHeight();
  if (schedulePinned() && !wasPinned) loadSchedule(); // la fenêtre s'élargit : PROGRAMMATION apparaît, rempli
  wasPinned = schedulePinned();
  if (windowsOn) panneaux().forEach((panel) => panel.offsetWidth && restoreWindow(panel));
  suivreProgramme();
});
