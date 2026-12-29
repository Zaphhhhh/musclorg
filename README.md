# MusclOrg

App de musculation bâtie autour d'un tableur : tu prévois tes cycles semaine par semaine, tu saisis ce que tu fais vraiment en mode entraînement, et les deux se lisent côte à côte.

## Ce qu'elle fait

- **Tableur** : une ligne par exercice, une colonne par semaine, avec séries, reps, charge prévue et perf réelle.
- **Formules** : une cellule peut dépendre d'une autre (`+2,5`, `=réel+2,5`, `=L3*90%`).
- **Salles et équivalences** : un exercice peut avoir une autre charge, un autre pas ou un autre nom dans chaque salle.
- **Mode entraînement** : une série à la fois, perfs des deux dernières semaines série par série, chrono de repos, changement de salle en cours de séance, saisie possible sans réseau.
- **Progrès** : charge max, 1RM estimé et volume par exercice, prévu contre réel sur un cycle, séries par muscle, journal des séances.
- **Cycles** : durée, décharges, copie d'un cycle en repartant des dernières charges atteintes.

## Formules

| Écriture | Effet |
|---|---|
| `80` | Valeur fixe |
| `100/90/90` | Une valeur par série |
| `+2,5`, `+5%`, `x0,9` | À partir de la semaine précédente |
| `=réel+2,5` | À partir de ce qui a été fait |
| `=SI(réussi; réel+2,5; réel)` | Augmente seulement si toutes les séries prévues sont réussies |
| `=SI(rreps>=12; réel+2,5; réel)` | Augmente quand chaque série atteint 12 reps |
| `=prec2+5`, `=S-2` | Deux semaines avant, décharges sautées ou comprises |
| `=precL3.réel` | Fait sur la ligne 3 la semaine précédente |
| `=prec.kg1` | Première série seulement |
| `=L3*90%` | Ligne 3, même semaine |
| `=S1*1,1`, `=L3S1` | Semaine 1, ou ligne 3 en semaine 1 |
| `=dern*85%` | Dernière fois que l'exercice apparaît plus haut ou avant |
| `=PR*80%` | Record de l'exercice |

Fonctions : `SI`, `ET`, `OU`, `MIN`, `MAX`, `MOYENNE`, `ARRONDI`. Grandeurs d'une cellule : `.kg`, `.reps`, `.series`, `.réel`, `.rreps`, `.réussi`. Un numéro de série peut suivre `.kg`, `.reps`, `.réel` et `.rreps`.

Si la cellule source prévoit des charges ou des reps différentes par série, la formule s'applique série par série : `+2,5` après `100/90/90` donne `102,5/92,5/92,5`.

Le bouton **Progression…** du tableur écrit ces formules à partir de menus, avec aperçu semaine par semaine.

`prec` et `réel` sautent les semaines de décharge. Tant qu'une séance n'est pas faite, `réel` suppose l'objectif atteint.

## Équivalences entre salles

Le programme est écrit dans une seule unité, les « charges du programme ». Pour chaque salle :

```
charge en salle = charge du programme × ratio + décalage, arrondie au pas de la salle
```

Une séance faite ailleurs est ramenée aux charges du programme avant d'alimenter les formules et les graphiques. Si la charge prévue en salle a été tenue, l'objectif exact est repris : l'arrondi ne fait pas dériver la progression.

## Lancer en local

```bash
npm install
npm run dev
```

Il faut un fichier `.env` à la racine (non commité) :

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=xxxxx
```

Pour essayer sans toucher à la vraie base :

```bash
npm run dev:local
```

Cette commande lance l'app avec un Postgres en mémoire (PGlite) rempli de données d'exemple. Tout est perdu à l'arrêt. Le compte de test est dans `dev/seed_v1.sql`.

| Commande | Rôle |
|---|---|
| `npm test` | Moteur de formules et migration |
| `npm run lint` | ESLint |
| `npm run build` | Types puis build de production |

`dev/schema_v1.sql` est reconstitué à partir des types de la v1. Ce n'est pas un export de la base de production.

## Déploiement

Vercel déploie à chaque push sur `main`. Les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` sont dans les réglages du projet Vercel.

Pour passer de la v1 à la v2, dans cet ordre :

1. Coller `supabase/migration_v2.sql` dans l'éditeur SQL de Supabase et l'exécuter.
2. Pousser sur `main`.

La migration ne fait qu'ajouter des tables et des colonnes. La v1 continue de marcher dessus et le script peut être relancé. Dans l'autre sens, la v2 affiche un écran qui demande la migration.

## Base de données

```
programs > phases (cycles) > weeks > sessions > session_blocks
                                         |            |
                                   workout_logs > set_logs
exercises > exercise_variants < gyms
```

- `sessions.slot_key` et `session_blocks.row_key` relient la même séance et la même ligne d'une semaine à l'autre.
- `session_blocks.formulas` garde le texte des formules, avec des références de lignes stables.
- `set_logs.planned_*` fige l'objectif au moment de la séance : modifier le programme ensuite ne réécrit pas l'historique.

Toutes les tables sont protégées par Row Level Security.

## Organisation du code

```
src/
  sheet/       moteur de formules et tableur
  store/       données en mémoire, file d'envoi hors ligne, actions
  lib/         salles, historique, formats
  pages/       une page par route
  components/  briques d'interface
dev/           base locale et tests de la migration
supabase/      SQL à coller dans Supabase
```
