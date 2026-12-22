/**
 * Les archives dans Google Drive (cms/README.md, 9.19). Une fois l'émission diffusée et partie sur SoundCloud, son MP3
 * d'origine passe du seau R2, qui ne sert qu'à recevoir, à un dossier Drive, qui garde. La tâche planifiée
 * /api/cron/drive fait les deux temps, toujours dans cet ordre :
 *
 *   - archiverSuivante : le MP3 va du seau à Drive en flux, sous un nom lisible (« 2026-11-08 – Artiste – Titre.mp3 ») ;
 *     Drive rend sa taille et son empreinte (MD5), comparées à ce qui est parti. Égales : la copie est inscrite.
 *     Sinon la copie abîmée est retirée et l'échec noté ; elle est retentée le lendemain ;
 *   - viderSeau : pour chaque copie inscrite, le fichier est relu chez Drive (il est là, entier, pas à la corbeille),
 *     et seulement alors effacé du seau.
 *
 * Rien n'est donc effacé du seau sans une copie entière, vue deux fois. Chaque fichier Drive porte l'identifiant du son
 * (appProperties) : une copie finie dont la base n'a rien su est retrouvée, pas refaite en double.
 */
import { createHash } from "node:crypto";
import { and, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db.ts";
import { parisDay } from "../envois/calendrier.ts";
import { artist, audioFile, show, showArtist } from "../schema.ts";
import { compteDrive, DRIVE_API_URL, DRIVE_UPLOAD_URL, DriveError, garderDossier, jetonDrive, noterBlocage, type DriveApp } from "./oauth.ts";

export { compteDrive, delierDrive, DRIVE_SCOPE, driveAuthorizeUrl, DriveError, jetonDrive, relierDrive, type DriveAccount, type DriveApp } from "./oauth.ts";

/** Ce que la copie demande au site : l'appli Google, le réseau, le seau (lire, effacer), l'adresse du site. */
export type ArchiveDeps = {
  app: DriveApp;
  fetcher?: typeof fetch;
  /** Le MP3 dans le seau : son flux et sa taille exacte. */
  readAudio(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number }>;
  /** Efface le MP3 du seau ; faux si le seau ne l'a pas confirmé. */
  removeAudio(key: string): Promise<boolean>;
  /** L'adresse du site, sans « / » final : la fiche du fichier renvoie vers la page de l'émission. */
  siteUrl: string;
  now?: () => Date;
};

export type Archived = { ok: true; showId: string; url: string } | { ok: false; showId: string; error: string; stop: boolean };

/** Le nom du dossier créé dans le Drive relié. On peut le renommer ou le déplacer : le site le suit par son identifiant. */
export const DRIVE_FOLDER = "Parabole Radio – Archives des émissions";
/** L'adresse d'un dossier de Drive. */
export const driveFolderUrl = (id: string) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;

/** Une copie tentée ne l'est pas de nouveau avant six heures : ni par un passage voisin, ni par la relance de la tâche. */
const RETRY_MS = 6 * 3600_000;
/** La durée supposée d'une émission sans durée : deux heures, comme pour SoundCloud. */
const DEFAULT_LENGTH = 7200;
/** Une émission sans date de diffusion attend 30 jours après SoundCloud : l'équipe peut encore devoir la charger à l'antenne. */
const UNDATED_DAYS = 30;

const instant = (date: Date) => sql`${date.toISOString()}::timestamptz`;

/** Un son à archiver : celui d'une émission partie sur SoundCloud, et déjà diffusée. */
const archivable = (now: Date) =>
  and(
    eq(audioFile.role, "main"),
    eq(audioFile.status, "sent"),
    isNull(audioFile.archivedAt),
    sql`coalesce(${show.broadcastAt} + make_interval(secs => coalesce(${show.durationSeconds}, ${DEFAULT_LENGTH})), ${audioFile.sentAt} + make_interval(days => ${UNDATED_DAYS})) <= ${instant(now)}`,
  );

const notTriedLately = (now: Date) => or(isNull(audioFile.driveTriedAt), lt(audioFile.driveTriedAt, new Date(now.getTime() - RETRY_MS)));

/** Reste-t-il une copie à tenter dans ce passage ? */
export async function resteAArchiver(db: Db, now = new Date()): Promise<boolean> {
  const rows = await db.select({ id: audioFile.id }).from(audioFile).innerJoin(show, eq(show.id, audioFile.showId)).where(and(archivable(now), notTriedLately(now))).limit(1);
  return rows.length > 0;
}

/** Où en sont les archives, pour l'accueil : les copies faites, celles à faire, et parmi elles celles qui ont échoué. */
export async function etatArchives(db: Db, now = new Date()): Promise<{ archived: number; waiting: number; failed: number }> {
  const [done] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(audioFile).where(isNotNull(audioFile.archivedAt));
  const [left] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number), failed: sql<number>`count(${audioFile.driveError})`.mapWith(Number) })
    .from(audioFile)
    .innerJoin(show, eq(show.id, audioFile.showId))
    .where(archivable(now));
  return { archived: done?.n ?? 0, waiting: left?.n ?? 0, failed: left?.failed ?? 0 };
}

/** Le nom du fichier dans Drive : la date de diffusion d'abord (l'ordre du dossier), les artistes, le titre. */
export function nomArchive({ title, artists, broadcastAt }: { title: string; artists: string[]; broadcastAt: Date | null }): string {
  const tidy = (text: string) => text.replace(/[\u0000-\u001f/\\]+/g, " ").replace(/\s+/g, " ").trim();
  const parts = [broadcastAt ? parisDay(broadcastAt) : "Sans date", tidy(artists.join(" & ")), tidy(title)].filter(Boolean);
  return `${parts.join(" – ").slice(0, 200).trim()}.mp3`;
}

/** Laisse passer un flux en comptant ses octets et en calculant son empreinte. */
function measure(body: ReadableStream<Uint8Array>): { stream: ReadableStream<Uint8Array>; result(): { size: number; md5: string } } {
  const hash = createHash("md5");
  let size = 0;
  const stream = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        hash.update(chunk);
        size += chunk.byteLength;
        controller.enqueue(chunk);
      },
    }),
  );
  return { stream, result: () => ({ size, md5: hash.digest("hex") }) };
}

type DriveFile = { id?: string; size?: string; md5Checksum?: string; webViewLink?: string; trashed?: boolean };
const FILE_FIELDS = "id,size,md5Checksum,webViewLink,trashed";

/** Pourquoi Drive refuse, en mots pour l'équipe. */
async function refusal(answer: Response): Promise<DriveError> {
  const body = (await answer.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } };
  const reason = body.error?.errors?.[0]?.reason;
  if (reason === "storageQuotaExceeded") return new DriveError("Le Google Drive est plein : fais de la place, ou relie un autre compte. Les MP3 restent dans R2 en attendant.", { stop: true });
  if (answer.status === 401) return new DriveError("Google Drive refuse l'accès : un admin relie le compte de nouveau depuis l'accueil.", { stop: true });
  if (reason === "accessNotConfigured") return new DriveError("L'API Google Drive n'est pas activée dans le projet Google Cloud du site.", { stop: true });
  if (answer.status === 429 || answer.status >= 500 || reason === "rateLimitExceeded" || reason === "userRateLimitExceeded") return new DriveError(`Google Drive ne répond pas pour l'instant (${answer.status}) : la copie sera retentée demain.`);
  return new DriveError(`Google Drive refuse la copie (${answer.status})${body.error?.message ? ` : ${body.error.message}` : ""}.`);
}

/** Drive, avec un jeton valable. */
async function client(db: Db, deps: ArchiveDeps) {
  const fetcher = deps.fetcher ?? fetch;
  const token = await jetonDrive(db, deps.app, { fetcher, now: deps.now?.() ?? new Date() });
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` };
  const call = (url: string, init: RequestInit = {}) => fetcher(url, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } });
  return {
    call,
    /** Un fichier ; null s'il n'existe plus, ou s'il est à la corbeille. */
    async file(id: string): Promise<DriveFile | null> {
      const answer = await call(`${DRIVE_API_URL}/files/${encodeURIComponent(id)}?fields=${FILE_FIELDS}`);
      if (answer.status === 404) return null;
      if (!answer.ok) throw await refusal(answer);
      const found = (await answer.json()) as DriveFile;
      return found.trashed ? null : found;
    },
  };
}
type Drive = Awaited<ReturnType<typeof client>>;

/** Le dossier des archives : celui déjà retenu s'il est toujours là, sinon un nouveau. */
async function folder(db: Db, drive: Drive): Promise<string> {
  const known = (await compteDrive(db))?.folderId;
  if (known && (await drive.file(known))) return known;
  const answer = await drive.call(`${DRIVE_API_URL}/files?fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ name: DRIVE_FOLDER, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!answer.ok) throw await refusal(answer);
  const { id } = (await answer.json()) as DriveFile;
  if (!id) throw new DriveError("Google Drive n'a pas créé le dossier des archives.");
  await garderDossier(db, id);
  return id;
}

/** La copie déjà faite de ce son, si un passage précédent s'est arrêté avant de l'inscrire. */
async function already(drive: Drive, fileId: string): Promise<DriveFile | null> {
  const query = `appProperties has { key='paraboleSon' and value='${fileId}' } and trashed = false`;
  const answer = await drive.call(`${DRIVE_API_URL}/files?${new URLSearchParams({ q: query, fields: `files(${FILE_FIELDS})`, pageSize: "1" })}`);
  if (!answer.ok) throw await refusal(answer);
  return ((await answer.json()) as { files?: DriveFile[] }).files?.[0] ?? null;
}

const same = (file: DriveFile, sent: { size: number; md5: string }) => Number(file.size) === sent.size && file.md5Checksum === sent.md5;

/** Envoie le MP3 dans le dossier, en un seul flux, et rend le fichier relu chez Drive, égal à ce qui est parti. */
async function upload(drive: Drive, deps: ArchiveDeps, key: string, metadata: Record<string, unknown>): Promise<DriveFile> {
  const audio = await deps.readAudio(key);
  const started = await drive.call(`${DRIVE_UPLOAD_URL}/files?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "audio/mpeg", "X-Upload-Content-Length": String(audio.size) },
    body: JSON.stringify(metadata),
  });
  const session = started.headers.get("location");
  if (!started.ok || !session) {
    await audio.body.cancel().catch(() => {});
    throw started.ok ? new DriveError("Google Drive n'a pas ouvert l'envoi : la copie sera retentée demain.") : await refusal(started);
  }
  const sound = measure(audio.body);
  let answer: Response;
  try {
    answer = await drive.call(session, { method: "PUT", headers: { "Content-Type": "audio/mpeg", "Content-Length": String(audio.size) }, body: sound.stream, duplex: "half" } as RequestInit);
  } catch (failure) {
    throw new DriveError(`La connexion à Google Drive a coupé pendant la copie${failure instanceof Error && failure.message ? ` (${failure.message})` : ""} : elle sera retentée demain.`);
  }
  if (!answer.ok) throw await refusal(answer);
  const { id } = (await answer.json().catch(() => ({}))) as DriveFile;
  const copy = id ? await drive.file(id) : null;
  if (!id || !copy) throw new DriveError("Google Drive a pris le son sans rendre son fichier : la copie sera retentée demain.");
  const sent = sound.result();
  if (sent.size !== audio.size || !same(copy, sent)) {
    // Une copie abîmée, faite à l'instant par le site : elle ne sert à rien.
    await drive.call(`${DRIVE_API_URL}/files/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    throw new DriveError("La copie dans Google Drive ne correspond pas au MP3 : elle est retirée, et sera retentée demain. L'original est toujours dans R2.");
  }
  return copy;
}

/**
 * Copie dans Drive le son suivant, de la plus ancienne diffusion à la plus récente. Rend l'émission et l'adresse de la
 * copie, ou la raison de l'échec, déjà notée ; null s'il n'y a plus rien à copier. Ne touche pas au seau.
 */
export async function archiverSuivante(db: Db, deps: ArchiveDeps): Promise<Archived | null> {
  const now = deps.now?.() ?? new Date();
  const [next] = await db
    .select({ fileId: audioFile.id, key: audioFile.key, showId: show.id, slug: show.slug, title: show.title, broadcastAt: show.broadcastAt })
    .from(audioFile)
    .innerJoin(show, eq(show.id, audioFile.showId))
    .where(and(archivable(now), notTriedLately(now)))
    .orderBy(sql`${show.broadcastAt} asc nulls last`, audioFile.sentAt)
    .limit(1);
  if (!next) return null;
  // Réservé d'abord : deux passages en même temps ne font pas deux copies.
  const [taken] = await db
    .update(audioFile)
    .set({ driveTriedAt: now, driveError: null })
    .where(and(eq(audioFile.id, next.fileId), isNull(audioFile.archivedAt), notTriedLately(now)))
    .returning({ id: audioFile.id });
  if (!taken) return null;
  try {
    const drive = await client(db, deps);
    let copy = await already(drive, next.fileId);
    if (copy) {
      const bucket = measure((await deps.readAudio(next.key)).body);
      await bucket.stream.pipeTo(new WritableStream());
      if (!same(copy, bucket.result())) copy = null;
    }
    if (!copy) {
      const artists = await db.select({ name: artist.name }).from(showArtist).innerJoin(artist, eq(artist.id, showArtist.artistId)).where(eq(showArtist.showId, next.showId)).orderBy(showArtist.position);
      copy = await upload(drive, deps, next.key, {
        name: nomArchive({ title: next.title, artists: artists.map((one) => one.name), broadcastAt: next.broadcastAt }),
        parents: [await folder(db, drive)],
        description: `${deps.siteUrl}/emissions/${next.slug}`,
        appProperties: { paraboleSon: next.fileId },
      });
    }
    const url = copy.webViewLink ?? `https://drive.google.com/file/d/${copy.id}/view`;
    await db.update(audioFile).set({ driveId: copy.id!, driveUrl: url, archivedAt: now, driveError: null }).where(eq(audioFile.id, next.fileId));
    await noterBlocage(db, null);
    return { ok: true, showId: next.showId, url };
  } catch (failure) {
    const stop = failure instanceof DriveError && failure.stop;
    const error = (failure instanceof DriveError ? failure.message : `La copie vers Google Drive a échoué : ${failure instanceof Error ? failure.message : String(failure)}`).slice(0, 500);
    // Un blocage général se dit une fois, sur le compte ; le son, lui, n'y est pour rien et repartira au prochain passage.
    if (stop) {
      await db.update(audioFile).set({ driveTriedAt: null }).where(eq(audioFile.id, next.fileId));
      await noterBlocage(db, error);
    } else await db.update(audioFile).set({ driveError: error }).where(eq(audioFile.id, next.fileId));
    return { ok: false, showId: next.showId, error, stop };
  }
}

/**
 * Efface du seau les sons dont la copie est dans Drive, relue juste avant. Une copie disparue, ou mise à la corbeille,
 * n'efface rien : le son redevient à archiver. Rend le nombre de fichiers effacés.
 */
export async function viderSeau(db: Db, deps: ArchiveDeps, limit = 50): Promise<number> {
  const rows = await db
    .select({ id: audioFile.id, key: audioFile.key, driveId: audioFile.driveId, sizeBytes: audioFile.sizeBytes })
    .from(audioFile)
    .where(and(isNotNull(audioFile.archivedAt), isNull(audioFile.bucketClearedAt)))
    .orderBy(audioFile.archivedAt)
    .limit(limit);
  if (!rows.length) return 0;
  const drive = await client(db, deps);
  let cleared = 0;
  for (const row of rows) {
    const copy = await drive.file(row.driveId!);
    if (!copy || (row.sizeBytes !== null && Number(copy.size) !== row.sizeBytes)) {
      await db.update(audioFile).set({ driveId: null, driveUrl: null, archivedAt: null, driveTriedAt: null, driveError: "La copie n'est plus dans Google Drive : elle sera refaite." }).where(eq(audioFile.id, row.id));
      continue;
    }
    if (!(await deps.removeAudio(row.key))) continue;
    await db.update(audioFile).set({ bucketClearedAt: deps.now?.() ?? new Date() }).where(eq(audioFile.id, row.id));
    cleared++;
  }
  return cleared;
}
