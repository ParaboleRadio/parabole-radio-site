/**
 * Le retour de Google après « Relier Google Drive » (cms/README.md, 9.19), un admin seulement : l'état doit être celui
 * du cookie (sinon la demande ne vient pas de nous), puis le code est échangé contre les jetons, avec le verifier, et le
 * compte gardé (private.drive_account). On revient à l'accueil de l'admin, qui dit comment ça s'est passé.
 */
import { relierDrive } from "@parabole/cms";
import type { APIRoute } from "astro";
import { database } from "../../../lib/cms";
import { driveApp } from "../../../lib/drive";

export const prerender = false;

export const GET: APIRoute = async ({ locals, url, cookies, redirect }) => {
  if (locals.member?.role !== "admin") return new Response("Seul un admin relie le Google Drive.", { status: 403 });
  const saved = cookies.get("drive-pkce")?.value ?? "";
  cookies.delete("drive-pkce", { path: "/admin/drive" });
  const [state, verifier] = saved.split(".");
  if (url.searchParams.get("error")) return redirect("/admin?drive=refus", 303);
  const code = url.searchParams.get("code");
  const app = driveApp(url.origin);
  if (!app) return redirect("/admin?drive=reglages", 303);
  if (!state || !verifier || !code || url.searchParams.get("state") !== state) return redirect("/admin?drive=echec", 303);
  try {
    await relierDrive(await database(), app, { code, verifier, memberId: locals.member.userId });
    console.log(`Google Drive : compte relié par ${locals.member.name}.`);
    return redirect("/admin?drive=relie", 303);
  } catch (failure) {
    console.error("Google Drive : le compte n'a pas pu être relié", failure);
    return redirect("/admin?drive=echec", 303);
  }
};
