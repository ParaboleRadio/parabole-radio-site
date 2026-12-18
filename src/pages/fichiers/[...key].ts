/**
 * GET /fichiers/<clé> : une vidéo de fond, le film de À propos, ou leur image d'attente, rangés dans le seau R2
 * (src/lib/admin/videos.ts). Renvoie (302) vers une adresse de lecture signée du seau, qui reste fermé : le fichier
 * lui-même ne passe jamais par Vercel, et la sortie de R2 est gratuite.
 *
 * L'adresse signée est la même toute la journée et vaut encore 6 jours au moins (src/lib/r2.ts, mediaReadUrl) : le
 * réseau de Vercel garde la redirection une heure, les navigateurs aussi. Seules les clés de fond/ et a-propos/ sont
 * servies : jamais un envoi de résident.
 */
import type { APIRoute } from "astro";
import { MEDIA_KEY, mediaReadUrl, r2Ready } from "../../lib/r2";

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const key = params.key ?? "";
  if (!MEDIA_KEY.test(key) || !r2Ready()) return new Response("Introuvable", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(null, {
    status: 302,
    headers: { Location: await mediaReadUrl(key), "Cache-Control": "public, max-age=3600", "Vercel-CDN-Cache-Control": "max-age=3600" },
  });
};
