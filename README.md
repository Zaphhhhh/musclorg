# MusclOrg

App de musculation bâtie autour d'un tableur : tu prévois tes cycles semaine par semaine, tu saisis ce que tu fais vraiment en mode entraînement, et les deux se lisent côte à côte.

## Ce qu'elle fait

- **Tableur** : une ligne par exercice, une colonne par semaine, avec séries, reps, charge prévue et perf réelle.
- **Ordre des semaines** : touche l'en-tête d'une semaine pour la déplacer vers la gauche ou la droite, avec ses séances et ses perfs. `=S3` suit la semaine visée, `prec` prend la nouvelle semaine précédente, et une cellule qui n'a plus de base garde sa valeur.
- **Dupliquer une séance** : le menu `⋯` d'une séance la recopie dans la semaine suivante, avec les mêmes charges ou en continuant la progression. La semaine est créée si besoin, une séance déjà faite n'est jamais remplacée.
- **Formules** : une cellule peut dépendre d'une autre (`+2,5`, `=réel+2,5`, `=L3*90%`).
- **Salles et équivalences** : un exercice peut avoir une autre charge, un autre pas ou un autre nom dans chaque salle.
- **Mode entraînement** : une série à la fois, perfs des deux dernières semaines ou des dernières fois dans la salle de ton choix, RPE ressenti, séries d'échauffement calculées, chrono de repos avec signal sonore, changement de salle en cours de séance, saisie possible sans réseau.
- **Saisie après coup** : dans le tableur, touche une case « Réel » ou « Noter » pour entrer une séance faite sans l'app, avec sa date et sa salle (`8/8/6` à `80`).
- **Options d'exercice** : jusqu'à 3 autres exercices par ligne du tableur, choisis d'office selon la salle ou d'un appui en séance. Un exercice absent de la liste se crée sur place. Chacun a sa progression (+2,5 kg après une séance réussie, réglable).
- **Remplacement du jour** : la machine est prise, tu changes d'exercice pour cette séance seulement. Le programme ne bouge pas et chaque exercice garde son historique.
- **Progrès** : charge max, 1RM estimé et volume par exercice, prévu contre réel sur un cycle, séries par muscle, journal des séances, poids de corps.
- **Stagnation** : un exercice sans progrès pendant 3 semaines d'entraînement est signalé à l'accueil, avec une séance de décharge ou une baisse de 10 % à appliquer au programme.
- **Cycles** : durée, décharges, copie d'un cycle en repartant des dernières charges atteintes, bilan de fin de cycle.
- **Export** : toutes les séries en CSV pour Excel, ou une sauvegarde complète en JSON, depuis le profil. Il n'y a pas encore d'import.

## Formules

| Écriture | Effet |
|---|---|
| `80` | Valeur fixe |
| `100/90/90` | Une valeur par série |
| `+2,5`, `+5%`, `x0,9` | À partir de la semaine précédente |
| `=réel+2,5` | À partir de ce qui a été fait |
| `=SI(réussi; réel+2,5; réel)` | Augmente seulement si toutes les séries prévues sont réussies |
| `=SI(ET(réussi; rpe<=8); réel+2,5; réel)` | Augmente si tout est réussi sans dépasser RPE 8 |
| `=SI(rreps>=12; réel+2,5; réel)` | Augmente quand chaque série atteint 12 reps |
| `=prec2+5`, `=S-2` | Deux semaines avant, décharges sautées ou comprises |
| `=precL3.réel` | Fait sur la ligne 3 la semaine précédente |
| `=prec.kg1` | Première série seulement |
| `=L3*90%` | Ligne 3, même semaine |
| `=S1*1,1`, `=L3S1` | Semaine 1, ou ligne 3 en semaine 1 |
| `=dern*85%` | Dernière fois que l'exercice apparaît plus haut ou avant |
| `=PR*80%` | Record de l'exercice |

Fonctions : `SI`, `ET`, `OU`, `MIN`, `MAX`, `MOYENNE`, `ARRONDI`. Grandeurs d'une cellule : `.kg`, `.reps`, `.series`, `.réel`, `.rreps`, `.rpe`, `.réussi`. Un numéro de série peut suivre `.kg`, `.reps`, `.réel`, `.rreps` et `.rpe`.

Si la cellule source prévoit des charges ou des reps différentes par série, la formule s'applique série par série : `+2,5` après `100/90/90` donne `102,5/92,5/92,5`.

Le bouton **Progression…** du tableur écrit ces formules à partir de menus, avec aperçu semaine par semaine.

`prec` et `réel` sautent les semaines de décharge. Tant qu'une séance n'est pas faite, `réel` suppose l'objectif atteint.

`rpe` est le RPE de la série la plus dure. Si la séance a été faite sans noter de RPE, il vaut 10 : la charge n'augmente pas à l'aveugle. Un exercice remplacé ce jour-là compte comme non réussi, sa charge reste donc la même.

## Poids du corps

Coche « Mon poids de corps compte dans la charge » dans la fiche d'un exercice (tractions, dips). Dans les graphiques, la détection de stagnation et le bilan, la charge devient poids du corps + lest, avec la pesée connue à la date de la séance. Le tableur continue d'afficher le lest seul.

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
| `npm test` | Moteur de formules, suivi et migrations |
| `npm run lint` | ESLint |
| `npm run build` | Types puis build de production |

`dev/schema_v1.sql` est reconstitué à partir des types de la v1. Ce n'est pas un export de la base de production.

## Déploiement

Vercel déploie à chaque push sur `main`. Les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` sont dans les réglages du projet Vercel.

Quand une version apporte une migration, dans cet ordre :

1. Coller le nouveau fichier de `supabase/` dans l'éditeur SQL de Supabase et l'exécuter (`migration_v2.sql`, puis `migration_v3.sql`, puis `migration_v4.sql`).
2. Pousser sur `main`.

Les migrations ne font qu'ajouter des tables et des colonnes. La version déjà en ligne continue de marcher dessus et les scripts peuvent être relancés. Dans l'autre sens, l'app affiche un écran qui demande la migration manquante.

## Base de données

```
programs > phases (cycles) > weeks > sessions > session_blocks
                                         |            |
                                   workout_logs > set_logs
exercises > exercise_variants < gyms
```

- `sessions.slot_key` et `session_blocks.row_key` relient la même séance et la même ligne d'une semaine à l'autre.
- `session_blocks.formulas` garde le texte des formules, avec des références de lignes stables.
- `session_blocks.alternatives` liste les options d'une ligne les salles où chacune est choisie d'office et sa progression.
- `set_logs.exercise_id` est rempli seulement quand une option ou un remplaçant a été fait à la place de l'exercice principal.
- `body_weights` garde une pesée par jour, la plus récente est recopiée dans `profiles.weight_kg`.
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
dev/           base locale et tests des migrations
supabase/      SQL à coller dans Supabase
```
