# Notes sur le protocole (chantier client, contrat v2)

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
| `use_skill` | `self` : `target: null`. `enemy` : monstre sélectionné, sinon survolé, sinon le plus proche **à portée** (non attribué à un autre de préférence) ; s'il n'y en a aucun, rien n'est envoyé. `ally` : joueur sélectionné, sinon soi-même (son propre id). Verrouillée (`unlockLevel`) ou en recharge (`cooldownsUntil`) : refus affiché localement, rien n'est envoyé. |
| Barre de compétences | Les compétences du rôle de `SelfState.role`, par `unlockLevel` puis dans l'ordre de `welcome.skills`, 6 au plus. L'ordre de la barre est indépendant de l'ordre de priorité de l'auto-combat. |
| Recharges | `cooldownsUntil` est en temps serveur : le client estime l'horloge serveur par `pong.serverTime` (+ demi aller-retour), ou à défaut par `snapshot.serverTime`. |
| `focus` | Monstre survolé, sinon monstre sélectionné (clic), sinon `null`. Envoyé seulement quand il change, au plus un toutes les 150 ms (le dernier état part toujours). Jamais un joueur ni un monstre mort. Un `rejected` sur `focus` n'est pas affiché. |
| Sélection des monstres | Depuis « tous », un clic sur un type ne garde que ce type ; une sélection vidée revient à `"all"` (le contrat n'a pas de « aucun » : on coupe l'auto-combat). Les types proposés sont ceux **vus dans les instantanés** de la zone (voir demande 2). |
| Modifications d'auto-combat | Affichées tout de suite (« optimistes »), confirmées par le `self` suivant, annulées sur `rejected` ou au bout de 3 s sans confirmation. |
| `potionBelowPct` | Réglable (1 à 99 ou désactivé) dans l'onglet « ordre des compétences ». Le vrai serveur l'accepte sans effet tant qu'il n'y a pas de potions. |
| Inventaire | `inventory` = objets non équipés (comme le serveur) ; l'équipement porté vient de `SelfState.equipment`. Les nouveautés sont calculées par différence d'inventaire (quantité gagnée par `uid`), ce qui marche aussi quand `loot` porte l'uid d'une pile existante. |
| Monstre attribué | `taggedBy` ni nul ni égal à `you` : couleur terne, nom grisé, mention « à *nom du joueur* » sous la barre de PV. |
| Entités mortes | Gardées à l'écran avec `hp = 0` (couchées, grises) jusqu'à `respawn`. |
| Textes | Nom et chat : caractères de contrôle retirés, espaces aux bords supprimés, longueur comptée en unités UTF-16 (`String.length`), la mesure la plus stricte, donc toujours acceptée si le serveur compte en points de code. Chat : seau à jetons local (`chatPerSecond`, `chatBurst`). |
| Débit | Sur `rate_limited`, les messages facultatifs (`ping`, `focus`, chat) sont suspendus pendant `retryAfterMs` (2 s s'il est absent). Les `move` continuent. |
| Fermetures | 4001 et 4003 : pas de reconnexion automatique (bouton « Recharger » ou « Reprendre ici »). 4002 : nouvel essai après `retryAfterMs` de l'erreur `server_full` si elle est arrivée, sinon délai exponentiel. 4004, 4005, 4006 et coupures : reconnexion avec délai exponentiel (1 s à 15 s). |

## 2. Demandes de changement du contrat

Par ordre d'importance :

1. **Types de monstres de la zone** (même demande que le serveur, `server/NOTES-PROTOCOLE.md`) :
   l'onglet « monstres » et les puces de sélection ne connaissent que les types déjà **vus vivants**
   dans les instantanés ; un type dont tous les monstres sont morts ou loin n'apparaît pas encore.
   Proposition : `ZoneInfo.monsterTypes: { id: MonsterTypeId; name: string; minLevel: number; maxLevel: number }[]`.
2. **Cible courante de l'auto-combat** : le client ne sait pas quel monstre l'auto-combat attaque.
   Il ne peut ni le montrer (anneau) ni l'utiliser comme cible par défaut d'une compétence
   manuelle. Proposition : `SelfState.autoCombat.target: EntityId | null`, ou accepter
   `use_skill` `enemy` avec `target: null` = « la cible de l'auto-combat ».
3. **Changer de rôle / préréglage** (même demande que le serveur) : sans message, la barre de
   compétences ne montre qu'un rôle. Proposition : `{ t: "set_role"; role: Role }`.
4. **Recharge globale** : le serveur impose 0,5 s entre deux compétences, ce que le contrat ne dit
   pas. Le client l'apprend par `rejected cooldown`. Proposition : publier
   `GLOBAL_COOLDOWN_MS` dans `shared/` ou l'inclure dans `cooldownsUntil` (clé réservée).
5. **Monstre inattaquable** (même demande que le serveur) : `EntityState.evading?: boolean` pour
   griser un monstre qui rentre chez lui, plutôt qu'un `rejected invalid_target` inexpliqué.
6. **Statistiques et attributs** : `assign_points` prend un `StatName` et `SelfState.stats` donne
   des valeurs totales. Le panneau ne peut pas montrer ce que vaut un point (+8 PV, +1 attaque…)
   ni la part des points, du niveau et de l'équipement. Proposition :
   `SelfState.assigned: Record<StatName, number>` et une constante publiée `POINT_VALUE`.
7. **Longueur des textes** : préciser l'unité de `LIMITS.nameMax` et `chatMax` (unités UTF-16
   ou points de code). Le client compte en UTF-16, le plus strict.
8. **Cible `ally`** : préciser si `target: null` ou son propre id désigne soi-même (le serveur
   accepte les deux ; le client envoie son id).
9. **Comptes** (décision du propriétaire, toujours ouverte) : `hello` ne porte toujours qu'un nom
   et un jeton.
