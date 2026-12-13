# glance-admin

[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.5.2-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)

Interface de gestion pour [Glance](https://github.com/glanceapp/glance) : édition des fichiers YAML
de config (comme en SSH à la main) et formulaire propre pour les widgets `monitor`. L'interface suit
[Vibe Design](https://github.com/AymericLeFeyer/vibe-design) (thème « salle de contrôle », sombre et clair).

- **Contrôle** (accueil) : la carte du tableau de bord Glance (chaque page en petit écran, ses colonnes et ses
  widgets à leur place ; les sites des monitors en points verts, orange s'ils sont lents, rouges s'ils ne répondent pas),
  « En bref » (services, réactivité, icônes, config, stockage) et trois indices : disponibilité, icônes, santé de la config.
  Un clic sur une page, un widget ou un site ouvre son détail, avec les liens pour le modifier.
- **Monitors** : tableau WYSIWYG de toutes les sections (`type: monitor`), aperçu des icônes, état de chaque site,
  glisser-déposer, ajout/suppression de sites et de sections, édition des sites (titre, URL, icône, options avancées).
  Les commentaires et la mise en forme du YAML sont conservés.
- **Images** : la banque d'images (voir plus bas).
- **Fichiers YAML** : vrai éditeur de code (CodeMirror) : coloration, validation en direct, autocomplétion des widgets
  et options Glance, aux couleurs du thème clair ou sombre. Plusieurs `$include` dans une même liste sont acceptés, comme dans Glance.
- Écriture en place + sauvegarde `fichier.yml.bak`, détection de modification concurrente.
  Glance recharge sa config tout seul.

L'état des sites est vérifié par le serveur, en lecture seule, comme le fait Glance : `GET` sur `check-url`
(sinon `url`), délai `timeout` (3 s par défaut, 5 s au plus), `allow-insecure` et `alt-status-codes` respectés ;
le résultat est gardé une minute. Les icônes sont vérifiées aussi (CDN des préfixes `si:`, `sh:`, `di:`, `mdi:`, URL, banque d'images).

Accès aux fichiers : SSH (`SSH_HOST`, `SSH_PORT`, `SSH_USER`, `GLANCE_CONFIG_DIR`, clé) — voir
`docker-compose.yml`. Mot de passe optionnel (`ADMIN_PASSWORD`, basic auth) ; le logo (`/logo.svg`, `/favicon.svg`,
`/favicon.png`) reste servi sans mot de passe pour que le tableau de bord Glance puisse l'afficher.

## Développement

```bash
npm install
npm run dev        # serveur sur :8084 avec le jeu d'exemple ./sample + Vite sur :5173
npm test           # tests du serveur (node --test)
npm run typecheck  # TypeScript de l'interface
npm run build      # interface compilée dans dist/, servie par le serveur (npm start)
```

Le serveur Node (`server/`, sans framework) expose l'API ; l'interface est dans `web/` (React 19, Vite, Tailwind 4,
Vibe Design, CodeMirror pour l'éditeur YAML). `sample/` est une config Glance anonymisée pour le développement.

## Banque d'images

L'onglet **Images** envoie des images (png, jpg, gif, webp, svg, ico, avif ; 5 Mo max) dans le dossier
`GLANCE_ASSETS_DIR` du LXC (défaut : `<GLANCE_CONFIG_DIR>/assets`). Dans un monitor, le bouton image du champ
« Icône » les propose, ce qui écrit `/assets/<nom>`.

Pour que Glance les serve, ajoute dans `glance.yml` (le dossier doit être celui de `GLANCE_ASSETS_DIR`, vu depuis Glance) :

```yaml
server:
  assets-path: /app/assets
```

Si ton préfixe d'URL diffère de `/assets`, règle `ASSETS_URL`.
