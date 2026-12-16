# Notes sur le protocole (chantier serveur, contrat 2.3)

`shared/protocol.ts` et `shared/simulation.ts` n'ont pas été modifiés. Ce document liste ce
que le serveur a dû interpréter faute de précision dans le contrat v2, et les changements
demandés à la session de pilotage.

## 1. Interprétations retenues (à valider)

### Connexion et messages

| Sujet | Choix du serveur |
|---|---|
| Validation stricte | Tout champ absent, en trop (y compris `token: null`, ou un champ inconnu dans `config` / `dir` / `pos`) ou de mauvais type donne `bad_message`, sans fermer. Trame binaire : `bad_message`. Au-delà de 4 Kio, la bibliothèque `ws` ferme (code 1009). |
| Avant `hello` | Tout autre message reçoit `bad_message`. Sans `hello` sous `LIMITS.helloTimeoutMs`, fermeture 4005. Second `hello` : `bad_message`. Les messages reçus pendant le chargement du personnage (entre `hello` et `welcome`) sont ignorés. |
| `hello.name` | `LIMITS.nameMin` à `nameMax` caractères après suppression des espaces aux bords, sans caractère de contrôle. Ignoré si le jeton retrouve un personnage. |
| `hello.token` | Inconnu : nouveau personnage avec un **nouveau** jeton émis par le serveur. Seule l'empreinte SHA-256 du jeton est stockée. |
| Double connexion | La nouvelle connexion reprend le personnage (état en mémoire), l'ancienne est fermée avec 4003. |
| Débit | Seau `messagesPerSecond` / `messagesBurst`. Message en trop ignoré, au plus une erreur `rate_limited` par seconde, avec `retryAfterMs` = délai avant le prochain jeton. Plus de 200 messages ignorés en 10 s : fermeture 4004. Chat : seau `chatPerSecond` / `chatBurst`, `rate_limited` avec `retryAfterMs`. |
| `server_full` | `retryAfterMs` = 30 000, puis fermeture 4002. Limite : 64 joueurs. |
| Arrêt | Sauvegarde de tous les personnages puis fermeture 4006. |
| `chat` | `zone` : joueurs de la zone ; `global` : tous les joueurs connectés. Une seule zone par serveur pour l'instant, donc les deux touchent les mêmes joueurs. L'expéditeur reçoit son propre message. |

### Boucle et déplacement

| Sujet | Choix du serveur |
|---|---|
| Boucle | Pas fixe de 50 ms ; chaque tick a une heure prévue et le minuteur rattrape les ticks en retard (minuteurs Windows à ~15,6 ms de granularité). Au-delà de 10 ticks de retard (machine en pause), le retard est abandonné. Test : 20 ± 2 ticks par seconde réelle. |
| `move` | File de `LIMITS.moveQueueMax`, un `move` consommé par tick et par joueur avec `stepMovement` de `shared/simulation.ts` (même résultat que la prédiction, testé). `seq` ≤ dernier reçu : ignoré. File pleine : les plus anciens sont jetés (jamais acquittés individuellement, l'`ackSeq` passe au-dessus). Mort : acquitté sans effet. |
| `ackSeq` | `seq` du dernier `move` consommé par un tick avant l'instantané, appliqué ou non (mort). 0 tant qu'aucun. |
| Reprise de l'auto | Un `move` nul relance l'auto au tick même. File vide sans `move` nul (paquet perdu, onglet en arrière-plan) : reprise après 4 ticks (200 ms). |
| `move_to` | Chemin A* 8 directions sans couper les coins, lissé en lignes droites ; suivi à `PLAYER_SPEED`. Annulé par un `move` non nul. Refus : `unreachable` (tuile bloquée, hors zone, enclavée), `dead`. Pendant un `move_to`, l'auto est suspendu ; il reprend à l'arrivée. |
| Positions | Arrondies à 0,001 dans les instantanés. Monstres : boîte de demi-côté 0,35. |

### Combat et auto-combat

| Sujet | Choix du serveur |
|---|---|
| Compétences et rôle | Le personnage n'utilise que les compétences du rôle de son préréglage actif, débloquées par son niveau. Autre rôle, niveau insuffisant ou compétence inconnue : `not_unlocked`. |
| Recharges | Recharge par compétence (`cooldownMs`) plus la recharge globale `GLOBAL_COOLDOWN_MS` : `cooldown`. `cooldownsUntil`, `globalCooldownUntil` (0 si aucune) et `buffs[].until` sont en temps serveur (`Date.now()`). `self` est renvoyé à chaque compétence lancée (recharge modifiée). |
| Cibles | `enemy` : un monstre vivant (pas de PvP), sinon `invalid_target`. `ally` : un joueur vivant ; `target: null` = soi. `self` : `target` ignoré. Portée entre centres, sans ligne de vue : `out_of_range`. |
| Formules | Dégâts = `base + attack × a + power × p`, puis `× 50 / (50 + défense)`, au moins 1. Soin = `base + heal × h`. Renfort : bonus temporaire d'une stat, compté dans `SelfState.stats`. |
| `use_skill` manuel | Exécuté à réception (pas au tick suivant), avant l'auto qui reprend au tick suivant. Hors de portée : refusé, le serveur ne s'approche pas tout seul. Rôle et niveau sont vérifiés avant la cible (`not_unlocked` d'abord). `enemy` avec `target: null` : la cible de l'auto-combat (même hors de portée, donc `out_of_range` possible), à défaut le monstre autorisé par le filtre, libre et le plus proche à portée. |
| En combat (`inCombat`) | Vrai moins de 5 s après avoir infligé ou reçu des dégâts (un soin ne compte pas). `self` est renvoyé quand la valeur change, et quand la cible de l'auto-combat change. |
| `set_role` | Refusé en combat (`in_combat`). Même rôle : accepté sans effet. Sinon : stats recalculées, renforts actifs retirés, cible de l'auto oubliée ; recharges et configuration d'auto gardées (l'ordre est filtré par rôle). |
| `evading` | Envoyé à `true` seulement pendant le retour d'un monstre, absent sinon. |
| `monsterTypes` | Un type par lettre d'apparition du plan, dans l'ordre du plan ; `minLevel` = `maxLevel` = niveau du type (un type n'a qu'un niveau pour l'instant). |
| `description` | Générée depuis l'effet de la compétence (`content/skills.ts`), chiffres compris. |
| `focus` | Cible prioritaire de l'auto, même attribuée à un autre joueur ou hors du filtre de types. Monstre inconnu ou mort : `invalid_target`. Effacé à la mort du monstre. |
| Choix de cible (auto) | 1) le focus ; 2) la cible en cours si elle reste valable ; 3) un monstre qui attaque le joueur (légitime défense, hors filtre) ; 4) le monstre autorisé le plus proche, libre ou attribué au joueur, et accessible (un monstre inaccessible est écarté 5 s). |
| Ordre des compétences | `skillOrder` filtré aux compétences utilisables (rôle actif, niveau) ; s'il est vide après filtrage, ordre par défaut du rôle (déblocage décroissant). Les compétences absentes de la liste ne sont pas utilisées. Identifiants inconnus acceptés (ignorés). |
| Conditions de l'auto | Offensive : cible à portée. Soin sur soi : PV < 75 %. Soin d'allié : l'allié le plus blessé à portée, sous 75 %. Renfort : en combat, s'il n'est pas déjà actif. Sinon, approche par le chemin jusqu'à la portée de la première compétence offensive de l'ordre. |
| Repos | Entre deux combats, l'auto n'engage pas de nouvelle cible sous 50 % des PV et attend d'être revenu à 90 % (régénération hors combat : 6 %/s après 3 s sans dégâts). Il se défend s'il est attaqué. |
| `potionBelowPct` | Auto-combat actif, PV sous le seuil, recharge des potions prête **et un monstre qui attaque le joueur** (hors de danger, la régénération est gratuite) : le serveur boit la potion la plus forte que le joueur possède et peut utiliser. Agit aussi pendant un déplacement manuel. |
| Monstres | Passifs. Frappés, ils poursuivent (chemin A*) et frappent leur dernier agresseur. Au-delà de 10 tuiles de leur point d'apparition, ou si l'agresseur meurt ou part, ils abandonnent : PV rendus, attribution levée, retour au point d'apparition, **inattaquables pendant le retour** (`invalid_target`), sinon un tireur à distance les ferait osciller à la limite. |
| Attribution | `taggedBy` = premier joueur qui inflige des dégâts. Levée à la mort, à l'abandon, ou quand ce joueur quitte la zone. XP et butin au seul attributaire, même si un autre achève le monstre. |
| Mort | Entité dans les instantanés avec `hp = 0` jusqu'à `respawn` (joueur : 5 s au point d'apparition de la zone, PV pleins ; monstre : 10 à 14 s selon le type). Aucune perte. L'auto reste actif. |

### Progression, objets

| Sujet | Choix du serveur |
|---|---|
| XP | Table d'XP de base de Ragnarok pre-renewal, taux x1 (contrat 2.7), niveau max 99. Facteur d'écart de niveau gardé (pleine jusqu'à 2 niveaux sous le joueur, −20 % par niveau au-delà, au moins 10 % ; +10 % par niveau pour un monstre plus fort, au plus +50 %). |
| `level_up` | Diffusé à la zone, une fois par niveau gagné. PV rendus. Les points d'attributs se déduisent du niveau (`attributePointsAt`). |
| `raise_attribute` | Coût croissant de Ragnarok (`attributeCost`), par build. Refus : `not_enough_points`, `attribute_max` (99). |
| Stats (2.7) | Formules pre-renewal (rAthena, réécrites) dans `src/combat/stats.ts` et `src/combat/damage.ts`. Métier de référence par build (PV, arme, ASPD de base) : Rempart et Valkyrie = croisé, Fils du tonnerre = chevalier, Chasseur = chasseur, Runiste = sorcier, Völva = prêtre. En attendant les types d'armes, l'arme portée compte comme l'arme du métier (arc pour le Chasseur, etc.). |
| Attaque normale, incantation | La compétence `basic` de chaque build part au rythme de l'ASPD, sans recharge globale, peut rater (`miss`) ou être critique (`damage.crit`). Incantation = `castMs` × `castPct` % ; un déplacement l'annule, les coups non. |
| Régénération, assis | VIT/5 + PV max/200 toutes les 6 s (3 s assis). `sit` ; le joueur se relève s'il bouge, agit ou est frappé. L'auto-combat s'assoit hors combat sous `restBelowPct` jusqu'à tous ses PV. |
| Nouveau joueur | Arme de départ portée (lame, ou baguette pour Runiste et Völva), comme le couteau du novice de Ragnarok ; 48 points à répartir. |
| Inventaire | `inventory` = objets **non équipés** ; les objets portés sont dans `SelfState.equipment`. 100 entrées. Composants et âmes s'empilent par définition (l'uid de la pile reste stable). |
| `loot` | Envoyé au seul attributaire ; pour une pile, l'objet porte l'uid de la pile et la quantité **reçue**. Suivi d'un `inventory` complet au même tick. Inventaire plein : un objet non empilable est perdu et listé dans `loot.lost` (le `loot` part même si rien n'a été reçu). |
| `equip` / `unequip` | `equip` d'un objet de l'inventaire ; l'objet déjà porté y retourne. `unequip` refusé si l'emplacement est vide ou l'inventaire plein. Refus : `invalid_item` (emplacement vide, objet invalide) ou `inventory_full`. Pas de niveau requis. Renvoie `self` et `inventory`. |
| Rareté | Équipement commun (1 bonus) ou peu commun (2 bonus plus gros). Les âmes sont `rare` ou `epic`, sans effet pour l'instant. |
| Rôle | Les nouveaux personnages sont `striker`, puis changent par `set_role` (sauvegardé). |
| Identifiants | Joueur : `p<id du personnage en base>`, stable. Monstre : `m<n>`, stable jusqu'au redémarrage (le même monstre réapparaît sous le même id). Objet : UUID. |

### Potions, boutique, paliers de chasse (contrat 2.2)

| Sujet | Choix du serveur |
|---|---|
| Potions | Gorgée d'hydromel (100 PV, niveau 1), Corne d'hydromel (250 PV, niveau 10), Hydromel de Heiðrún (500 PV, niveau 20). Recharge commune de 10 s, sans recharge globale. `use_item` exécuté à réception. Le soin est plafonné aux PV manquants (`event heal` avec `item`, `source` = celui qui boit). |
| Boutique | Prix 10, 40 et 90 ◉. Achat tout ou rien : monnaie puis place vérifiées avant (une pile existante ne prend pas de place). Refus : `invalid_item`, `not_enough_currency`, `inventory_full`, `dead`. Renvoie `self` et `inventory`. |
| Paliers de chasse | Comptés à la mort du monstre, pour l'attributaire seul (comme l'XP). Cycle de 150 victoires (âme rare) ou 250 (âme épique), +25 % à chaque cycle ; paliers à 25, 50, 75 et 100 % : Alliage ou Renfort d'armure, 35 × niveau en ◉, monnaie de chasse, âme du monstre. `hunt_reward` envoyé au joueur seul ; inventaire plein : l'objet est perdu et listé dans `lost`. |
| Persistance | `characters.hunts` (JSONB, migration 3). Monnaies et potions dans les colonnes et la table existantes. |

### Groupes (contrat 2.3)

| Sujet | Choix du serveur |
|---|---|
| Identité | Les membres sont désignés par leur identifiant d'entité `p<id du personnage>`, stable d'une zone à l'autre. Les groupes vivent dans la passerelle (`party.ts`), communs à toutes les zones ; chaque simulation les lit pour le partage. |
| Noms | `party_invite`, `party_answer` : nom comparé sans la casse parmi les joueurs en ligne ; deux personnages du même nom : le premier trouvé. `party_kick` : nom cherché parmi les membres du groupe. |
| Invitations | Plusieurs invitations reçues possibles, une par inviteur. Entrer dans un groupe fait tomber les autres (`party_declined` à leurs inviteurs), de même un groupe plein ou un chef qui part. Une invitation sans groupe crée le groupe à l'acceptation. |
| État `party` | Envoyé aux membres touchés à chaque changement, puis vérifié 4 fois par seconde (PV, niveau, rôle, zone) et renvoyé seulement s'il a changé. Un membre mort a `hp = 0`. |
| Partage | Membres proches : même zone, vivants, à `PARTY.shareRange` tuiles du monstre ; celui qui l'a attribué compte toujours, même mort ou loin. Un monstre attribué à un membre est libre pour tout le groupe (auto-combat, cible par défaut, `inCombat`). |
| `chat` `party` | Hors groupe : `rejected` `no_party`. |

### Zones et portes

| Sujet | Choix du serveur |
|---|---|
| Zones | Une simulation par zone dans le même processus, toutes au même pas (compteurs de ticks égaux). Instantanés, événements et chat `zone` ne concernent que la zone du joueur ; `global` touche tout le monde. |
| Portes | Tuiles de sol marquées d'un chiffre au bord des cartes. Entrer sur une porte (pas y rester) envoie `zone_change` puis `self`, et place le joueur à côté de la porte d'arrivée. Un joueur K.O. ne passe pas. La file des `move`, `ackSeq` et les recharges suivent le joueur. |
| Affichage des portes | Contrat 2.4 : chaque porte est une entité `kind: "gate"` immobile (`id` `gate<n>`, `gateTo`, nom « Vers *zone* », `hp` = `maxHp` = 1, niveau 0) dans les instantanés. |
| Ville | Askheimr (`town`), zone sûre sans monstres, une porte vers chaque zone de chasse ; les nouveaux personnages y démarrent. PNJ (`kind: "npc"`, `npcRole`) placés par une majuscule du plan (`content/zones.ts`), sur une tuile de sol. |
| Coffre | 100 entrées par personnage (`config.player.storageSlots`), mêmes règles d'empilement que l'inventaire. Dépôt partiel d'une pile : la partie déposée prend un nouvel uid (sauf fusion avec une pile du coffre). Sauvegardé dans `items` avec `in_storage = true` (migration 4). |
| Quêtes journalières | Données au chargement du personnage et à la première victoire après minuit (heure de Paris), pour son niveau à ce moment ; la récompense en monnaie est fixée à ce niveau. Monstres et victoires demandées viennent de `content/quest-kills.ts`, généré au bot par `npm run quest-calibrate` (environ 10 min d'auto-combat seul par quête, potions comprises ; un monstre qu'un rôle ne bat pas seul est écarté). À relancer après tout changement d'équilibrage des monstres ou des rôles. XP de la récompense = 10 × XP de base du monstre, sans facteur de niveau. Sauvegardées en JSON dans `characters.quests`. |
| Quêtes automatisées (2.6) | `quest_take` auprès de Sigrún (portée `NPC.range`) : les victoires ne comptent qu'après, et l'automatisation démarre. Elle suit la quête non rendue du monstre le plus faible : itinéraire par les portes (`gateToward`, plus court en nombre de portes), chasse de ce seul monstre (remplace le filtre de l'auto-combat, mêmes compétences et potions), retour en ville, rendu à moins de `NPC.range - 0,5` ; tout rendu, arrêt en ville. Coupée par `move` non nul, `move_to`, `use_skill`, `auto_toggle`, `auto_config` ; relancée par `quest_auto`. Un rendu refusé (sac plein) renvoie `rejected` sur `quest_claim` et coupe l'automatisation. `taken` et `auto` sont sauvegardés dans le JSON `characters.quests` (pas de migration) ; une ligne d'avant le 2.6 compte comme prise. |
| Connexion | Le personnage revient dans la zone sauvegardée ; zone inconnue : zone de départ. |
| Mort | Réapparition au point d'apparition de la zone où l'on est mort. |

## 2. Demandes de changement du contrat

Satisfaites par le contrat 2.1 et intégrées : changement de rôle (`set_role`), types de monstres
de la zone, monstre qui rentre (`evading`), inventaire plein (`inventory_full`, `loot.lost`),
renforts visibles (`buffs`), description des compétences. Satisfaites par le contrat 2.2 : potions
(`use_item`), boutique (`buy`), paliers de chasse.

Toujours ouvertes :

1. **Fréquence de `self`** : renvoyé à chaque compétence lancée, à chaque entrée ou sortie de
   combat et à chaque changement de cible de l'auto. Suffisant à 30 joueurs ; plus tard, un
   message léger `{ t: "cooldown"; skill; until }` ou des deltas de `self`.
2. **Instantanés complets** : chaque `snapshot` contient toutes les entités de la zone (~25
   monstres + joueurs). Suffisant pour l'instant ; un jour, deltas ou filtrage par distance.
