# Notes sur le protocole (chantier client, contrat 2.5)

`shared/protocol.ts` et `shared/simulation.ts` font foi et n'ont pas été modifiés. Ce fichier dit
comment le client interprète le contrat là où il laisse un choix, puis liste les demandes de
changement pour la session de pilotage.

Les anciennes hypothèses du socle (vitesse, rayon, sémantique de `move`, canal de chat, limites,
codes de fermeture, compétences) sont toutes réglées par le contrat v2 : le client n'en garde aucune.

## 1. Interprétations du client (à valider)

| Sujet | Choix du client |
|---|---|
| Prédiction | `stepMovement` de `shared/simulation.ts`, un `move` = un tick. Écart nul mesuré contre le serveur factice, avec ou sans 100 ms de latence (`npm run smoke`). |
| Déplacement par le serveur | Sans `move` en attente (auto-combat, `move_to`), le joueur est affiché **interpolé** comme les autres entités ; il repasse en position prédite dès qu'une touche est enfoncée. Le passage d'un mode à l'autre est lissé. |
| Arrêt | À l'arrêt, un `move` de direction nulle puis plus rien (le serveur y relance l'auto-combat). |
| `move_to` | Envoyé au clic sur la mini-carte ou la carte agrandie. Refusé localement sur un obstacle. Le marqueur disparaît à l'arrivée (0,6 tuile), au premier `move` non nul, ou sur `rejected`. |
| `use_skill` | `self` : `target: null`. `enemy` : monstre sélectionné, sinon survolé (jamais un monstre `evading`), sinon `target: null` et le serveur choisit (cible de l'auto, sinon le plus proche à portée) ; s'il n'y a ni cible d'auto ni monstre à portée, rien n'est envoyé. `ally` : joueur sélectionné, sinon soi-même (son propre id). Verrouillée, en recharge ou en recharge globale (`globalCooldownUntil`) : refus affiché localement, rien n'est envoyé. |
| Barre de compétences | Les compétences du build de `SelfState.build` et le tronc commun de son rôle (`SkillInfo.build` nul), par `unlockLevel` puis dans l'ordre de `welcome.skills`, 6 au plus. L'ordre de la barre est indépendant de l'ordre de priorité de l'auto-combat. |
| Recharges | La barre montre la recharge globale sur les compétences prêtes. `cooldownsUntil`, `globalCooldownUntil` et `buffs[].until` sont en temps serveur : le client estime l'horloge serveur par `pong.serverTime` (+ demi aller-retour), ou à défaut par `snapshot.serverTime`. |
| `focus` | Monstre survolé, sinon monstre sélectionné (clic), sinon `null`. Envoyé seulement quand il change, au plus un toutes les 150 ms (le dernier état part toujours). Jamais un joueur ni un monstre mort. Un `rejected` sur `focus` n'est pas affiché. |
| Sélection des monstres | Depuis « tous », un clic sur un type ne garde que ce type ; une sélection vidée revient à `"all"` (le contrat n'a pas de « aucun » : on coupe l'auto-combat). Les types proposés sont ceux de `ZoneInfo.monsterTypes`. |
| Portes | Entités `kind: "gate"`, dessinées en arche bleue. Un clic envoie `move_to` vers la porte au lieu de la sélectionner ; `zone_change` remet l'affichage à zéro. |
| PNJ | Un clic sur un PNJ (`npcRole`) l'atteint par `move_to` ; sa fenêtre s'ouvre dès qu'on est à `NPC.range` (d'après le dernier instantané). Un déplacement manuel annule. Pas de barre de PV pour PNJ et portes. |
| Coffre | Fenêtre du gardien : sac et coffre côte à côte, clic = toute la pile, Maj + clic = une unité. Hors de portée, la fenêtre reste ouverte mais grisée. |
| Quêtes | Fenêtre (touche K, bouton « Quêtes ») visible partout : progression, récompense, temps avant la remise à zéro. « Rendre » seulement sur une quête terminée, actif près de la messagère. Pastille sur le bouton = quêtes à rendre. Le contrat ne donne pas le nom du monstre d'une quête : le client le prend dans les types de la zone, sinon dans une table locale (`MONSTER_NAMES`). |
| Quêtes automatisées (2.6) | « Prendre les quêtes » dans la fenêtre des quêtes, actif près de la messagère ; « Reprendre l'automatisation » quand on a repris la main. Encart « Quête du jour » à droite de l'écran (quête suivie, progression) : en pause, un clic envoie `quest_auto`. L'ordre des quêtes suit le niveau des monstres (`MONSTER_LEVELS`, comme le serveur). Le factice ne fait que chasser le monstre de la quête, sans changer de zone ni revenir rendre. |
| Barre de menus | Boutons Personnage, Inventaire, Boutique, Chasse, Quêtes en bas à droite (en plus des touches). |
| Build | Choisi dans le panneau personnage (C), deux puces par rôle (`set_build`) ; bouton désactivé et refus local tant que `inCombat`. Le cadre du joueur et le panneau de groupe affichent le build. |
| Garde-robe | `SelfState.wornElsewhere` s'affiche dans l'inventaire sous « Portés par d'autres builds » ; un clic équipe l'objet dans le build actif (`equip`). |
| Effets 2.5 | Soins sur la durée (`SelfState.hots`) affichés avec les renforts sous le cadre du joueur ; affaiblissements des monstres (`EntityState.debuffs`) sous leur nom (« −30 % attaque »). Le serveur factice garde un équipement commun à tous les builds et n'a ni zones réelles ni effets sur la durée. |
| Affichage 2.1 | Anneau orange sur la cible de l'auto-combat (`autoCombat.target`), monstre `evading` grisé avec la mention « rentre chez lui », renforts actifs sous le cadre du joueur, description dans l'infobulle des compétences, panneau personnage façon fenêtre de statut de Ragnarok (2.7 : six attributs « base + bonus », coût du cran suivant, + et Maj + clic pour +10, stats dérivées), `Sac (n / inventorySize)`, butin perdu (`loot.lost`) en notification. |
| Modifications d'auto-combat | Affichées tout de suite (« optimistes »), confirmées par le `self` suivant, annulées sur `rejected` ou au bout de 3 s sans confirmation. |
| Contrat 2.7 | Ratés (« Raté », « Esquive ! ») et critiques (« −40 ! ») en nombres flottants, nom de la compétence avec « … » au début d'une incantation, incantation et « Assis » sous le cadre du joueur. Touche V (ou Inser) : s'asseoir / se relever. `restBelowPct` réglable à côté de la potion automatique. Le serveur factice simplifie les formules. |
| `potionBelowPct` | Réglable (1 à 99 ou désactivé) dans l'onglet « ordre des compétences ». Le serveur boit la potion quand un monstre attaque le joueur sous ce seuil. |
| Potions | Bouton à droite de la barre de compétences et touche H : la potion utilisable de plus haut niveau requis (puis la plus chère) d'après `welcome.shop`. Clic sur un consommable dans l'inventaire : `use_item`. Recharge affichée d'après `itemCooldownUntil` ; sa durée totale est déduite du début observé. Aucune potion ou recharge : refus local, rien n'est envoyé. |
| Boutique | Fenêtre (touche B) : bourse, articles, quantités ×1 et ×10, boutons grisés si la monnaie manque (refus local `not_enough_currency`). |
| Paliers de chasse | Tableau de chasse (touche J) : types de la zone, cycle en cours, barre avec les quatre paliers, prochaine récompense. Seuils calculés avec les formules de `HuntInfo`. `hunt_reward` : notification et ligne dans le chat. |
| Inventaire | `inventory` = objets non équipés (comme le serveur) ; l'équipement porté vient de `SelfState.equipment`. Les nouveautés sont calculées par différence d'inventaire (quantité gagnée par `uid`), ce qui marche aussi quand `loot` porte l'uid d'une pile existante. |
| Groupe | Cadres des coéquipiers sous le cadre du joueur (niveau, nom, ♛ du chef, PV, zone s'il est ailleurs, × pour exclure si l'on est chef), bouton « Quitter le groupe ». Invitation reçue : bandeau Accepter / Refuser avec compte à rebours local de `PARTY.inviteTtlMs`. On invite par clic droit sur un joueur ou `/inviter Nom` ; `/quitter`, `/exclure Nom`, `/g texte` (onglet de chat « Groupe »). Refus évidents (non-chef, groupe plein, soi-même) signalés sans envoyer. Coéquipiers en vert dans le monde. La déconnexion oublie le groupe (le serveur le fait quitter). |
| Monstre attribué | `taggedBy` ni nul, ni soi, ni un coéquipier : couleur terne, nom grisé, mention « à *nom du joueur* » sous la barre de PV. |
| Entités mortes | Gardées à l'écran avec `hp = 0` (couchées, grises) jusqu'à `respawn`. |
| Textes | Nom et chat : caractères de contrôle retirés, espaces aux bords supprimés, longueur comptée en unités UTF-16 (`String.length`), la mesure la plus stricte, donc toujours acceptée si le serveur compte en points de code. Chat : seau à jetons local (`chatPerSecond`, `chatBurst`). |
| Débit | Sur `rate_limited`, les messages facultatifs (`ping`, `focus`, chat) sont suspendus pendant `retryAfterMs` (2 s s'il est absent). Les `move` continuent. |
| Fermetures | 4001 et 4003 : pas de reconnexion automatique (bouton « Recharger » ou « Reprendre ici »). 4002 : nouvel essai après `retryAfterMs` de l'erreur `server_full` si elle est arrivée, sinon délai exponentiel. 4004, 4005, 4006 et coupures : reconnexion avec délai exponentiel (1 s à 15 s). |

## 2. Demandes de changement du contrat

Les demandes 1 à 8 de la version précédente (types de monstres, cible de l'auto-combat, rôle,
recharge globale, `evading`, détail des attributs, unité des longueurs, cible `ally`) sont
satisfaites par le contrat 2.1 et intégrées.

Toujours ouverte :

1. **Comptes** (décision du propriétaire) : `hello` ne porte toujours qu'un nom et un jeton.
2. **Nom du monstre d'une quête** : `DailyQuest` ne porte que `monsterType` ; un champ `monsterName`
   éviterait la table locale `MONSTER_NAMES` (à reprendre à chaque nouveau monstre).
