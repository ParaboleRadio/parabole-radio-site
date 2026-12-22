ALTER TABLE "audio_file" ADD COLUMN "drive_id" text;--> statement-breakpoint
ALTER TABLE "audio_file" ADD COLUMN "drive_url" text;--> statement-breakpoint
ALTER TABLE "audio_file" ADD COLUMN "drive_tried_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "audio_file" ADD COLUMN "drive_error" text;--> statement-breakpoint
ALTER TABLE "audio_file" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "audio_file" ADD COLUMN "bucket_cleared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "audio_file" ADD CONSTRAINT "audio_file_archived" CHECK ("audio_file"."archived_at" is null or ("audio_file"."drive_id" is not null and "audio_file"."drive_url" is not null));--> statement-breakpoint
ALTER TABLE "audio_file" ADD CONSTRAINT "audio_file_cleared" CHECK ("audio_file"."bucket_cleared_at" is null or "audio_file"."archived_at" is not null);--> statement-breakpoint
-- Écrit à la main (cms/README.md, 9.19) : le compte Google Drive où vont les archives, relié une fois par un admin
-- (OAuth 2.0 avec PKCE, droit « drive.file » seulement). Une seule ligne. Comme private.soundcloud_account (0018), la
-- table vit hors de l'API de Supabase, et seul le propriétaire des tables (la connexion du site) y a droit.
CREATE TABLE private.drive_account (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  email text NOT NULL,
  access_token text NOT NULL,
  refresh_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  folder_id text,
  error text,
  linked_by uuid REFERENCES public.member (user_id) ON DELETE SET NULL,
  linked_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE private.drive_account ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON private.drive_account FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
COMMENT ON TABLE private.drive_account IS 'Le compte Google Drive des archives, relié par un admin : ses jetons OAuth, son dossier, ce qui bloque les copies. Une seule ligne, hors de l''API.';
