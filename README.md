<div align="center">

<img src="web/public/logo.svg" alt="" width="72" />

# Glance Admin

**La config de Glance sans passer par SSH.**<br/>
Les fichiers YAML du tableau de bord [Glance](https://github.com/glanceapp/glance), un formulaire propre pour les widgets `monitor`, et l’état de chaque site surveillé.

[![Image Docker](https://github.com/AymericLeFeyer/glance-admin/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/AymericLeFeyer/glance-admin/actions/workflows/release.yml)
![Node ≥ 24](https://img.shields.io/badge/node-%E2%89%A5%2024-417e38?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-2b4593?logo=typescript&logoColor=white)
![Auto-hébergé](https://img.shields.io/badge/auto--h%C3%A9berg%C3%A9-SSH%20%2B%20Docker-2f7a4d?logo=docker&logoColor=white)
[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.6.0-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)

<br/>

<img src=".github/assets/controle.png" alt="Centre de contrôle : carte du tableau de bord Glance autour de l’œil, En bref et indices" width="900" />

</div>

## Ce que ça fait

<table>
<tr>
<td width="50%" valign="top">

### 👁️ Le centre de contrôle
La carte du tableau de bord Glance : chaque page en petit écran, ses colonnes et ses widgets à leur place, les sites des monitors en points de couleur. « En bref » et trois indices résument l’état des services, des icônes et de la config.

</td>
<td width="50%" valign="top">

### 📡 Les monitors en formulaire
Toutes les sections `type: monitor` dans un tableau : aperçu des icônes, état de chaque site, glisser-déposer, ajout et suppression de sites et de sections, options avancées. Les commentaires et la mise en forme du YAML sont conservés.

</td>
</tr>
<tr>
<td valign="top">

### 📝 Un vrai éditeur YAML
CodeMirror avec coloration, validation en direct et autocomplétion des widgets et options de Glance, aux couleurs du thème. Création de fichiers, `⌘S` pour enregistrer.

</td>
<td valign="top">

### 🖼️ Une banque d’images
Les icônes perso (png, svg, webp…) envoyées dans le dossier d’assets de Glance, et proposées dans le champ « Icône » des monitors.

</td>
</tr>
</table>

## En images

<sub>Captures prises sur la config de démo de <code>sample/</code>, avec des réponses de sites simulées.</sub>

<table>
<tr>
<td width="50%" valign="top"><img src=".github/assets/hud.png" alt="Fenêtre HUD d’une page : colonnes, widgets, sites en ligne et sections de monitors" /><br/><sub><b>Fenêtre d’une page</b>, au clic sur son étiquette : colonnes, widgets, sites en ligne et sites hors ligne.</sub></td>
<td width="50%" valign="top"><img src=".github/assets/indice.png" alt="Carte de l’indice de disponibilité qui explique son calcul" /><br/><sub><b>Carte d’un indice</b>, au clic sur son cadran : le calcul et les valeurs du moment.</sub></td>
</tr>
<tr>
<td valign="top"><img src=".github/assets/monitors.png" alt="Monitors : sections de sites avec titre, URL, icône, état et options" /><br/><sub><b>Monitors</b> : une section par widget <code>monitor</code>, avec le fichier d’où elle vient.</sub></td>
<td valign="top"><img src=".github/assets/yaml.png" alt="Fichiers YAML : liste des fichiers et éditeur CodeMirror" /><br/><sub><b>Fichiers YAML</b> : un point orange signale un fichier avec avertissement.</sub></td>
</tr>
<tr>
<td valign="top"><img src=".github/assets/images.png" alt="Banque d’images : vignettes, taille et utilisation dans la config" /><br/><sub><b>Images</b> : la banque d’images, avec celles qui ne servent nulle part.</sub></td>
<td valign="top"><img src=".github/assets/controle-clair.png" alt="Centre de contrôle en thème clair" /><br/><sub>Le centre de contrôle en <b>thème clair</b>.</sub></td>
</tr>
</table>

<p align="center"><img src=".github/assets/mobile-controle.png" alt="Centre de contrôle sur téléphone" width="300" /></p>

Thème sombre, clair ou celui du système ; sur téléphone, la navigation passe en bas de l’écran.

## Le centre de contrôle

**Le scan.** Chaque page de `glance.yml` est dessinée en petit écran autour de l’œil, avec ses colonnes (`small`, `full`) et ses widgets à leur place ; les widgets `monitor` montrent un point par site : vert s’il répond, orange s’il met plus d’une seconde, rouge s’il ne répond pas, gris s’il n’est pas encore vérifié. L’étiquette de chaque page donne ses sites en ligne, ses colonnes et ses widgets. Un clic sur une étiquette, un widget ou un site ouvre son détail, avec les liens pour le modifier (monitor, ou fichier YAML à la bonne ligne).

**En bref.** Une pastille par sujet, verte, orange ou rouge :

| Pastille | Ce qu’elle dit |
|---|---|
| **Services** | les sites hors ligne (orange jusqu’à 10 % des sites, rouge au-delà) |
| **Réactivité** | les sites qui mettent plus d’une seconde à répondre (orange jusqu’à 2, rouge au-delà) |
| **Icônes** | les icônes introuvables à leur adresse et les sites sans icône (rouge à partir de 3 cassées) |
| **Config** | les fichiers valides, avec avertissement ou en erreur, et ceux inclus nulle part |
| **Connexion SSH** / **Dossier local** | le temps de réponse du stockage (orange au-delà de 2 s, rouge s’il ne répond pas) |

**Les indices**, de 0 à 100 :

- **Disponibilité** : la part des sites des monitors affichés par Glance qui répondent (code HTTP sous 400 ou accepté par `alt-status-codes`, sur `check-url` s’il est donné). Un site présent dans deux pages ne compte qu’une fois.
- **Icônes** : la part des sites dont l’icône s’affiche, c’est-à-dire donnée (`si:`, `sh:`, `di:`, `mdi:`, URL ou image de la banque) et trouvée à son adresse. Les icônes en chemin relatif servies par Glance lui-même ne comptent pas, faute de pouvoir les vérifier.
- **Santé de la config** : chaque fichier YAML vaut 1 s’il est propre, ½ s’il n’a que des avertissements (type de widget inconnu, site sans `url`), 0 s’il est en erreur (YAML invalide, inclusion introuvable) ; l’indice est la moyenne sur tous les fichiers. Un fichier inclus nulle part est signalé sans changer l’indice.

Sous la carte : le nombre de pages, de sites surveillés, la réponse médiane des sites et la taille de la banque d’images.

## Vérification des sites

L’état des sites est vérifié par le serveur, en lecture seule, comme le fait Glance : `GET` sur `check-url` (sinon `url`), délai `timeout` (3 s par défaut, 5 s au plus), `allow-insecure` et `alt-status-codes` respectés ; le résultat est gardé une minute. Les icônes sont vérifiées aussi (CDN des préfixes `si:`, `sh:`, `di:`, `mdi:`, URL, banque d’images), avec un cache de 10 minutes.

## Écriture des fichiers

- Écriture en place, avec une sauvegarde `fichier.yml.bak`. Glance recharge sa config tout seul.
- Détection de modification concurrente : si le fichier a changé ailleurs depuis son chargement, l’enregistrement est refusé (409) et il faut le recharger.
- Plusieurs `$include` dans une même liste sont acceptés, comme dans Glance.

## Banque d’images

L’onglet **Images** envoie des images (png, jpg, gif, webp, svg, ico, avif ; 5 Mo max) dans le dossier `GLANCE_ASSETS_DIR` (défaut : `<GLANCE_CONFIG_DIR>/assets`). Dans un monitor, le bouton image du champ « Icône » les propose, ce qui écrit `/assets/<nom>`.

Pour que Glance les serve, ajoute dans `glance.yml` (le dossier doit être celui de `GLANCE_ASSETS_DIR`, vu depuis Glance) :

```yaml
server:
  assets-path: /app/assets
```

Si ton préfixe d’URL diffère de `/assets`, règle `ASSETS_URL`.

## Déploiement

L’image `ghcr.io/aymericlefeyer/glance-admin:latest` est publiée à chaque push sur `main` par le workflow [`release.yml`](.github/workflows/release.yml) (tests, typecheck et build, puis image Docker). La stack est décrite dans [`docker-compose.yml`](docker-compose.yml) ; l’app écoute sur le port 8084 (`GLANCE_ADMIN_PORT` côté hôte).

Les fichiers sont lus et écrits en SSH, comme on le ferait à la main sur la machine de Glance :

| Variable | Rôle |
|---|---|
| `SSH_HOST` | machine (LXC) où tourne Glance — obligatoire |
| `SSH_PORT` | port SSH (défaut 22) |
| `SSH_USER` | utilisateur SSH — obligatoire |
| `GLANCE_CONFIG_DIR` | dossier de `glance.yml`, par ex. `/opt/glance_data` — obligatoire |
| `SSH_PRIVATE_KEY` | contenu de la clé privée, sans passphrase — obligatoire |
| `GLANCE_ASSETS_DIR` | dossier des images (défaut `<GLANCE_CONFIG_DIR>/assets`) |
| `ASSETS_URL` | préfixe des images côté Glance (défaut `/assets`) |
| `ADMIN_PASSWORD` | mot de passe (basic auth, identifiant libre) ; sans lui, pas d’authentification |
| `PORT` | port d’écoute dans le conteneur (défaut 8084) |
| `GLANCE_LOCAL_DIR` | dossier local à la place de SSH (développement) |

La clé est reconstruite dans `/tmp/ssh_key` au démarrage par [`docker-entrypoint.sh`](docker-entrypoint.sh), même si la variable a perdu ses sauts de ligne en route (elle peut aussi être donnée en base64) : aucun fichier à poser sur l’hôte. Les `known_hosts` sont gardés dans le volume `/data`.

**Sécurité.** Avec `ADMIN_PASSWORD`, toute l’interface et l’API demandent le mot de passe, sauf le logo et les favicons (`/logo.svg`, `/favicon.svg`, `/favicon.png`, `/apple-touch-icon.png`), servis sans mot de passe pour que le tableau de bord Glance puisse les afficher (et pour le healthcheck de l’image).

## API

Servie par le même serveur, sous `/api` :

| Route | Rôle |
|---|---|
| `GET /api/info`, `GET /api/storage` | stockage utilisé (SSH ou local) et son état |
| `GET /api/overview` | pages, colonnes, widgets et fichiers, tels que Glance les voit |
| `GET /api/status` | état des sites et de leurs icônes (`?refresh` pour revérifier) |
| `GET /api/files` ; `GET`, `POST`, `PUT /api/file` | liste, lecture, création et écriture d’un fichier YAML |
| `GET`, `PUT`, `POST`, `DELETE /api/monitors` | sections de monitors : lecture, modification, ajout, suppression |
| `POST /api/validate` | validation d’un texte YAML |
| `GET`, `POST`, `DELETE /api/assets` ; `GET /api/asset` | banque d’images |

## Développement

```bash
npm install
npm run dev        # serveur sur :8084 avec le jeu d’exemple ./sample + Vite sur :5173
npm test           # tests du serveur (node --test)
npm run typecheck  # TypeScript de l’interface
npm run build      # interface compilée dans dist/, servie par le serveur (npm start)
```

Le serveur Node (`server/`, sans framework) expose l’API ; l’interface est dans `web/` (React 19, Vite, Tailwind 4, [Vibe Design](https://github.com/AymericLeFeyer/vibe-design), CodeMirror pour l’éditeur YAML). `sample/` est une config Glance anonymisée pour le développement.
