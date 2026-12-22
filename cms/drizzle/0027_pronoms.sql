ALTER TABLE "artist" ADD COLUMN "pronouns" text;--> statement-breakpoint
ALTER TABLE "artist" ADD CONSTRAINT "artist_pronouns" CHECK ("artist"."pronouns" is null or length("artist"."pronouns") between 1 and 40);--> statement-breakpoint
-- Ajouté à la main, d'après les retours de l'équipe du 22 décembre 2026.
-- Les règles d'accès de la table valent pour la colonne : le public lit les pronoms d'un artiste publié, l'équipe les change.
COMMENT ON COLUMN public.artist.pronouns IS 'Ses pronoms, tels que la personne les donne (« elle », « iel », « il/lui »…), montrés sous son nom sur le site. Vide : rien ne s''affiche ; on ne les devine pas.';--> statement-breakpoint
-- L'activité d'une personne qui fait des playlists : « Curateur·ice » au lieu de « Playlist ». Le type d'émission, lui, reste « Playlist ».
-- L'adresse ne change pas (/residents?activite=playlist) ; un nom déjà retouché dans l'admin non plus.
UPDATE public.tag SET name = 'Curateur·ice' WHERE slug = 'playlist' AND name = 'Playlist';--> statement-breakpoint
UPDATE public.facet SET description = 'Ce que fait chaque artiste : le filtre de la page Résident·es.' WHERE slug = 'activite' AND description = 'Ce que fait un résident ou un invité : le filtre de la page Résidents.';--> statement-breakpoint
COMMENT ON TABLE public.artist_tag IS 'Les étiquettes d''un artiste : son activité (podcast, curateur·ice, DJ).';--> statement-breakpoint
-- L'accueil réservé (0026) : le logo est passé du milieu au coin en haut à droite.
COMMENT ON TABLE public.site_settings IS 'Les réglages du site public, sur une ligne : le filtre cathodique posé sur tout le site, allumé ou non, et sa force en pour cent (100 : l''effet d''origine), les phrases qui se relaient sur le bandeau jaune de la ligne du bas, sur l''accueil, et l''accueil réservé (seulement les vidéos et le logo de la chaîne).';--> statement-breakpoint
COMMENT ON COLUMN public.site_settings.home_teaser IS 'L''accueil réservé : allumé, l''accueil ne montre que les vidéos de fond, qu''on zappe, et le logo de la chaîne en haut à droite, qui bat avec la radio ; les autres pages restent ouvertes par leur adresse. Réglé dans l''admin, écran Vidéos de fond.';
