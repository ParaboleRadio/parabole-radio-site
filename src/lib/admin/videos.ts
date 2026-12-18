/**
 * Les vidéos de fond et le film de la page À propos, côté serveur (cms/README.md, 9.7 et 9.10), dans le seau Cloudflare
 * R2 de src/lib/r2.ts. La sortie de R2 est gratuite, alors que Vercel Blob, où ils allaient avant, compte au mois ce que
 * chaque visiteur télécharge (10 Go en Hobby, puis coupé).
 *
 * Une vidéo ne passe jamais par une fonction Vercel (4,5 Mo au plus par requête) : le navigateur la dépose lui-même,
 * à une adresse que le serveur signe pour une seule clé, un seul type, au nom tiré ici. Le serveur vérifie ensuite
 * qu'elle est bien arrivée (type et poids) avant de l'inscrire. Ce qu'on inscrit dans la base est son adresse dans le
 * site, /fichiers/<clé> : la route src/pages/fichiers/[...key].ts renvoie de là vers une lecture signée du seau. Rien
 * ne dépend donc du compte Cloudflare : changer de seau, c'est changer les réglages R2_… et y recopier les fichiers.
 *
 * Les fichiers encore sur Vercel Blob restent lisibles et s'effacent comme avant ; « Déplacer sur R2 », dans Vidéos de
 * fond, les recopie dans le seau (moveFromBlob). Seuls nos dossiers (fond/, a-propos/) sont acceptés et effacés :
 * jamais un clip livré avec le site (public/), jamais une adresse d'ailleurs.
 */
import type { Admin } from "@parabole/cms";
import { headFile, MEDIA_KEY, putStream, r2Ready, removeFiles as removeKeys, uploadUrl } from "../r2";
import * as blob from "./blob";

/** Les dossiers : les vidéos de fond, et le film de la page À propos. */
export type MediaFolder = "fond" | "a-propos";

/** Chaque visiteur télécharge les vidéos : 40 Mo au plus, quatre fois le plus lourd des clips d'origine. */
export const MAX_VIDEO_BYTES = 40_000_000;
/** Le film de À propos ne part qu'au clic d'un visiteur : 100 Mo au plus. */
export const MAX_FILM_BYTES = 100_000_000;
const MAX_POSTER_BYTES = 2_000_000;

/** Les types acceptés, et l'extension du fichier dans le seau. */
const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm" };
const POSTER_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/webp": "webp" };
export const POSTER_TYPE_LIST = Object.keys(POSTER_TYPES);

/** L'adresse d'un fichier du seau, dans le site. */
const PREFIX = "/fichiers/";
export const pathOf = (key: string) => PREFIX + key;

/** La clé dans le seau d'un de nos fichiers (sous `folder`, s'il est donné), d'après son adresse ; sinon null. */
export function keyOf(url: string, folder?: MediaFolder): string | null {
  if (!url.startsWith(PREFIX)) return null;
  const key = url.slice(PREFIX.length);
  return MEDIA_KEY.test(key) && (!folder || key.startsWith(`${folder}/`)) ? key : null;
}

/** Un fichier livré avec le site (public/) : ni dans le seau, ni sur Vercel Blob. */
export const shippedWithSite = (url: string) => url.startsWith("/") && !url.startsWith(PREFIX);

/** L'envoi est branché : le seau R2 (ses réglages sont ceux des envois des résidents). */
export const videosReady = r2Ready;

/** Le poids maximal d'un fichier : une image d'attente, une vidéo de fond, ou le film. */
const maximumOf = (kind: "video" | "poster", folder: MediaFolder) => (kind === "poster" ? MAX_POSTER_BYTES : folder === "a-propos" ? MAX_FILM_BYTES : MAX_VIDEO_BYTES);

/**
 * L'adresse d'envoi d'un fichier : la vidéo d'un clip (ou du film de À propos, `folder`) ou son image d'attente. Rend
 * l'adresse à inscrire ensuite (`path`) et celle où déposer le fichier (`url`, PUT avec ce Content-Type), ou la raison
 * du refus.
 */
export async function uploadTicket(
  kind: "video" | "poster",
  type: string,
  size: number,
  folder: MediaFolder = "fond",
): Promise<{ path: string; url: string } | { error: string }> {
  const extension = (kind === "video" ? VIDEO_TYPES : POSTER_TYPES)[type];
  if (!extension) return { error: kind === "video" ? "Une vidéo MP4 ou WebM seulement." : "L'image d'attente doit être un JPEG ou un WebP." };
  const maximum = maximumOf(kind, folder);
  if (!(size > 0) || size > maximum) return { error: kind === "video" ? `La vidéo dépasse ${maximum / 1_000_000} Mo.` : "L'image d'attente est trop lourde." };
  const key = `${folder}/${crypto.randomUUID()}.${extension}`;
  return { path: pathOf(key), url: await uploadUrl(key, type) };
}

/**
 * Le fichier est bien arrivé dans le seau, avec l'un de ces types et sans dépasser son poids maximal : sa taille réelle,
 * ou null. L'adresse signée ne limite pas le poids : c'est ici qu'il est vérifié.
 */
export async function uploaded(url: string, types: string[]): Promise<{ size: number } | null> {
  const key = keyOf(url);
  if (!key) return null;
  const found = await headFile(key);
  if (!found || !types.includes(found.type)) return null;
  const folder: MediaFolder = key.startsWith("a-propos/") ? "a-propos" : "fond";
  return found.size <= maximumOf(found.type in VIDEO_TYPES ? "video" : "poster", folder) ? { size: found.size } : null;
}

/**
 * Efface des fichiers devenus inutiles (du seul dossier `folder`, s'il est donné), dans le seau ou encore sur Vercel
 * Blob. Les autres adresses sont laissées ; un échec n'empêche rien.
 */
export async function removeFiles(urls: (string | null | undefined)[], folder?: MediaFolder): Promise<void> {
  const list = urls.filter((url): url is string => typeof url === "string");
  await Promise.all([removeKeys(list.map((url) => keyOf(url, folder))), blob.removeFiles(list, folder)]);
}

/** Recopie dans le seau un fichier encore sur Vercel Blob. Rend sa nouvelle adresse, ou null : rien n'a changé. */
async function copyFromBlob(url: string, folder: MediaFolder): Promise<string | null> {
  if (!blob.onBlob(url, folder)) return null;
  const answer = await fetch(url);
  const type = (answer.headers.get("content-type") ?? "").split(";")[0]!.trim();
  const extension = VIDEO_TYPES[type] ?? POSTER_TYPES[type];
  const length = Number(answer.headers.get("content-length"));
  if (!answer.ok || !answer.body || !extension || !(length > 0)) {
    await answer.body?.cancel();
    console.error("Vercel Blob : fichier illisible, laissé en place", url, answer.status, type);
    return null;
  }
  const key = `${folder}/${crypto.randomUUID()}.${extension}`;
  return (await putStream(key, type, answer.body, length)) ? pathOf(key) : null;
}

/** Les fichiers encore sur Vercel Blob : ceux des vidéos de fond, et ceux du film. */
export async function filesOnBlob(admin: Admin): Promise<number> {
  const [clips, about] = await Promise.all([admin.listClips(), admin.about()]);
  return [
    ...clips.flatMap((clip) => [clip.videoUrl, clip.posterUrl].map((url) => url && blob.onBlob(url, "fond"))),
    ...[about?.film?.videoUrl, about?.film?.posterUrl].map((url) => url && blob.onBlob(url, "a-propos")),
  ].filter(Boolean).length;
}

/** Le fichier d'un clip, tel que l'admin l'inscrit. */
type ClipFile = Parameters<Admin["replaceClipFile"]>[1];

/**
 * Recopie dans le seau la vidéo et l'image d'attente qui sont encore sur Vercel Blob. Les deux passent, ou rien ne
 * change : les copies déjà faites sont alors effacées. Rend les nouvelles adresses (les autres gardées), ou null.
 */
async function copyPair(videoUrl: string, posterUrl: string | null, folder: MediaFolder): Promise<{ videoUrl: string; posterUrl: string | null } | null> {
  const copies: string[] = [];
  const copy = async (url: string) => {
    if (!blob.onBlob(url, folder)) return url;
    const copied = await copyFromBlob(url, folder);
    if (copied) copies.push(copied);
    return copied;
  };
  const video = await copy(videoUrl);
  const poster = video && posterUrl ? await copy(posterUrl) : posterUrl;
  if (video && (!posterUrl || poster)) return { videoUrl: video, posterUrl: poster };
  await removeKeys(copies.map((url) => keyOf(url)));
  return null;
}

/** La vidéo ou son image d'attente sont-elles encore sur Vercel Blob ? */
const stillOnBlob = (videoUrl: string, posterUrl: string | null, folder: MediaFolder) =>
  [videoUrl, posterUrl].filter((url): url is string => Boolean(url) && blob.onBlob(url!, folder)).length;

/**
 * Déplace sur R2 les fichiers encore sur Vercel Blob, un clip après l'autre, puis le film : chacun est recopié, sa
 * nouvelle adresse inscrite, et l'ancien fichier effacé de Blob seulement ensuite. Un fichier qui ne passe pas reste
 * où il est, toujours lisible. S'arrête avant le temps permis à une fonction (`budgetMs`) : on relance pour la suite.
 * Rend le nombre de fichiers déplacés, et ceux qui restent sur Blob.
 */
export async function moveFromBlob(admin: Admin, budgetMs = 200_000): Promise<{ moved: number; left: number }> {
  const deadline = Date.now() + budgetMs;
  let moved = 0;
  if (r2Ready()) {
    for (const clip of await admin.listClips()) {
      const count = stillOnBlob(clip.videoUrl, clip.posterUrl, "fond");
      if (!count) continue;
      if (Date.now() > deadline) break;
      const copied = await copyPair(clip.videoUrl, clip.posterUrl, "fond");
      if (!copied) continue;
      const file: ClipFile = {
        ...copied,
        mimeType: clip.mimeType as ClipFile["mimeType"],
        sizeBytes: clip.sizeBytes,
        durationSeconds: clip.durationSeconds,
        width: clip.width,
        height: clip.height,
      };
      const replaced = await admin.replaceClipFile(clip.id, file);
      if (!replaced.ok) {
        await removeKeys([copied.videoUrl, copied.posterUrl].map((url) => (url && url !== clip.videoUrl && url !== clip.posterUrl ? keyOf(url) : null)));
        continue;
      }
      await blob.removeFiles([replaced.previous.videoUrl, replaced.previous.posterUrl], "fond");
      moved += count;
    }
    const about = await admin.about();
    const film = about?.film;
    const count = film ? stillOnBlob(film.videoUrl, film.posterUrl, "a-propos") : 0;
    if (film && count && Date.now() <= deadline) {
      const copied = await copyPair(film.videoUrl, film.posterUrl, "a-propos");
      if (copied) {
        const placed = await admin.setAboutFilm({ ...film, ...copied, mimeType: film.mimeType as ClipFile["mimeType"] }, about.version);
        if (placed.ok) {
          await blob.removeFiles(placed.previous, "a-propos");
          moved += count;
        } else await removeKeys([copied.videoUrl, copied.posterUrl].map((url) => (url && url !== film.videoUrl && url !== film.posterUrl ? keyOf(url) : null)));
      }
    }
  }
  return { moved, left: await filesOnBlob(admin) };
}
