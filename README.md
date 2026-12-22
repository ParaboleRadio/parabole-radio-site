# Parabole Radio — le site

La webradio communautaire de Paris 18 : le direct (lecteur ON AIR, programmation, historique, et l'antenne libre, le
chat), les émissions à réécouter (la ligne ARCHIVE), les résidents et les événements. Un site [Astro 7](https://astro.build) en TypeScript,
publié sur Vercel.

## Lancer l'aperçu

Il faut Node 22.12 ou plus.

```bash
npm install
npm run dev
```

Puis ouvrir http://localhost:4321. Le serveur de dev sert aussi l'API (`/api/direct`…) : le direct, la
programmation, l'historique et les liens Hopper marchent comme en ligne. Une modification s'affiche toute seule.

- `npm run build` : construit le site pour Vercel (dans `.vercel/output`).
- `npm run check` : vérifie les types.

## L'architecture : une coque qui ne s'arrête jamais

Le son ne doit jamais se couper quand on change de page. Le site est donc fait d'une **coque**, posée une fois, et
d'un **contenu**, le seul qui change :

- la coque (`src/layouts/Base.astro`) : la vidéo de fond (et la neige du zapping) et le globe, l'en-tête (la navbar de
  la maquette du 2 novembre, ajustée d'après le croquis du 22 décembre : le logo dans sa case carrée, à gauche, sur deux
  lignes ; la loupe et le menu sur la première ; la ligne ON AIR sur la seconde : la touche d'écoute, ce qui passe qui
  défile, JUSTE AVANT, le volume, la touche RADIO / VIDÉO), la ligne du bas, sur l'accueil seulement
  (réseaux, bandeau jaune, touches des panneaux), les panneaux PROGRAMMATION et l'antenne libre (le chat), et le mode staff ;
- le contenu : `<main id="page">`, rempli par chaque page de `src/pages/`.

Le `ClientRouter` d'Astro charge les pages sans recharger l'onglet. Une fonction de remplacement maison
(`src/scripts/router.ts`) ne remplace que le titre, les styles, `<html data-page>` et `<main id="page">` : le son, la
vidéo et l'en-tête ne sont jamais déplacés ni recréés.

Pour une nouvelle page :

- elle utilise `Base` et met tout son contenu dans le gabarit (`<Base page="…">…</Base>`) ;
- son contenu défile dans sa zone, entre l'en-tête et le bas de l'écran (`.feuille`, voir `src/styles/pages.css`) ;
- elle se range sur la grille de `src/styles/socle.css` : une marge au bord de l'écran (`--marge`), un écart entre deux
  blocs (`--ecart`), une hauteur de touche (`--touche-h`), la place libre entre `--haut` et `--bas` ;
- elle n'a pas de `<script>` à elle : un script de la coque se branche sur l'événement `astro:after-swap` (voir
  `router.ts`), car les scripts ne s'exécutent qu'une fois par onglet.

## Où est quoi

| Chemin | Rôle |
|---|---|
| `src/scripts/settings.ts` | **Les réglages** : mot de passe staff, phrases de secours du bandeau jaune, adresses de l'API, chat, Hopper, liste de secours des clips |
| `src/scripts/` | Les modules de la coque : `audio` (flux, volume, Web Audio), `beat`, `globe`, `background` (playlist et zapping, et le mode photo des pages d'artiste), `neige` (la neige entre deux clips, et son bruit avec le son des vidéos), `panels` (panneaux et fenêtres), `schedule`, `history` (les morceaux déjà diffusés), `hopper` (les logos des plateformes, dans JUSTE AVANT), `nowplaying` (ce qui passe : le titre, l'artiste et l'album, dans la ligne ON AIR), `juste-avant` (ce qui passe et ce qui est passé, déplié sous la ligne ON AIR), `recherche` (la loupe), `sommaire` (le menu des téléphones), `teletexte` (l'heure des pages de télétexte), `residents` (la grille des résidents : filtres, index A–Z), `artiste` (la page d'un artiste : bio, rangées, zapping), `emissions` (la liste des émissions : les filtres sur place, TRIER PAR, le rail des mois), `archive` (la ligne ARCHIVE : réécouter une émission avec le lecteur de SoundCloud, d'une page à l'autre), `a-propos` (le film de À propos, et la page qui s'efface devant lui), `contributors` (le bandeau jaune : ses phrases, et les messages courts du chat), `staff`, `router` (et le retour au même endroit), et `antenne` (l'antenne libre, le chat de l'accueil ; sa source, `antenne-supabase`) |
| `CHAT_EN_DIRECT.md` | **L'antenne libre**, le chat du site : le cahier des charges, et comment elle marche |
| `src/components/` | Les morceaux de la coque (`TopBar`, l'en-tête, `BottomBar`, `Panels`, `Background`, `Staff`, `Icons`) et des pages (`Sheet`, `ComingSoon`, `Interruption`, `residents/` : `Portrait`, `Liens`, `Rangee`, et `emissions/` : `Carte`) |
| `src/styles/` | Les styles, globaux : une bonne part du balisage est écrite par les scripts ; `tele.css` pour l'univers télé (neige, chaîne affichée, allumage), `tete.css` pour l'en-tête, `ligne-du-bas.css` pour la ligne du bas, `emissions.css` pour les émissions, `archive.css` pour la ligne ARCHIVE, `a-propos.css` pour À propos |
| `src/pages/` | Accueil, `emissions/` (la liste et la page d'une émission, `cms/README.md` section 9.15), `residents/` (la grille et la page d'un artiste), `evenements`, `a-propos` et `mentions-legales` (les anciennes adresses `/show`, `/event`, `/about` y redirigent, `astro.config.mjs`), 404, et l'API (`api/`, dont `recherche`, la loupe) |
| `src/lib/station/` | **L'adaptateur de la station** : Radio Cult aujourd'hui |
| `src/lib/menu.ts` | Les rubriques du menu |
| `src/lib/residents.ts` | Le filtre de la grille des résidents, partagé par sa page (serveur) et son script |
| `src/lib/emissions.ts` | Le filtre de la liste des émissions (type, étiquettes, mood) et son adresse, partagés par sa page (serveur) et son script ; les mois du rail et les dates, à l'heure de Paris |
| `cms/` | **Le CMS** : modèle de données, base Supabase, lectures du site, écritures de l'admin (son `README.md`) |
| `src/pages/admin/`, `src/middleware.ts` | **L'admin** (`/admin`) et sa garde : voir plus bas |
| `public/PARABOLE RADIO/` | Vidéos de fond d'origine, logo animé, polices, feuille Tailwind figée |

## L'admin (`/admin`)

L'espace de l'équipe : les shows et leur tracklist, les artistes, les étiquettes et les filtres du site (`/admin/etiquettes`, `cms/README.md`
section 9.8), les vidéos de fond, la régie de l'antenne libre (`/admin/antenne`, section 9.9). La photo d'un artiste et la pochette d'un show
s'envoient depuis leur fiche, directement du navigateur vers Supabase Storage (section 9.3). C'est une application React (Radix Themes), hors de
la coque (ni bandeau, ni vidéo), qui marche au téléphone comme à l'ordinateur, en clair comme en sombre ; seule
l'entrée (connexion, refus, panne) garde le style du site. Le cahier des charges et l'avancement sont dans
`cms/README.md`, section 9.

- **L'interface** : une barre latérale (une barre en haut sur téléphone), la recherche de partout (⌘K ou « / »),
  un accueil qui dit quoi faire (prochaines diffusions, ce qui manque, brouillons), des listes aux filtres en
  pastilles, et des fiches au titre en grand, aux propriétés en lignes, avec toutes leurs actions dans une barre.
  Les textes longs s'écrivent dans un petit éditeur Tiptap qui enregistre du Markdown ; il se charge à part
  (`TextEditor.tsx`), pour que l'accueil et les listes s'ouvrent vite.

- **La garde** (`src/middleware.ts`) : toute adresse sous `/admin` vérifie la session auprès de Supabase Auth, puis
  lit la fiche d'équipe sous le rôle de la personne. Sans session : la connexion ; sans fiche : « Ce compte ne fait
  pas partie de l'équipe ». Les cookies de session ne valent que pour `/admin` et ne se lisent pas en JavaScript.
- **Les écrans** : chaque page de `src/pages/admin/` prépare son écran sur le serveur, après la garde : en HTML au
  premier affichage, en JSON quand l'application navigue (`Accept: application/json`). On passe ainsi d'un écran à
  l'autre sans recharger la page (`src/components/admin/router.tsx`).
- **Les écritures** : une fiche part en `POST` à sa propre adresse et la réponse revient en JSON ; le serveur vérifie
  la saisie, puis écrit avec `Astro.locals.admin` (`createAdmin()` du CMS), sous le rôle de la personne connectée.
  Les règles d'accès de la base décident : un bouton oublié ne donne aucun droit.
- **Les fichiers** : `src/pages/admin/` (les écrans, côté serveur), `src/layouts/Admin.astro` (l'application) et
  `AdminGate.astro` (l'entrée), `src/components/admin/` (l'application React : `AdminApp`, le routeur, les écrans),
  `src/lib/admin/` (session, formulaires, données des écrans, dates), `src/styles/admin.css` et `admin-gate.css`.
  React n'est chargé que par l'admin : le site public n'en charge rien.
- **Les réglages** : `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_PUBLISHABLE_KEY` et `DATABASE_URL`, dans `.env` en
  local et dans Vercel en ligne (`cms/README.md`, section 5). S'il en manque un, l'admin le dit ; le site public
  n'en a pas besoin. Pour envoyer des images, la clé secrète `SUPABASE_SECRET_KEY`, côté serveur seulement : sans
  elle, les fiches disent que l'envoi n'est pas branché.
- **En local** : `npm run dev`, puis http://localhost:4321/admin. Avec le `.env` du projet en ligne, on travaille
  sur la vraie base ; pour essayer sans rien toucher en ligne, un Supabase local (`cms/README.md`, « L'admin en
  local »).

## La station et notre API

La page ne parle qu'à notre propre API, au format « Radiocompas » (`src/lib/station/types.ts`) :

| Route | Contenu | Cache |
|---|---|---|
| `GET /api/direct` | ce qui passe | 5 s |
| `GET /api/programme` | la programmation, de la veille à J+7 | 60 s |
| `GET /api/historique[?limit=N]` | les 20 derniers morceaux | 15 s |
| `GET /api/hopper?artist=…&title=…` | le lien hppr.fr d'un morceau et ses plateformes | 30 jours (une heure si sa page n'a pas pu être lue ; rien si Hopper est occupé) |
| `GET /api/fond` | les vidéos de fond de la rotation, dans l'ordre de l'admin (lues dans le CMS, pas à la station), avec le filtre cathodique et les phrases du bandeau jaune réglés au même écran | 30 s sur Vercel ; le navigateur redemande à chaque visite |
| `GET /api/chat`, `POST /api/chat/messages`, `GET /api/chat/moi`, `POST /api/chat/signalements` | l'antenne libre : son état et ses derniers messages, l'envoi d'un message (le pseudo, puis le message), ce qu'un auditeur sait de lui-même, un signalement (`CHAT_EN_DIRECT.md`, section 9) | aucun |

Les routes lisent la station par son adaptateur, avec un petit cache en mémoire, et le cache de Vercel
(`s-maxage`) fait le reste : un seul appel à la station pour tous les auditeurs. Le flux, lui, est lu directement par
le lecteur ; son adresse vient aussi de l'adaptateur.

**Passer de Radio Cult à BUTTON (Radiocompas)** : écrire `src/lib/station/radiocompas.ts` avec les mêmes exports
(`stream`, `timezone`, `nowPlaying`, `schedule`, `history`), puis le brancher dans `src/lib/station/index.ts`. Rien
d'autre ne change.

Radio Cult inscrit un morceau dans son historique environ 2 minutes après sa fin : la page ajoute en attendant les
morceaux qu'elle a vus passer.

**Hopper** : sans clé, Hopper accepte 10 recherches par minute depuis les adresses partagées de Vercel ; au-delà,
la route répond 503 et la page redemande 2 minutes plus tard. Pour donner à Parabole sa propre limite (60), ajouter
`parabole:<clé>` à `HOPPER_PARTNER_KEYS` dans le `.env` de Hopper, et la même `<clé>` en `HOPPER_KEY` dans les
variables d'environnement du projet Vercel.

Dans JUSTE AVANT, sous ce qui passe et sous chaque morceau déjà diffusé, les logos (d'avant, redessinés d'une
couleur dans `Icons.astro`) des plateformes où Hopper trouve le morceau ; chacun mène à `hppr.fr/<id>/go/<plateforme>`. Hopper ne donne pas encore
ces plateformes dans sa réponse : la route les lit sur la page hppr.fr du morceau (ses pages sur chaque plateforme,
`sameAs`), en se présentant comme un robot pour que Hopper ne compte ni visite ni recherche YouTube. Le jour où sa
réponse porte `platforms`, la route s'en sert directement.

## Les panneaux

La ligne du bas (réseaux, bandeau jaune, touches des panneaux) n'est que sur l'accueil. Le bandeau jaune fait se
relayer des phrases, réglées dans l'admin (écran Vidéos de fond) ; ce n'est pas un lien. Depuis les retours du
23 décembre, des messages du chat y passent entre les phrases, pris au hasard, « pseudo : message » : seulement ceux
qui tiennent en entier dans le bandeau, mesurés à sa largeur (`src/scripts/contributors.ts`), jamais un message que la
régie a brouillé, ni rien quand elle a fermé le chat. Sur ordinateur, l'accueil garde un panneau ouvert : le chat,
l'antenne libre (`CHAT_EN_DIRECT.md`), petit, en bas à droite, posé sur le bandeau jaune, à sa largeur ; le globe tourne
en haut à droite, au-dessus du chat, comme le logo d'une chaîne (`--globe-l` et `--coin-l`, `src/styles/socle.css`). Le
chat se replie sur sa barre de titre (la touche ▴), et le reste d'une visite à l'autre ; sur téléphone, il s'ouvre par
sa touche de la ligne du bas. On y écrit sans étapes : son pseudo, sa couleur (sept pastilles), son message, puis
Entrée ou ENVOI. Le chat n'est que sur l'accueil.

PROGRAMMATION ne s'ouvre jamais seul (retours du 23 décembre) : PROGRAMME, dans le menu de l'en-tête, l'ouvre et le
ferme sur toutes les pages (`data-programme`, `src/scripts/panels.ts`), et sa croix le ferme entièrement. Sur
ordinateur, il s'accroche sous cette touche, sans passer sur le chat de l'accueil ni sur le globe (`--sous-x`,
`src/styles/panneaux.css`) ; sur téléphone, sa touche de la ligne du bas et « Programme », dans le sommaire, l'ouvrent
juste au-dessus de la ligne du bas. Sur ordinateur, on le déplace par sa barre de titre : sa place est gardée dans le
navigateur (`parabole_fenetres`), d'une page et d'une visite à l'autre ; un double-clic sur la barre le remet en place.

L'historique n'a plus de panneau : JUSTE AVANT, dans l'en-tête, déplie ce qui passe (titre, artiste, album, et les
plateformes) et les morceaux déjà diffusés, sur toutes les pages.

`CHAT` dans `settings.ts` choisit le chat : `"antenne"` (l'antenne libre), `"radiocult"` (le chat de Radio Cult, dans
son panneau, en secours) ou `""` (aucun).

## Avant la mise en ligne

1. **Changer le mot de passe staff** : `STAFF_PASSWORD` dans `src/scripts/settings.ts`.
2. **L'aperçu de partage** : il manque une image de 1200 × 630, à mettre dans `public/` et dans `og:image`
   (`src/layouts/Base.astro`). L'adresse du site est `site` dans `astro.config.mjs`.
3. **Rien de privé dans `public/`** : tout ce qui y est est publié tel quel.

## Les vidéos de fond

Elles se gèrent dans l'admin, écran **Vidéos de fond** (`/admin/videos`) : ajouter une vidéo (MP4 ou WebM, 40 Mo au
plus), la remplacer, la renommer, la mettre de côté, la supprimer, changer l'ordre. Une vidéo ajoutée part
directement du navigateur vers Vercel Blob (le magasin `parabole-fond`), avec sa première image comme image
d'attente. Le même écran règle le filtre cathodique posé sur tout le site, et les phrases qui se relaient sur le bandeau
jaune de la ligne du bas, sur l'accueil : en ajouter, les modifier, les ranger, les retirer (aucune : le bandeau est
caché). Le site prend chaque changement en une minute environ (`/api/fond`). Le détail, et les quotas :
`cms/README.md`, « Les vidéos de fond ».

Les 15 clips d'origine restent livrés avec le site, dans `public/PARABOLE RADIO/VIDEO/BACKGROUND/` : servis par
Vercel comme le reste du site, ils ne comptent pas dans le quota de Vercel Blob. La liste `bgPlaylist` de
`src/scripts/settings.ts` n'est plus qu'un secours, quand la liste de l'admin ne répond pas.

Les clips passent au hasard, jamais deux fois le même de suite. Un clic sur le fond en lance un autre. Entre deux, on
zappe : de la neige (`src/scripts/neige.ts`), qui s'entend quand on écoute le son des vidéos (touche VIDÉO). Le numéro de la chaîne (la place du clip dans la liste) et son titre
peuvent s'afficher quelques secondes : `CHAINE_AU_ZAPPING` dans `settings.ts`, éteint pour le moment. Au chargement de l'onglet, le téléviseur s'allume : une ligne blanche, la neige, puis
l'image (`src/styles/tele.css`). D'après « CRT TV Effect » de Karl Saunders (https://codepen.io/Mobius1/pen/zZpoXj).
Avec « réduire les animations », ni allumage ni neige. Le filtre cathodique (lignes de balayage, vignettage) est posé
sur tout le site, en-tête et panneaux compris (`src/styles/socle.css`).

## Le mode staff

Double-clic sur le petit logo de la barre du haut, puis le mot de passe. Le staff peut changer la vidéo de fond,
ajouter une vidéo en surimpression et changer le logo. Ces changements restent
**dans ce navigateur seulement** : utile pour un écran au studio. Le futur CMS (`/admin`) le remplacera.

## En ligne : Vercel, depuis GitHub

Le dépôt GitHub `ParaboleRadio/parabole-radio-site` est relié au projet Vercel `parabole-radio-site`, dans l'équipe
Vercel de la radio. Vercel lance `npm run build`, et l'adaptateur `@astrojs/vercel` produit les pages statiques et la
fonction de l'API. Les fonctions tournent à Londres (`lhr1`), près de la base.

- Un push sur `main` part **en production**, sur https://parabole-radio-site.vercel.app.
- Un push sur une autre branche donne un aperçu à sa propre adresse
  (`parabole-radio-site-<…>-camille-5067.vercel.app`).

### Les comptes de la radio

Depuis le 18 décembre 2026, tout est sur des comptes au nom de Parabole Radio. Avant, le site vivait sur des comptes
personnels : le dépôt a été transféré depuis `lazbutton/parabole-radio-site` (les anciennes adresses redirigent), le
reste a été recréé puis recopié.

| Service | Compte | Ce qu'il porte |
|---|---|---|
| GitHub | `ParaboleRadio` | Le dépôt, ses PR et son historique ; l'appli Vercel y est installée pour ce seul dépôt. |
| Vercel | l'équipe de la radio (offre Hobby) | Le projet `parabole-radio-site`, ses réglages (`cms/README.md`, section 5), ses deux tâches de nuit, le magasin Blob `parabole-fond`. |
| Supabase | l'organisation `ParaboleRadio` | Le projet `parabole-radio`, à Londres : la base, les comptes de l'admin, les images (`cms/README.md`, section 4). |
| Cloudflare | le compte de la radio | R2 : les seaux `parabole-sets` (les émissions envoyées) et `parabole-sauvegardes` ; le widget Turnstile « Parabole Radio ». |
| SoundCloud | pas encore | L'appli SoundCloud de la radio reste à créer (`cms/README.md`, 9.14) ; d'ici là, rien ne part sur SoundCloud. |

Les mots de passe et les clés ne vont jamais dans le dépôt : ils sont dans Vercel, et en local dans des fichiers
`.env*`, que git ignore.

Pour brancher le domaine : Vercel › Settings › Domains › Add, puis ajouter chez Squarespace (Domains › DNS) les
enregistrements que Vercel indique. Le HTTPS s'active tout seul.

## Bon à savoir

- `public/PARABOLE RADIO/CSS/tailwind.css` a été générée une fois (Tailwind CSS 3.4.17) à partir des classes de
  l'ancienne page : une classe Tailwind qui n'y est pas ne fera rien. Écrire les nouveaux styles en CSS dans
  `src/styles/`, et ne pas modifier cette feuille à la main.
- Les dépendances sont à des versions exactes (`.npmrc`).
- Les clips d'origine, non compressés, sont gardés hors du dépôt, à côté du dossier du projet, dans
  `parabole-radio-site_sauvegarde-originaux_2026-10-30`.
