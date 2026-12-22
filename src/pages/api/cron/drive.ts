/**
 * GET /api/cron/drive : les archives du matin (cms/README.md, 9.19), lancées chaque jour par la tâche planifiée de
 * Vercel (vercel.json, l'heure d'après SoundCloud). Vercel envoie « Authorization: Bearer <CRON_SECRET> ».
 *
 * Les MP3 des émissions diffusées et parties sur SoundCloud sont copiés dans Google Drive l'un après l'autre, tant qu'il
 * reste du temps à la fonction (200 s sur ses 300), puis effacés du seau R2, une fois leur copie relue chez Drive. S'il
 * en reste, la tâche se relance elle-même (`?tour=n`, 20 tours au plus), comme celle de SoundCloud. Un échec est noté et
 * retenté le lendemain : une copie peut se refaire sans risque. Drive plein ou délié : tout s'arrête, l'accueil de
 * l'admin le dit, et rien n'est effacé.
 */
import { archiverSuivante, compteDrive, resteAArchiver, viderSeau, type Archived } from "@parabole/cms";
import { waitUntil } from "@vercel/functions";
import type { APIRoute } from "astro";
import { CRON_SECRET } from "astro:env/server";
import { json } from "../../../lib/cache";
import { database } from "../../../lib/cms";
import { cronReady, fromVercel } from "../../../lib/cron";
import { archiveDeps, driveApp } from "../../../lib/drive";
import { r2Ready } from "../../../lib/r2";

export const prerender = false;

const ROUNDS = 20;
const BUDGET = 200_000;

export const GET: APIRoute = async ({ request, url }) => {
  if (!cronReady()) {
    console.error("Google Drive, archives : CRON_SECRET n'est pas réglé dans Vercel, la tâche est refusée.");
    return json({ error: "not configured" }, "no-store", 503);
  }
  if (!fromVercel(request)) return json({ error: "unauthorized" }, "no-store", 401);
  const app = driveApp();
  if (!app) return json({ skipped: "GOOGLE_CLIENT_ID ou GOOGLE_CLIENT_SECRET manque" }, "no-store", 200);
  if (!r2Ready()) return json({ skipped: "le seau R2 n'est pas branché" }, "no-store", 200);
  const round = Math.min(Math.max(Number(url.searchParams.get("tour")) || 1, 1), ROUNDS);
  const started = Date.now();
  try {
    const db = await database();
    if (!(await compteDrive(db))) return json({ skipped: "Google Drive n'est pas relié" }, "no-store", 200);
    const deps = archiveDeps(app);
    const results: Archived[] = [];
    while (Date.now() - started < BUDGET) {
      const done = await archiverSuivante(db, deps);
      if (!done) break;
      results.push(done);
      console.log(done.ok ? `Google Drive, archives : émission ${done.showId} copiée.` : `Google Drive, archives : émission ${done.showId} en échec : ${done.error}`);
      if (!done.ok && done.stop) break;
    }
    const stopped = results.some((one) => !one.ok && one.stop);
    // Le ménage du seau, à part : s'il échoue, les copies restent inscrites et il reprend au passage suivant.
    const cleared = stopped
      ? 0
      : await viderSeau(db, deps).catch((failure: unknown) => {
          console.error("Google Drive, archives : le seau n'a pas pu être vidé", failure);
          return 0;
        });
    if (cleared) console.log(`Google Drive, archives : ${cleared} MP3 effacé(s) du seau.`);
    const more = !stopped && (await resteAArchiver(db));
    if (more && results.length && round < ROUNDS) {
      // L'appel suivant est lancé, pas attendu : trois secondes pour qu'il parte, puis cette fonction s'arrête.
      const following = new URL(`/api/cron/drive?tour=${round + 1}`, url.origin);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      waitUntil(
        fetch(following, { headers: { Authorization: `Bearer ${CRON_SECRET}` }, signal: controller.signal })
          .then(() => undefined, () => undefined)
          .finally(() => clearTimeout(timer)),
      );
    }
    return json({ round, archived: results.filter((one) => one.ok).length, failed: results.filter((one) => !one.ok).length, cleared, more }, "no-store", 200);
  } catch (failure) {
    console.error("Google Drive, archives : la base du CMS ne répond pas", failure);
    return json({ ok: false, error: "database unavailable" }, "no-store", 500);
  }
};
