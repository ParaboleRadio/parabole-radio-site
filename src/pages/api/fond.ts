/**
 * GET /api/fond : les vidéos de fond de la rotation, dans l'ordre de la liste de l'admin (Vidéos de fond), au format
 * de la playlist du fond, et deux réglages du même écran : le filtre cathodique (allumé ou non, intensité en pour
 * cent) et les phrases du bandeau jaune de la ligne du bas, sur l'accueil, dans leur ordre (aucune : le bandeau est
 * caché) : { clips: [{ src, titre?, poster? }], crt: { on, strength }, phrases?: string[] }. Le cache de Vercel la
 * garde 30 secondes, puis la ressert le temps de la redemander ; les navigateurs, eux, la redemandent à chaque visite
 * (sans quoi ils resserviraient leur copie, comme le permet stale-while-revalidate). Un changement fait dans l'admin
 * arrive ainsi sur le site en une minute environ. Base injoignable (ou pas encore migrée) : 502, et le fond prend la
 * liste de secours de src/scripts/settings.ts. Le réglage du filtre illisible (table pas encore migrée) : le filtre
 * d'origine, allumé à 100 %. Les phrases illisibles : pas de « phrases », et le bandeau garde celles de secours de
 * settings.ts ; leur colonne pas encore migrée : les phrases d'origine (DEFAULT_BANNER_PHRASES, cms/src/read/site.ts).
 */
import { createReader } from "@parabole/cms";
import type { APIRoute } from "astro";
import { json } from "../../lib/cache";
import { database } from "../../lib/cms";

export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    // Les clips ne sont pas dans le seau des images : son adresse ne sert pas ici.
    const cms = createReader(await database(), { mediaBaseUrl: "" });
    const [clips, look, phrases] = await Promise.all([
      cms.listBackgroundClips(),
      cms.getSiteLook().catch((failure) => {
        console.error("api/fond : le réglage du filtre cathodique est illisible", failure);
        return { crtFilter: true, crtStrength: 100 };
      }),
      cms.getBannerPhrases().catch((failure) => {
        console.error("api/fond : les phrases du bandeau jaune sont illisibles", failure);
        return null;
      }),
    ]);
    const response = json(
      {
        clips: clips.map(({ src, title, poster }) => ({ src, ...(title ? { titre: title } : {}), ...(poster ? { poster } : {}) })),
        crt: { on: look.crtFilter, strength: look.crtStrength },
        ...(phrases ? { phrases } : {}),
      },
      "public, max-age=0, must-revalidate",
    );
    response.headers.set("Vercel-CDN-Cache-Control", "max-age=30, stale-while-revalidate=300");
    return response;
  } catch (failure) {
    console.error("api/fond : la liste des vidéos de fond est illisible", failure);
    return json({ error: "unavailable" }, "no-store", 502);
  }
};
