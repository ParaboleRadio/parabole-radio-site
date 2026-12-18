/**
 * Les vidéos de fond et le film de À propos envoyés sur Vercel Blob avant leur passage sur R2 (src/lib/admin/videos.ts),
 * côté serveur : les reconnaître, et les effacer quand on les remplace, les supprime ou les déplace sur R2. Plus rien
 * n'y est envoyé. Une fois tout déplacé, le magasin peut être supprimé dans Vercel, et BLOB_READ_WRITE_TOKEN avec lui.
 *
 * Seuls les fichiers de ce magasin, rangés sous fond/ (les clips) ou a-propos/ (le film), sont effacés : jamais un
 * clip livré avec le site (public/), jamais une adresse d'ailleurs.
 */
import { del } from "@vercel/blob";
import { BLOB_READ_WRITE_TOKEN } from "astro:env/server";

/** Les dossiers du magasin : les vidéos de fond, et le film de la page À propos. */
const FOLDERS = ["fond", "a-propos"] as const;
export type BlobFolder = (typeof FOLDERS)[number];

/** L'identifiant du magasin, lu dans son jeton : vercel_blob_rw_<magasin>_<secret>. */
const storeId = () => (BLOB_READ_WRITE_TOKEN ?? "").split("_")[3]?.toLowerCase() ?? "";

/** Une adresse de Vercel Blob (un magasin quelconque), sous fond/ ou a-propos/ (ou sous le seul dossier `folder`) ? */
function blobAddress(url: string, folder?: BlobFolder): URL | null {
  try {
    const parsed = new URL(url);
    const inFolder = (folder ? [folder] : FOLDERS).some((name) => parsed.pathname.startsWith(`/${name}/`));
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".public.blob.vercel-storage.com") && inFolder ? parsed : null;
  } catch {
    return null;
  }
}

/** Un fichier encore sur Vercel Blob, à déplacer sur R2. Se lit sans jeton : le magasin est public. */
export const onBlob = (url: string, folder?: BlobFolder) => Boolean(blobAddress(url, folder));

/** Un fichier de notre magasin (celui du jeton), qu'on peut donc effacer. */
export function isOurFile(url: string, folder?: BlobFolder): boolean {
  const store = storeId();
  return Boolean(store) && blobAddress(url, folder)?.hostname === `${store}.public.blob.vercel-storage.com`;
}

/**
 * Efface du magasin des fichiers devenus inutiles (du seul dossier `folder`, s'il est donné). Les autres adresses sont
 * laissées ; un échec n'empêche rien.
 */
export async function removeFiles(urls: (string | null | undefined)[], folder?: BlobFolder): Promise<void> {
  const ours = urls.filter((url): url is string => typeof url === "string" && isOurFile(url, folder));
  if (!ours.length) return;
  try {
    await del(ours, { token: BLOB_READ_WRITE_TOKEN });
  } catch (failure) {
    console.error("Vercel Blob : effacement impossible", ours, failure);
  }
}
