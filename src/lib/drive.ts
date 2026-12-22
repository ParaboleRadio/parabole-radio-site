/**
 * Les archives dans Google Drive, côté site (cms/README.md, 9.19) : l'appli Google de Parabole (GOOGLE_CLIENT_ID,
 * GOOGLE_CLIENT_SECRET), et ce que le CMS demande pour copier un MP3 du seau R2 vers Drive (cms/src/drive), puis
 * l'effacer du seau.
 */
import type { ArchiveDeps, DriveApp } from "@parabole/cms";
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from "astro:env/server";
import { removeFile } from "./r2";
import { readAudio, SITE_ORIGIN } from "./soundcloud";

export const driveReady = () => Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);

/** L'appli, avec l'adresse de retour de ce site (production ou essai local), inscrite chez Google. Null sans réglages. */
export function driveApp(origin = SITE_ORIGIN): DriveApp | null {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return null;
  return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri: `${origin}/admin/drive/retour` };
}

/** Ce que le CMS demande pour archiver. */
export const archiveDeps = (app: DriveApp): ArchiveDeps => ({ app, readAudio, removeAudio: removeFile, siteUrl: SITE_ORIGIN });
