/**
 * Les vidéos de fond (drizzle/0004_fond.sql, 0005_fond_acces.sql) : les clips d'origine posés par la migration, la
 * liste que lit le site, les règles d'accès, et les écritures de l'admin (ajout, titre, rotation, ordre, remplacement
 * du fichier, suppression) ; puis le filtre cathodique posé sur tout le site (drizzle/0021_reglages_du_site.sql,
 * 0022_reglages_du_site_acces.sql), allumé ou non, et sa force ; les phrases du bandeau jaune de l'accueil
 * (drizzle/0025_bandeau_jaune.sql), réglées au même écran ; enfin l'accueil réservé (drizzle/0026_accueil_reserve.sql).
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withViewer } from "../src/access.ts";
import { BANNER_PHRASES, createAdmin, readBannerPhrases, readClipFile, readClipTitle, type Admin, type ClipFileForm } from "../src/admin/index.ts";
import { MIGRATIONS_FOLDER, type Connection } from "../src/db.ts";
import { createReader } from "../src/read/index.ts";
import { DEFAULT_BANNER_PHRASES } from "../src/read/site.ts";
import { backgroundClip, siteSettings } from "../src/schema.ts";
import { createAccount, exampleDb, freshDb, MEDIA_BASE, pgError } from "./helpers.ts";

const ORIGIN = "/PARABOLE RADIO/VIDEO/BACKGROUND";
const BLOB = "https://exemple.public.blob.vercel-storage.com/fond";

let connection: Connection;
let editor: Admin;
let stranger: Admin;

beforeAll(async () => {
  connection = await exampleDb();
  editor = createAdmin(connection.db, await createAccount(connection.db, "editor"));
  stranger = createAdmin(connection.db, await createAccount(connection.db));
});
afterAll(() => connection?.close());

const site = () => createReader(connection.db, { mediaBaseUrl: MEDIA_BASE });

/** Le fichier d'un clip tel que l'écran l'envoie après l'envoi sur Vercel Blob. */
const fileForm = (name: string, fields: Partial<ClipFileForm> = {}): ClipFileForm => ({
  videoUrl: `${BLOB}/${name}.mp4`,
  posterUrl: `${BLOB}/${name}.jpg`,
  mimeType: "video/mp4",
  size: "3500000",
  duration: "61.4",
  width: "640",
  height: "360",
  ...fields,
});

/** Ajoute un clip saisi comme à l'écran ; l'échec d'un test qui l'attend réussi se lit tout de suite. */
async function add(name: string, title = name, status: "published" | "draft" = "published") {
  const { values, errors } = readClipFile(fileForm(name));
  expect(errors).toEqual({});
  const added = await editor.addClip({ title, file: values, status });
  if (!added.ok) throw new Error(JSON.stringify(added.errors));
  return added.id;
}

describe("les clips d'origine", () => {
  it("sont posés par la migration, dans la rotation, dans l'ordre de l'ancienne liste, avec leur image d'attente", async () => {
    const clips = await site().listBackgroundClips();
    expect(clips).toHaveLength(15);
    expect(clips[0]).toEqual({ src: `${ORIGIN}/background.mp4`, title: "Baile Furacão 2000", poster: `${ORIGIN}/background.jpg` });
    expect(clips[3]).toMatchObject({ src: `${ORIGIN}/background4.mp4`, title: "Kiss FM Paris (INA)" });
    expect(clips[14]).toEqual({ src: `${ORIGIN}/background15.mp4`, title: "", poster: `${ORIGIN}/background15.jpg` });
  });
});

describe("le fichier d'un clip, vérifié", () => {
  it("garde les adresses https et les chemins du site, et arrondit ce que le navigateur a lu", () => {
    const { values, errors } = readClipFile(fileForm("a", { duration: "61.4", size: "3500000.0" }));
    expect(errors).toEqual({});
    expect(values).toEqual({ videoUrl: `${BLOB}/a.mp4`, posterUrl: `${BLOB}/a.jpg`, mimeType: "video/mp4", sizeBytes: 3500000, durationSeconds: 61, width: 640, height: 360 });
    expect(readClipFile(fileForm("b", { videoUrl: `${ORIGIN}/background2.mp4`, posterUrl: "" })).values).toMatchObject({ videoUrl: `${ORIGIN}/background2.mp4`, posterUrl: null });
  });

  it("refuse une adresse d'un autre genre, et un type qui n'est pas une vidéo du web", () => {
    for (const videoUrl of ["", "http://exemple.fr/a.mp4", "//exemple.fr/a.mp4", "javascript:alert(1)", "fond/a.mp4"])
      expect(readClipFile(fileForm("c", { videoUrl })).errors, videoUrl).toEqual({ video: expect.any(String) });
    expect(readClipFile(fileForm("c", { posterUrl: "data:image/jpeg;base64,AAAA" })).errors).toEqual({ video: expect.any(String) });
    expect(readClipFile(fileForm("c", { mimeType: "video/quicktime" })).errors).toEqual({ video: "Une vidéo MP4 ou WebM seulement." });
  });

  it("oublie des dimensions incomplètes ou absurdes, et une durée nulle", () => {
    expect(readClipFile(fileForm("d", { width: "640", height: "" })).values).toMatchObject({ width: null, height: null });
    expect(readClipFile(fileForm("d", { width: "-3", height: "360" })).values).toMatchObject({ width: null, height: null });
    expect(readClipFile(fileForm("d", { duration: "0", size: "abc" })).values).toMatchObject({ durationSeconds: null, sizeBytes: null });
    expect(readClipFile(fileForm("d", { duration: "0.2" })).values.durationSeconds).toBe(1);
  });

  it("remet un titre sur une ligne, vide permis", () => {
    expect(readClipTitle("  Kiss FM\n Paris  ")).toEqual({ title: "Kiss FM Paris", errors: {} });
    expect(readClipTitle("")).toEqual({ title: "", errors: {} });
    expect(readClipTitle("x".repeat(201)).errors).toEqual({ title: "200 caractères au plus." });
  });
});

describe("les règles d'accès des clips", () => {
  it("montrent au public la rotation seulement, et lui refusent toute écriture", async () => {
    const hidden = await add("cache", "Mis de côté", "draft");
    const seen = await withViewer(connection.db, { role: "anon" }, (tx) => tx.select({ id: backgroundClip.id }).from(backgroundClip));
    expect(seen.map((row) => row.id)).not.toContain(hidden);
    expect(seen).toHaveLength((await site().listBackgroundClips()).length);
    const insert = await pgError(withViewer(connection.db, { role: "anon" }, (tx) => tx.insert(backgroundClip).values({ videoUrl: "/intrus.mp4", position: 99 })));
    expect(insert.code).toBe("42501");
    const truncate = await pgError(withViewer(connection.db, { role: "anon" }, (tx) => tx.execute(sql`truncate background_clip`)));
    expect(truncate.code).toBe("42501");
    await editor.deleteClip(hidden);
  });

  it("ne laissent rien écrire à un compte hors de l'équipe", async () => {
    const [first] = await editor.listClips();
    expect(await stranger.updateClip(first!.id, { title: "Piraté" })).toEqual({ ok: false, errors: { form: expect.any(String) } });
    expect(await stranger.deleteClip(first!.id)).toBeNull();
    expect((await stranger.listClips()).map((clip) => clip.status)).not.toContain("draft");
    const { values } = readClipFile(fileForm("intrus"));
    expect(await stranger.addClip({ title: "Intrus", file: values, status: "published" })).toEqual({ ok: false, errors: { form: expect.stringContaining("refuse") } });
    expect((await editor.getClip(first!.id))?.title).toBe(first!.title);
  });
});

describe("les clips dans l'admin", () => {
  it("ajoutent une vidéo à la fin de la liste, dans la rotation ou de côté", async () => {
    const before = await editor.listClips();
    const id = await add("nouveau", "Nouveau clip");
    const draft = await add("brouillon", "Pas encore", "draft");
    const after = await editor.listClips();
    expect(after.map((clip) => clip.id).slice(-2)).toEqual([id, draft]);
    expect(after.at(-2)).toMatchObject({ title: "Nouveau clip", status: "published", sizeBytes: 3500000, durationSeconds: 61, width: 640, height: 360, position: before.length + 1 });
    const rotation = await site().listBackgroundClips();
    expect(rotation.at(-1)).toEqual({ src: `${BLOB}/nouveau.mp4`, title: "Nouveau clip", poster: `${BLOB}/nouveau.jpg` });
    expect(rotation.map((clip) => clip.title)).not.toContain("Pas encore");
    await editor.deleteClip(id);
    await editor.deleteClip(draft);
  });

  it("refusent deux fois le même fichier", async () => {
    const id = await add("double");
    const { values } = readClipFile(fileForm("double"));
    expect(await editor.addClip({ title: "Encore", file: values, status: "published" })).toEqual({ ok: false, errors: { video: "Cette vidéo est déjà dans la liste." } });
    await editor.deleteClip(id);
  });

  it("changent le titre, et mettent un clip de côté puis le remettent dans la rotation", async () => {
    const [first] = await editor.listClips();
    expect(await editor.updateClip(first!.id, { title: "Baile Furacão" })).toEqual({ ok: true, id: first!.id });
    expect((await site().listBackgroundClips())[0]!.title).toBe("Baile Furacão");
    await editor.updateClip(first!.id, { status: "draft" });
    expect((await site().listBackgroundClips()).map((clip) => clip.src)).not.toContain(first!.videoUrl);
    await editor.updateClip(first!.id, { status: "published", title: first!.title });
    expect((await site().listBackgroundClips())[0]).toMatchObject({ src: first!.videoUrl, title: "Baile Furacão 2000" });
    expect(await editor.updateClip("00000000-0000-4000-8000-000000000000", { title: "x" })).toEqual({ ok: false, errors: { form: expect.any(String) } });
  });

  it("déplacent un clip d'une place et renumérotent la liste", async () => {
    const id = await add("deplace");
    const hole = await add("trou");
    await editor.deleteClip(hole);
    const before = (await editor.listClips()).map((clip) => clip.id);
    expect(await editor.moveClip(id, "up")).toBe(true);
    const after = await editor.listClips();
    expect(after.map((clip) => clip.id)).toEqual([...before.slice(0, -2), id, before.at(-2)!]);
    expect(after.map((clip) => clip.position)).toEqual(after.map((_, index) => index + 1));
    // En tête, monter ne change rien ; un clip disparu non plus.
    const top = after[0]!.id;
    expect(await editor.moveClip(top, "up")).toBe(true);
    expect((await editor.listClips())[0]!.id).toBe(top);
    expect(await editor.moveClip("00000000-0000-4000-8000-000000000000", "down")).toBe(false);
    await editor.moveClip(id, "down");
    expect((await editor.listClips()).at(-1)!.id).toBe(id);
    await editor.deleteClip(id);
  });

  it("remplacent le fichier d'un clip, qui garde sa place, son titre et son statut, et rendent l'ancien", async () => {
    const id = await add("avant", "Même place");
    const { values } = readClipFile(fileForm("apres", { mimeType: "video/webm", videoUrl: `${BLOB}/apres.webm`, duration: "12" }));
    const replaced = await editor.replaceClipFile(id, values);
    expect(replaced).toEqual({ ok: true, id, previous: { title: "Même place", videoUrl: `${BLOB}/avant.mp4`, posterUrl: `${BLOB}/avant.jpg` } });
    expect(await editor.getClip(id)).toMatchObject({ title: "Même place", videoUrl: `${BLOB}/apres.webm`, mimeType: "video/webm", durationSeconds: 12, status: "published" });
    expect(await editor.replaceClipFile("00000000-0000-4000-8000-000000000000", values)).toMatchObject({ ok: false });
    await editor.deleteClip(id);
  });

  it("suppriment un clip et rendent ses fichiers, à effacer du stockage", async () => {
    const id = await add("adieu", "Adieu");
    expect(await editor.deleteClip(id)).toEqual({ title: "Adieu", videoUrl: `${BLOB}/adieu.mp4`, posterUrl: `${BLOB}/adieu.jpg` });
    expect(await editor.getClip(id)).toBeNull();
    expect(await editor.deleteClip(id)).toBeNull();
  });
});

describe("le filtre cathodique", () => {
  it("est allumé d'origine, à sa force d'origine, et le site le lit", async () => {
    expect(await site().getSiteLook()).toEqual({ crtFilter: true, crtStrength: 100 });
    expect(await editor.siteLook()).toEqual({ crtFilter: true, crtStrength: 100 });
  });

  it("s'éteint, se rallume et change de force depuis l'admin ; le site suit", async () => {
    expect(await editor.saveSiteLook({ crtFilter: false })).toEqual({ ok: true, look: { crtFilter: false, crtStrength: 100 } });
    expect(await site().getSiteLook()).toEqual({ crtFilter: false, crtStrength: 100 });
    expect(await editor.saveSiteLook({ crtStrength: 152.6 })).toEqual({ ok: true, look: { crtFilter: false, crtStrength: 153 } });
    expect(await editor.saveSiteLook({ crtFilter: true })).toEqual({ ok: true, look: { crtFilter: true, crtStrength: 153 } });
    expect(await site().getSiteLook()).toEqual({ crtFilter: true, crtStrength: 153 });
    expect(await editor.saveSiteLook({})).toEqual({ ok: true, look: { crtFilter: true, crtStrength: 153 } });
    await editor.saveSiteLook({ crtStrength: 100 });
  });

  it("refuse une force hors de 10 à 200 %, à l'écran comme dans la base", async () => {
    for (const crtStrength of [0, 9, 201, Number.NaN]) expect(await editor.saveSiteLook({ crtStrength })).toMatchObject({ ok: false, errors: { crtStrength: expect.any(String) } });
    const tooStrong = await pgError(connection.db.update(siteSettings).set({ crtStrength: 250 }));
    expect(tooStrong.code).toBe("23514");
    const second = await pgError(connection.db.insert(siteSettings).values({ id: false }));
    expect(second.code).toBe("23514");
    expect(await site().getSiteLook()).toEqual({ crtFilter: true, crtStrength: 100 });
  });

  it("ne change ni pour le public ni pour un compte hors de l'équipe", async () => {
    expect(await stranger.saveSiteLook({ crtFilter: false })).toMatchObject({ ok: false, errors: { form: expect.any(String) } });
    const update = await pgError(withViewer(connection.db, { role: "anon" }, (tx) => tx.update(siteSettings).set({ crtFilter: false })));
    expect(update.code).toBe("42501");
    const remove = await pgError(withViewer(connection.db, { role: "anon" }, (tx) => tx.delete(siteSettings)));
    expect(remove.code).toBe("42501");
    expect(await site().getSiteLook()).toEqual({ crtFilter: true, crtStrength: 100 });
  });
});

describe("le bandeau jaune", () => {
  /** Les phrases d'origine, à remettre après chaque test qui les change. */
  const ORIGIN_PHRASES = [...DEFAULT_BANNER_PHRASES];

  it("porte d'origine les phrases du site d'avant, sans « CLIQUER ICI », et le site les lit", async () => {
    expect(ORIGIN_PHRASES).toEqual([
      "RECHERCHE DE CONTRIBUTEURS RADIO",
      "LOOKING FOR RADIO CONTRIBUTORS",
      "DJ'S",
      "PODCASTS",
      "GENRES SPECIALISTS",
      "MUSIC ENTHUSIASTS",
      "PARABOLE RADIO COMING SOON",
      "CA VA PETER !!",
    ]);
    expect(await site().getBannerPhrases()).toEqual(ORIGIN_PHRASES);
    expect(await editor.bannerPhrases()).toEqual(ORIGIN_PHRASES);
  });

  it("se remplace depuis l'admin, dans l'ordre donné, sans toucher au filtre ; le site suit", async () => {
    const tricky = 'A "B", {C} \\ NULL';
    const saved = await editor.saveBannerPhrases(["  PARABOLE   RADIO ", "", "DJ'S", tricky, "   ", "DJ'S"]);
    expect(saved).toEqual({ ok: true, phrases: ["PARABOLE RADIO", "DJ'S", tricky, "DJ'S"] });
    expect(await site().getBannerPhrases()).toEqual(["PARABOLE RADIO", "DJ'S", tricky, "DJ'S"]);
    expect(await editor.saveBannerPhrases([tricky, "PARABOLE RADIO"])).toEqual({ ok: true, phrases: [tricky, "PARABOLE RADIO"] });
    expect(await site().getBannerPhrases()).toEqual([tricky, "PARABOLE RADIO"]);
    expect(await site().getSiteLook()).toEqual({ crtFilter: true, crtStrength: 100 });
    expect(await editor.saveBannerPhrases(ORIGIN_PHRASES)).toMatchObject({ ok: true });
  });

  it("se vide : le bandeau est caché, et rien ne revient tout seul", async () => {
    expect(await editor.saveBannerPhrases([])).toEqual({ ok: true, phrases: [] });
    expect(await site().getBannerPhrases()).toEqual([]);
    expect(await editor.saveBannerPhrases(["", "  "])).toEqual({ ok: true, phrases: [] });
    expect(await editor.bannerPhrases()).toEqual([]);
    await editor.saveBannerPhrases(ORIGIN_PHRASES);
  });

  it("garde chaque phrase sur une ligne, oublie les vides, et compte les caractères comme la base", () => {
    expect(readBannerPhrases([" ÇA\tVA\nPETER\u0007 !! ", "", null, 42])).toEqual({ phrases: ["ÇA VA PETER !!", "42"], errors: {} });
    const longest = "x".repeat(BANNER_PHRASES.length);
    expect(readBannerPhrases([longest, "🛰".repeat(BANNER_PHRASES.length)]).errors).toEqual({});
    // L'erreur porte la place de la phrase dans la liste gardée, sans les vides : celle que l'écran envoie.
    expect(readBannerPhrases(["", "OK", `${longest}y`]).errors).toEqual({ "phrases.1": `${BANNER_PHRASES.length + 1} caractères : ${BANNER_PHRASES.length} au plus.` });
    const many = Array.from({ length: BANNER_PHRASES.max + 1 }, (_, index) => `PHRASE ${index + 1}`);
    expect(readBannerPhrases(many).errors).toEqual({ phrases: `${BANNER_PHRASES.max} phrases au plus : il y en a ${BANNER_PHRASES.max + 1}.` });
    expect(readBannerPhrases(many.slice(1)).errors).toEqual({});
  });

  it("refuse une phrase trop longue ou une de trop, à l'écran comme dans la base", async () => {
    expect(await editor.saveBannerPhrases(["OK", "x".repeat(61)])).toEqual({ ok: false, errors: { "phrases.1": expect.any(String) } });
    const many = Array.from({ length: 21 }, (_, index) => `PHRASE ${index + 1}`);
    expect(await editor.saveBannerPhrases(many)).toEqual({ ok: false, errors: { phrases: expect.any(String) } });
    for (const phrases of [many, ["OK", ""], sql`array['OK', null]`]) {
      const refused = await pgError(connection.db.update(siteSettings).set({ bannerPhrases: phrases }));
      expect(refused.code).toBe("23514");
    }
    expect(await site().getBannerPhrases()).toEqual(ORIGIN_PHRASES);
  });

  it("ne change ni pour le public ni pour un compte hors de l'équipe", async () => {
    expect(await stranger.saveBannerPhrases(["PIRATÉ"])).toEqual({ ok: false, errors: { form: expect.any(String) } });
    const update = await pgError(withViewer(connection.db, { role: "anon" }, (tx) => tx.update(siteSettings).set({ bannerPhrases: ["PIRATÉ"] })));
    expect(update.code).toBe("42501");
    expect(await site().getBannerPhrases()).toEqual(ORIGIN_PHRASES);
  });

  it("garde les phrases d'origine tant que la migration manque, puis la migration les pose sans toucher au filtre", async () => {
    // Une base arrêtée juste avant le bandeau (0024 appliquée, pas 0025), au filtre déjà réglé.
    const folder = mkdtempSync(join(tmpdir(), "parabole-cms-avant-bandeau-"));
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    const journalFile = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { tag: string }[] };
    journal.entries = journal.entries.filter((entry) => entry.tag < "0025");
    writeFileSync(journalFile, JSON.stringify(journal));
    const before = await freshDb({ migrationsFolder: folder });
    try {
      await before.db.execute(sql`update site_settings set crt_strength = 150`);
      const old = createReader(before.db, { mediaBaseUrl: MEDIA_BASE });
      expect(await old.getBannerPhrases()).toEqual(ORIGIN_PHRASES);
      expect(await old.getSiteLook()).toEqual({ crtFilter: true, crtStrength: 150 });

      await before.migrate(MIGRATIONS_FOLDER);
      expect(await old.getBannerPhrases()).toEqual(ORIGIN_PHRASES);
      expect(await old.getSiteLook()).toEqual({ crtFilter: true, crtStrength: 150 });
      const [row] = await before.db.select({ phrases: siteSettings.bannerPhrases }).from(siteSettings);
      expect(row?.phrases).toEqual(ORIGIN_PHRASES);
    } finally {
      await before.close();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("l'accueil réservé", () => {
  it("est éteint d'origine : l'accueil complet, pour le site comme pour l'admin", async () => {
    expect(await site().getHomeTeaser()).toBe(false);
    expect(await editor.homeTeaser()).toBe(false);
  });

  it("s'allume et s'éteint depuis l'admin, sans toucher au filtre ni au bandeau ; le site suit", async () => {
    expect(await editor.saveHomeTeaser(true)).toEqual({ ok: true, teaser: true });
    expect(await site().getHomeTeaser()).toBe(true);
    expect(await editor.homeTeaser()).toBe(true);
    expect(await site().getSiteLook()).toEqual({ crtFilter: true, crtStrength: 100 });
    expect(await site().getBannerPhrases()).toEqual([...DEFAULT_BANNER_PHRASES]);
    expect(await editor.saveHomeTeaser(false)).toEqual({ ok: true, teaser: false });
    expect(await site().getHomeTeaser()).toBe(false);
  });

  it("ne change ni pour le public ni pour un compte hors de l'équipe", async () => {
    expect(await stranger.saveHomeTeaser(true)).toEqual({ ok: false, errors: { form: expect.any(String) } });
    const update = await pgError(withViewer(connection.db, { role: "anon" }, (tx) => tx.update(siteSettings).set({ homeTeaser: true })));
    expect(update.code).toBe("42501");
    expect(await site().getHomeTeaser()).toBe(false);
  });

  it("reste éteint tant que la migration manque, puis la migration le pose éteint sans toucher aux autres réglages", async () => {
    // Une base arrêtée juste avant l'accueil réservé (0025 appliquée, pas 0026), au filtre et au bandeau déjà réglés.
    const folder = mkdtempSync(join(tmpdir(), "parabole-cms-avant-accueil-"));
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    const journalFile = join(folder, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { tag: string }[] };
    journal.entries = journal.entries.filter((entry) => entry.tag < "0026");
    writeFileSync(journalFile, JSON.stringify(journal));
    const before = await freshDb({ migrationsFolder: folder });
    try {
      await before.db.execute(sql`update site_settings set crt_strength = 150, banner_phrases = array['PARABOLE']`);
      const old = createReader(before.db, { mediaBaseUrl: MEDIA_BASE });
      expect(await old.getHomeTeaser()).toBe(false);

      await before.migrate(MIGRATIONS_FOLDER);
      expect(await old.getHomeTeaser()).toBe(false);
      expect(await old.getSiteLook()).toEqual({ crtFilter: true, crtStrength: 150 });
      expect(await old.getBannerPhrases()).toEqual(["PARABOLE"]);
      const [row] = await before.db.select({ teaser: siteSettings.homeTeaser }).from(siteSettings);
      expect(row?.teaser).toBe(false);
    } finally {
      await before.close();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
