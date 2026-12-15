/**
 * Valeurs de réglage du serveur, toutes au même endroit.
 *
 * Ce sont des valeurs de socle technique, volontairement simples :
 * le gameplay définitif (classes, monstres, équilibrage) n'est pas encore décidé.
 */

export const config = {
  network: {
    /** Port d'écoute par défaut (surchargé par la variable d'environnement PORT). */
    defaultPort: 8080,
    /** Taille maximale d'une trame entrante, en octets. */
    maxPayloadBytes: 4096,
    /** Délai laissé au client pour envoyer `hello` après connexion, en ms. */
    helloTimeoutMs: 10_000,
    /** Nombre maximal de joueurs connectés en même temps. */
    maxPlayers: 64,
  },

  rateLimit: {
    /** Seau à jetons : messages par seconde autorisés en régime continu. */
    messagesPerSecond: 30,
    /** Rafale maximale (capacité du seau). */
    burst: 60,
    /** Messages de chat par seconde (seau séparé, plus strict). */
    chatPerSecond: 1,
    chatBurst: 5,
    /** Intervalle minimal entre deux erreurs `rate_limited` envoyées au même client, en ms. */
    errorCooldownMs: 1000,
    /** Au-delà de ce nombre de messages rejetés dans la fenêtre, la connexion est fermée. */
    kickAfterDropped: 200,
    dropWindowMs: 10_000,
  },

  player: {
    /** Vitesse de déplacement, en tuiles par seconde. */
    speed: 4,
    /** Demi-largeur de la boîte de collision, en tuiles. */
    radius: 0.3,
    maxHp: 100,
    /** Dégâts d'une attaque. */
    attackDamage: 10,
    /** Portée d'attaque (distance entre centres), en tuiles. */
    attackRange: 1.5,
    /** Temps minimal entre deux attaques, en secondes. */
    attackCooldown: 0.8,
    /** Délai avant réapparition après la mort, en secondes. */
    respawnDelay: 5,
  },

  monster: {
    name: "Créature d'essai",
    speed: 1.5,
    radius: 0.35,
    maxHp: 40,
    attackDamage: 6,
    attackRange: 1.2,
    attackCooldown: 1.2,
    respawnDelay: 10,
    /** Rayon d'errance autour du point d'apparition, en tuiles. */
    wanderRadius: 4,
    /** Durée d'une phase d'errance (marche ou pause), en secondes : [min, max]. */
    wanderPhase: [1, 3] as [number, number],
    /** Distance au point d'apparition au-delà de laquelle le monstre abandonne sa cible. */
    leashDistance: 10,
  },

  chat: {
    maxLength: 200,
  },

  name: {
    minLength: 1,
    maxLength: 16,
  },

  persistence: {
    /** Sauvegarde périodique des personnages connectés, en ms. */
    autosaveMs: 15_000,
  },
} as const;
