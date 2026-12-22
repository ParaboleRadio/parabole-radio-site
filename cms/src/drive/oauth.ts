/**
 * Le compte Google Drive des archives (cms/README.md, 9.19) : relié une fois par un admin (OAuth 2.0 avec PKCE), puis
 * gardé dans private.drive_account (une ligne, hors de l'API). Le site ne demande que le droit « drive.file » : il ne
 * voit que les fichiers qu'il a lui-même créés, jamais le reste du Drive. Le jeton d'accès dure une heure ; le jeton de
 * renouvellement, lui, ressert (à la différence de celui de SoundCloud). Les jetons ne sortent jamais du serveur.
 */
import { sql } from "drizzle-orm";
import type { Db } from "../db.ts";

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const DRIVE_API_URL = "https://www.googleapis.com/drive/v3";
export const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** L'appli Google de Parabole : son identifiant, son secret, son adresse de retour (/admin/drive/retour). */
export type DriveApp = { clientId: string; clientSecret: string; redirectUri: string };

/**
 * Une erreur à dire à l'équipe telle quelle. `stop` : elle vaut pour toutes les copies (compte délié, Drive plein), il
 * ne sert à rien d'essayer la suivante.
 */
export class DriveError extends Error {
  override name = "DriveError";
  readonly stop: boolean;
  constructor(message: string, { stop = false }: { stop?: boolean } = {}) {
    super(message);
    this.stop = stop;
  }
}

/** Les lignes d'un execute() : PGlite les range dans « rows », postgres-js les rend directement. */
const lignes = <T>(resultat: unknown): T[] => (Array.isArray(resultat) ? resultat : (resultat as { rows: T[] }).rows);

/** Une date dans du SQL écrit à la main : en texte ISO, car Drizzle laisse postgres-js passer les dates telles quelles. */
const at = (date: Date) => sql`${date.toISOString()}::timestamptz`;

/**
 * L'adresse où l'admin autorise le site. « offline » et « consent » : Google rend un jeton de renouvellement à chaque
 * fois, même pour un compte déjà relié avant. « select_account » : on choisit le bon compte.
 */
export function driveAuthorizeUrl(app: DriveApp, { challenge, state }: { challenge: string; state: string }): string {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: app.redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPE,
    access_type: "offline",
    prompt: "select_account consent",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  }).toString();
  return url.href;
}

type Tokens = { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };

async function askToken(fetcher: typeof fetch, form: Record<string, string>): Promise<Tokens> {
  const answer = await fetcher(GOOGLE_TOKEN_URL, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
  const body = (await answer.json().catch(() => ({}))) as Partial<Tokens> & { error?: string };
  if (answer.ok && typeof body.access_token === "string") return body as Tokens;
  if (body.error === "invalid_grant") throw new DriveError("Le lien avec Google Drive a expiré ou a été retiré : un admin le relie de nouveau depuis l'accueil.", { stop: true });
  if (answer.status === 400 || answer.status === 401) throw new DriveError(`Google refuse l'appli du site${body.error ? ` (${body.error})` : ""} : vérifie GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET.`, { stop: true });
  throw new DriveError(`Google ne donne pas de jeton (${answer.status}) : la copie sera retentée demain.`, { stop: true });
}

const expiry = (tokens: Tokens, now: Date) => new Date(now.getTime() + Math.max(60, tokens.expires_in ?? 3600) * 1000);

/**
 * Relie le compte : échange le code reçu au retour contre les jetons, lit à qui il est, et garde le tout à la place
 * d'un compte relié avant. Le dossier des archives est gardé si c'est le même compte, oublié sinon. Rend son adresse.
 */
export async function relierDrive(
  db: Db,
  app: DriveApp,
  { code, verifier, memberId, fetcher = fetch, now = new Date() }: { code: string; verifier: string; memberId: string | null; fetcher?: typeof fetch; now?: Date },
): Promise<{ email: string }> {
  const tokens = await askToken(fetcher, { grant_type: "authorization_code", client_id: app.clientId, client_secret: app.clientSecret, redirect_uri: app.redirectUri, code_verifier: verifier, code });
  // Google laisse décocher un droit sur son écran : sans celui-là, aucune copie ne passerait.
  if (!tokens.scope?.split(" ").includes(DRIVE_SCOPE)) throw new DriveError("Google n'a pas donné au site le droit de ranger des fichiers dans Drive : recommence en acceptant ce droit.");
  if (!tokens.refresh_token) throw new DriveError("Google n'a pas donné de jeton de renouvellement : réessaie de relier le compte.");
  const answer = await fetcher(`${DRIVE_API_URL}/about?fields=user(emailAddress)`, { headers: { Accept: "application/json", Authorization: `Bearer ${tokens.access_token}` } });
  const about = (await answer.json().catch(() => ({}))) as { user?: { emailAddress?: string } };
  const email = about.user?.emailAddress;
  if (!answer.ok || !email) throw new DriveError("Google Drive ne dit pas quel compte a été relié : l'API Google Drive est-elle activée ?");
  await db.execute(sql`
    insert into private.drive_account as a (id, email, access_token, refresh_token, expires_at, folder_id, error, linked_by, linked_at)
    values (1, ${email}, ${tokens.access_token}, ${tokens.refresh_token}, ${at(expiry(tokens, now))}, null, null, ${memberId}, ${at(now)})
    on conflict (id) do update set folder_id = case when a.email = excluded.email then a.folder_id end, email = excluded.email,
      access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at, error = null,
      linked_by = excluded.linked_by, linked_at = excluded.linked_at`);
  return { email };
}

export type DriveAccount = { email: string; folderId: string | null; error: string | null; linkedAt: Date };

/** Le compte relié : son adresse, son dossier, ce qui le bloque, depuis quand (jamais ses jetons). Null s'il n'y en a pas. */
export async function compteDrive(db: Db): Promise<DriveAccount | null> {
  const [row] = lignes<{ email: string; folder_id: string | null; error: string | null; linked_at: Date | string }>(await db.execute(sql`select email, folder_id, error, linked_at from private.drive_account where id = 1`));
  return row ? { email: row.email, folderId: row.folder_id, error: row.error, linkedAt: new Date(row.linked_at) } : null;
}

/** Délie le compte : ses jetons sont oubliés. Les copies déjà faites restent dans Drive. */
export async function delierDrive(db: Db): Promise<void> {
  await db.execute(sql`delete from private.drive_account where id = 1`);
}

/** Retient le dossier des archives. */
export async function garderDossier(db: Db, folderId: string): Promise<void> {
  await db.execute(sql`update private.drive_account set folder_id = ${folderId} where id = 1`);
}

/** Note ce qui bloque toutes les copies, pour l'accueil de l'admin ; null : tout va bien. */
export async function noterBlocage(db: Db, error: string | null): Promise<void> {
  await db.execute(sql`update private.drive_account set error = ${error} where id = 1 and error is distinct from ${error}`);
}

/** Un jeton d'accès valable : celui gardé, s'il lui reste plus de deux minutes ; sinon un nouveau. */
export async function jetonDrive(db: Db, app: DriveApp, { fetcher = fetch, now = new Date() }: { fetcher?: typeof fetch; now?: Date } = {}): Promise<string> {
  const [row] = lignes<{ access_token: string; refresh_token: string; expires_at: Date | string }>(await db.execute(sql`select access_token, refresh_token, expires_at from private.drive_account where id = 1`));
  if (!row) throw new DriveError("Google Drive n'est pas relié : un admin le relie depuis l'accueil de l'admin.", { stop: true });
  if (new Date(row.expires_at).getTime() - now.getTime() > 120_000) return row.access_token;
  const tokens = await askToken(fetcher, { grant_type: "refresh_token", client_id: app.clientId, client_secret: app.clientSecret, refresh_token: row.refresh_token });
  // Seulement si le compte n'a pas été changé entre-temps.
  await db.execute(sql`
    update private.drive_account set access_token = ${tokens.access_token}, refresh_token = ${tokens.refresh_token ?? row.refresh_token}, expires_at = ${at(expiry(tokens, now))}
    where id = 1 and refresh_token = ${row.refresh_token}`);
  return tokens.access_token;
}
