/**
 * Valeurs de réglage techniques du serveur, toutes au même endroit.
 *
 * Les limites publiées (débits, longueurs, file des `move`) viennent du contrat
 * (`LIMITS` dans `shared/protocol.ts`) et ne sont pas recopiées ici.
 * Le contenu de jeu (monstres, objets, compétences, progression) est dans `src/content/`.
 */

export const config = {
  network: {
    /** Port d'écoute par défaut (surchargé par la variable d'environnement PORT). */
    defaultPort: 8080,
    /** Taille maximale d'une trame entrante, en octets (4 Kio, voir le contrat). */
    maxPayloadBytes: 4096,
    /** Nombre maximal de joueurs connectés en même temps. */
    maxPlayers: 64,
    /** Délai conseillé avant de réessayer quand le serveur est plein, en ms. */
    serverFullRetryMs: 30_000,
  },

  rateLimit: {
    /** Intervalle minimal entre deux erreurs `rate_limited` envoyées au même client, en ms. */
    errorCooldownMs: 1000,
    /** Au-delà de ce nombre de messages rejetés dans la fenêtre, la connexion est fermée (4004). */
    kickAfterDropped: 200,
    dropWindowMs: 10_000,
  },

  loop: {
    /** Nombre maximal de ticks rattrapés d'un coup ; au-delà, le retard est abandonné. */
    maxCatchUpTicks: 10,
  },

  player: {
    /** Délai avant réapparition après la mort, en secondes : seul coût d'une mort, pas de perte d'XP (choix de Gauthier, 18/12/2026). */
    respawnDelay: 30,
    /** Le joueur reste « en combat » (bloque `set_role`) ce temps après avoir frappé ou été frappé, en secondes. */
    combatWindow: 5,
    /**
     * File de `move` vide sans `move` nul reçu (paquet perdu, onglet en arrière-plan) :
     * l'auto-combat reprend après ce nombre de ticks.
     */
    autoResumeTicks: 4,
    /** Capacité de l'inventaire, en entrées (une pile de composants = une entrée). */
    inventorySlots: 100,
    /** Capacité du coffre (gardien en ville), en entrées. */
    storageSlots: 100,
  },

  monster: {
    /** Rayon d'errance autour du point d'apparition, en tuiles. */
    wanderRadius: 3,
    /** Durée d'une phase d'errance (marche ou pause), en secondes : [min, max]. */
    wanderPhase: [1.5, 4] as [number, number],
    /** Demi-côté de la boîte de collision d'un monstre, en tuiles. */
    radius: 0.35,
  },

  boss: {
    /** Un boss apparaît à plus de cette distance (tuiles) de l'arrivée des joueurs et des portes. */
    spawnClearance: 10,
    /** Un serviteur qui s'éloigne de son boss au-delà de cette distance (tuiles) revient vers lui. */
    escortLeash: 3,
    /** Serviteurs appelés en cercle autour du boss, à cette distance (tuiles). */
    escortRing: 1.5,
  },

  auto: {
    /** Recalcul du chemin vers une cible mobile, en secondes. */
    repathInterval: 0.5,
    /** Un monstre jugé inaccessible est ignoré pendant ce temps, en secondes. */
    unreachableCooldown: 5,
    /** Le soutien soigne automatiquement un allié sous cette fraction de ses PV. */
    healBelow: 0.75,
    /** Marge retirée à la portée pour s'arrêter franchement à portée, en tuiles. */
    rangeMargin: 0.2,
    /**
     * Combat vain : après `futileWindow` secondes contre un monstre qui l'attaque, l'auto-combat le lâche s'il lui a
     * retiré moins de `futileMinPct` % de ses PV max par minute (plus de 5 min pour le tuer : mage dont le seul sort
     * est résisté, par exemple). Il l'ignore ensuite `futileCooldown` secondes et s'en éloigne pour chasser ailleurs.
     */
    futileWindow: 60,
    futileMinPct: 20,
    futileCooldown: 120,
  },

  pathfinding: {
    /** Nombre maximal de tuiles explorées par recherche (borne le coût CPU). */
    maxExpanded: 4000,
  },

  persistence: {
    /** Sauvegarde périodique des personnages connectés, en ms. */
    autosaveMs: 15_000,
  },
} as const;
