/**
 * Relier le Google Drive des archives (cms/README.md, 9.19), un admin seulement : le départ de la connexion OAuth 2.0
 * avec PKCE, comme pour SoundCloud. Le verifier et l'état partent dans un cookie (httpOnly, 10 minutes, sur
 * /admin/drive seulement) ; Google renvoie l'admin sur /admin/drive/retour.
 */
import { driveAuthorizeUrl, pkce } from "@parabole/cms";
import type { APIRoute } from "astro";
import { driveApp } from "../../../lib/drive";

export const prerender = false;

export const GET: APIRoute = ({ locals, url, cookies, redirect }) => {
  if (locals.member?.role !== "admin") return new Response("Seul un admin relie le Google Drive.", { status: 403 });
  const app = driveApp(url.origin);
  if (!app) return redirect("/admin?drive=reglages", 303);
  const { verifier, challenge, state } = pkce();
  cookies.set("drive-pkce", `${state}.${verifier}`, { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/admin/drive", maxAge: 600 });
  return redirect(driveAuthorizeUrl(app, { challenge, state }), 302);
};
