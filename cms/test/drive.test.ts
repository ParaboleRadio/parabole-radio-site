/**
 * Les archives dans Google Drive (cms/README.md, 9.19), sans Google : un faux Drive et un faux seau, en mémoire. Le
 * compte relié (droit refusé, jeton renouvelé), les sons à archiver, la copie vérifiée puis le seau vidé, et surtout
 * tout ce qui ne doit rien effacer : copie abîmée, connexion coupée, Drive plein, copie mise à la corbeille.
 */
import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Connection, Db } from "../src/db.ts";
import { archiverSuivante, compteDrive, delierDrive, DRIVE_SCOPE, driveAuthorizeUrl, DriveError, etatArchives, jetonDrive, nomArchive, relierDrive, resteAArchiver, viderSeau, type ArchiveDeps, type DriveApp } from "../src/drive/index.ts";
import { artist, audioFile, show, showArtist } from "../src/schema.ts";
import { freshDb } from "./helpers.ts";

const APP: DriveApp = { clientId: "appli", clientSecret: "secret", redirectUri: "https://parabole.test/admin/drive/retour" };
const NOW = new Date("2026-11-10T08:00:00Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * 3600_000);
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const bytes = (text: string) => new TextEncoder().encode(text);

type Stored = { id: string; name: string; folder: boolean; content: Uint8Array; trashed: boolean; parents: string[]; description?: string; appProperties: Record<string, string> };

/** Google en mémoire : ses jetons, ses fichiers, et les pannes que les tests lui demandent. */
class FakeGoogle {
  files = new Map<string, Stored>();
  calls: string[] = [];
  refreshes = 0;
  scope = DRIVE_SCOPE;
  email = "archives@parabole.test";
  /** Abîme les octets reçus, coupe pendant l'envoi, ou refuse d'en ouvrir un. */
  fault: "none" | "corrupt" | "cut" | "full" | "revoked" = "none";
  private sessions = new Map<string, Record<string, unknown>>();

  fetcher = (async (input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    this.calls.push(`${method} ${url.pathname}`);
    if (url.href === "https://oauth2.googleapis.com/token") {
      const form = new URLSearchParams(String(init.body));
      if (form.get("grant_type") === "authorization_code") return json({ access_token: "acces-0", refresh_token: "renouv", expires_in: 3600, scope: this.scope });
      if (this.fault === "revoked") return json({ error: "invalid_grant" }, 400);
      return json({ access_token: `acces-${++this.refreshes}`, expires_in: 3600 });
    }
    if (!/^Bearer acces-/.test(new Headers(init.headers).get("Authorization") ?? "")) return json({}, 401);
    if (url.pathname === "/drive/v3/about") return json({ user: { emailAddress: this.email } });
    if (url.pathname === "/upload/drive/v3/files" && method === "POST") {
      if (this.fault === "full") return json({ error: { code: 403, message: "The user's Drive storage quota has been exceeded.", errors: [{ reason: "storageQuotaExceeded" }] } }, 403);
      const session = randomUUID();
      this.sessions.set(session, JSON.parse(String(init.body)) as Record<string, unknown>);
      return new Response(null, { status: 200, headers: { Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${session}` } });
    }
    if (url.pathname === "/upload/drive/v3/files" && method === "PUT") {
      if (this.fault === "cut") throw new Error("socket hang up");
      const content = new Uint8Array(await new Response(init.body as ConstructorParameters<typeof Response>[0]).arrayBuffer());
      if (this.fault === "corrupt") content[0] = content[0]! ^ 0xff;
      return json({ id: this.add(this.sessions.get(url.searchParams.get("upload_id")!)!, content) });
    }
    if (url.pathname === "/drive/v3/files" && method === "POST") return json({ id: this.add(JSON.parse(String(init.body)) as Record<string, unknown>, new Uint8Array()) });
    if (url.pathname === "/drive/v3/files") {
      const id = /value='([^']+)'/.exec(url.searchParams.get("q")!)?.[1];
      return json({ files: [...this.files.values()].filter((file) => !file.trashed && file.appProperties.paraboleSon === id).map((file) => this.view(file)) });
    }
    const file = this.files.get(url.pathname.split("/").pop()!);
    if (!file) return json({ error: { message: "File not found" } }, 404);
    if (method === "DELETE") {
      this.files.delete(file.id);
      return new Response(null, { status: 204 });
    }
    return json(this.view(file));
  }) as typeof fetch;

  private add(metadata: Record<string, unknown>, content: Uint8Array): string {
    const id = `drive-${this.files.size + 1}-${randomUUID().slice(0, 4)}`;
    this.files.set(id, { parents: [], appProperties: {}, ...(metadata as { name: string }), id, folder: Boolean(metadata.mimeType), content, trashed: false });
    return id;
  }
  private view(file: Stored) {
    return { id: file.id, size: String(file.content.byteLength), md5Checksum: createHash("md5").update(file.content).digest("hex"), webViewLink: `https://drive.google.com/file/d/${file.id}/view`, trashed: file.trashed };
  }
  get sounds() {
    return [...this.files.values()].filter((file) => !file.folder);
  }
  get folders() {
    return [...this.files.values()].filter((file) => file.folder);
  }
}

describe("les archives dans Google Drive", () => {
  let connection: Connection;
  let db: Db;
  let google: FakeGoogle;
  let bucket: Map<string, Uint8Array>;
  let bucketRefuses = false;

  const deps = (now = NOW): ArchiveDeps => ({
    app: APP,
    fetcher: google.fetcher,
    readAudio: async (key) => {
      const content = bucket.get(key);
      if (!content) throw new Error("le seau ne rend pas le son (404)");
      return { body: new Response(content.slice()).body as ReadableStream<Uint8Array>, size: content.byteLength };
    },
    removeAudio: async (key) => !bucketRefuses && (bucket.delete(key), true),
    siteUrl: "https://parabole.test",
    now: () => now,
  });
  const link = () => relierDrive(db, APP, { code: "code", verifier: "verif", memberId: null, fetcher: google.fetcher, now: NOW });

  async function episode(values: Partial<typeof show.$inferInsert> = {}, file: Partial<typeof audioFile.$inferInsert> = {}) {
    const [row] = await db
      .insert(show)
      .values({ slug: `emission-${randomUUID().slice(0, 8)}`, title: "Nuit club", type: "dj_set", broadcastAt: new Date("2026-11-08T19:00:00Z"), durationSeconds: 7200, ...values })
      .returning({ id: show.id, slug: show.slug });
    const key = `audio/2026/11/${randomUUID()}.mp3`;
    const content = bytes(`MP3 ${key}`);
    const [sound] = await db
      .insert(audioFile)
      .values({ showId: row!.id, role: "main", key, fileName: "set.mp3", mimeType: "audio/mpeg", sizeBytes: content.byteLength, status: "sent", sentAt: new Date("2026-11-09T06:30:00Z"), ...file })
      .returning({ id: audioFile.id });
    bucket.set(key, content);
    return { showId: row!.id, slug: row!.slug, fileId: sound!.id, key, content };
  }
  const stateOf = async (id: string) => (await db.select().from(audioFile).where(eq(audioFile.id, id)))[0]!;

  beforeAll(async () => {
    connection = await freshDb();
    db = connection.db;
  });
  afterAll(() => connection?.close());
  beforeEach(async () => {
    google = new FakeGoogle();
    bucket = new Map();
    bucketRefuses = false;
    await db.delete(show);
    await delierDrive(db);
  });

  it("demande le seul droit drive.file, et un jeton qui dure", () => {
    const url = new URL(driveAuthorizeUrl(APP, { challenge: "defi", state: "etat" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ scope: DRIVE_SCOPE, access_type: "offline", prompt: "select_account consent", code_challenge: "defi", code_challenge_method: "S256", state: "etat", redirect_uri: APP.redirectUri });
  });

  it("relie le compte, renouvelle son jeton, et refuse un compte sans le droit d'écrire", async () => {
    await expect(jetonDrive(db, APP, { fetcher: google.fetcher, now: NOW })).rejects.toMatchObject({ name: "DriveError", stop: true });
    google.scope = "openid";
    await expect(link()).rejects.toThrow(DriveError);
    expect(await compteDrive(db)).toBeNull();
    google.scope = DRIVE_SCOPE;
    expect(await link()).toEqual({ email: "archives@parabole.test" });
    expect(await compteDrive(db)).toEqual({ email: "archives@parabole.test", folderId: null, error: null, linkedAt: NOW });
    expect(await jetonDrive(db, APP, { fetcher: google.fetcher, now: later(0.5) })).toBe("acces-0");
    // Google ne rend pas de nouveau jeton de renouvellement : l'ancien ressert.
    expect(await jetonDrive(db, APP, { fetcher: google.fetcher, now: later(2) })).toBe("acces-1");
    expect(await jetonDrive(db, APP, { fetcher: google.fetcher, now: later(4) })).toBe("acces-2");
  });

  it("copie dans Drive sous un nom lisible, puis seulement efface du seau", async () => {
    await link();
    const one = await episode({ title: "Nuit / club" });
    const [first] = await db.insert(artist).values({ slug: `a-${randomUUID().slice(0, 6)}`, name: "Awa" }).returning({ id: artist.id });
    await db.insert(showArtist).values({ showId: one.showId, artistId: first!.id, position: 0 });

    expect(await archiverSuivante(db, deps())).toMatchObject({ ok: true, showId: one.showId });
    const [sound] = google.sounds;
    expect(sound).toMatchObject({ name: "2026-11-08 – Awa – Nuit club.mp3", parents: [google.folders[0]!.id], description: `https://parabole.test/emissions/${one.slug}`, appProperties: { paraboleSon: one.fileId } });
    expect(sound!.content).toEqual(one.content);
    // Copié, inscrit, mais toujours dans le seau.
    expect(bucket.has(one.key)).toBe(true);
    expect(await stateOf(one.fileId)).toMatchObject({ driveId: sound!.id, archivedAt: NOW, bucketClearedAt: null, driveError: null, status: "sent" });

    expect(await viderSeau(db, deps())).toBe(1);
    expect(bucket.has(one.key)).toBe(false);
    expect((await stateOf(one.fileId)).bucketClearedAt).toEqual(NOW);
    expect(await archiverSuivante(db, deps(later(48)))).toBeNull();
    expect(await viderSeau(db, deps())).toBe(0);
    expect(await etatArchives(db, NOW)).toEqual({ archived: 1, waiting: 0, failed: 0 });

    // La suivante va dans le même dossier ; un dossier mis à la corbeille est refait.
    await episode();
    await archiverSuivante(db, deps());
    expect(google.folders).toHaveLength(1);
    google.folders[0]!.trashed = true;
    await episode();
    await archiverSuivante(db, deps());
    expect(google.folders).toHaveLength(2);
  });

  it("attend SoundCloud et la fin de la diffusion ; sans date, 30 jours", async () => {
    await link();
    await episode({}, { status: "approved" });
    await episode({}, { status: "failed" });
    await episode({ broadcastAt: new Date("2026-11-10T07:00:00Z") });
    await episode({ broadcastAt: null });
    expect(await resteAArchiver(db, NOW)).toBe(false);
    expect(await archiverSuivante(db, deps())).toBeNull();
    expect(google.sounds).toHaveLength(0);
    expect(await etatArchives(db, later(1))).toMatchObject({ waiting: 1 });
    expect(await etatArchives(db, later(24 * 31))).toMatchObject({ waiting: 2 });
  });

  it("garde l'original quand la copie arrive abîmée ou que la connexion coupe, et réessaie le lendemain", async () => {
    await link();
    const one = await episode();
    for (const [fault, message, hours] of [["corrupt", /ne correspond pas/, 0], ["cut", /coupé/, 24]] as const) {
      google.fault = fault;
      expect(await archiverSuivante(db, deps(later(hours)))).toMatchObject({ ok: false, stop: false, error: expect.stringMatching(message) });
      expect(google.sounds).toHaveLength(0);
      expect(await viderSeau(db, deps(later(hours)))).toBe(0);
      expect(bucket.has(one.key)).toBe(true);
      expect(await stateOf(one.fileId)).toMatchObject({ archivedAt: null, driveError: expect.stringMatching(message) });
      // Pas de nouvel essai dans la foulée : la relance de la tâche tournerait sur lui.
      expect(await resteAArchiver(db, later(hours + 1))).toBe(false);
    }
    expect(await etatArchives(db, later(25))).toEqual({ archived: 0, waiting: 1, failed: 1 });
    google.fault = "none";
    expect(await archiverSuivante(db, deps(later(48)))).toMatchObject({ ok: true });
    expect((await stateOf(one.fileId)).driveError).toBeNull();
  });

  it("s'arrête et le dit quand Drive est plein ou délié, sans accuser le son", async () => {
    await link();
    const one = await episode();
    google.fault = "full";
    expect(await archiverSuivante(db, deps())).toMatchObject({ ok: false, stop: true, error: expect.stringMatching(/plein/) });
    expect((await compteDrive(db))!.error).toMatch(/plein/);
    google.fault = "revoked";
    expect(await archiverSuivante(db, deps(later(3)))).toMatchObject({ ok: false, stop: true, error: expect.stringMatching(/relie de nouveau/) });
    expect(await stateOf(one.fileId)).toMatchObject({ archivedAt: null, driveError: null, driveTriedAt: null });
    expect(bucket.has(one.key)).toBe(true);
    // Réglé : la suite repart tout de suite, et l'alerte s'en va.
    google.fault = "none";
    expect(await archiverSuivante(db, deps(later(3)))).toMatchObject({ ok: true });
    expect((await compteDrive(db))!.error).toBeNull();
  });

  it("n'efface pas du seau un son dont la copie a disparu de Drive : elle est refaite", async () => {
    await link();
    const one = await episode();
    await archiverSuivante(db, deps());
    google.sounds[0]!.trashed = true;
    expect(await viderSeau(db, deps())).toBe(0);
    expect(bucket.has(one.key)).toBe(true);
    expect(await stateOf(one.fileId)).toMatchObject({ archivedAt: null, driveId: null, bucketClearedAt: null });
    expect(await archiverSuivante(db, deps())).toMatchObject({ ok: true });
    expect(await viderSeau(db, deps())).toBe(1);
  });

  it("n'inscrit pas l'effacement que le seau a refusé, et le retente", async () => {
    await link();
    const one = await episode();
    await archiverSuivante(db, deps());
    bucketRefuses = true;
    expect(await viderSeau(db, deps())).toBe(0);
    expect((await stateOf(one.fileId)).bucketClearedAt).toBeNull();
    bucketRefuses = false;
    expect(await viderSeau(db, deps())).toBe(1);
  });

  it("retrouve une copie finie mais jamais inscrite, sans la doubler ; ne la prend pas si elle diffère", async () => {
    await link();
    const one = await episode();
    await archiverSuivante(db, deps());
    const lost = { driveId: null, driveUrl: null, archivedAt: null, driveTriedAt: null };
    await db.update(audioFile).set(lost).where(eq(audioFile.id, one.fileId));
    expect(await archiverSuivante(db, deps())).toMatchObject({ ok: true });
    expect(google.sounds).toHaveLength(1);
    await db.update(audioFile).set(lost).where(eq(audioFile.id, one.fileId));
    google.sounds[0]!.content = bytes("autre chose");
    expect(await archiverSuivante(db, deps())).toMatchObject({ ok: true });
    expect(google.sounds).toHaveLength(2);
    expect((await stateOf(one.fileId)).driveId).toBe(google.sounds[1]!.id);
  });

  it("ne copie qu'une fois quand deux passages se croisent", async () => {
    await link();
    await episode();
    const results = await Promise.all([archiverSuivante(db, deps()), archiverSuivante(db, deps())]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(google.sounds).toHaveLength(1);
  });

  it("garde le dossier pour le même compte relié de nouveau, l'oublie pour un autre", async () => {
    await link();
    await episode();
    await archiverSuivante(db, deps());
    const { folderId } = (await compteDrive(db))!;
    expect(folderId).toBeTruthy();
    await link();
    expect((await compteDrive(db))!.folderId).toBe(folderId);
    google.email = "autre@parabole.test";
    await link();
    expect((await compteDrive(db))!.folderId).toBeNull();
  });

  it("nomme une émission sans date ni artiste", () => {
    expect(nomArchive({ title: "  Sans\nfin ", artists: [], broadcastAt: null })).toBe("Sans date – Sans fin.mp3");
    // Minuit et demi à Paris : le jour de Paris, pas celui de Londres.
    expect(nomArchive({ title: "T", artists: ["A", "B/C"], broadcastAt: new Date("2026-11-08T23:30:00Z") })).toBe("2026-11-09 – A & B C – T.mp3");
  });
});
