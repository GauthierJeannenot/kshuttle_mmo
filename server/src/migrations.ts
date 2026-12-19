/**
 * Migrations du schéma PostgreSQL, appliquées dans l'ordre au démarrage.
 *
 * Règle : une migration publiée ne se modifie plus ; tout changement de schéma
 * ajoute une nouvelle entrée à la fin de `MIGRATIONS`.
 */

import type pg from "pg";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "personnages du socle",
    // IF NOT EXISTS : les bases créées par le socle (avant les migrations) ont déjà cette table.
    sql: `
      CREATE TABLE IF NOT EXISTS characters (
        id          BIGSERIAL PRIMARY KEY,
        token_hash  TEXT NOT NULL UNIQUE,
        name        TEXT NOT NULL,
        zone        TEXT NOT NULL,
        x           DOUBLE PRECISION NOT NULL,
        y           DOUBLE PRECISION NOT NULL,
        hp          INTEGER NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    version: 2,
    name: "boucle de base : progression, auto-combat, objets",
    sql: `
      ALTER TABLE characters
        ADD COLUMN level          INTEGER NOT NULL DEFAULT 1,
        ADD COLUMN xp             INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN role           TEXT    NOT NULL DEFAULT 'striker',
        ADD COLUMN allocated      JSONB   NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN unspent_points INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN currency       BIGINT  NOT NULL DEFAULT 0,
        ADD COLUMN hunt_currency  BIGINT  NOT NULL DEFAULT 0,
        ADD COLUMN auto_enabled   BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN auto_config    JSONB;

      -- Objets d'un personnage : inventaire (equipped_slot NULL) ou équipement.
      -- Nom, sorte et emplacement viennent de la définition (content/items.ts) au chargement.
      CREATE TABLE items (
        uid           TEXT PRIMARY KEY,
        character_id  BIGINT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        def           TEXT NOT NULL,
        rarity        TEXT NOT NULL,
        quantity      INTEGER NOT NULL CHECK (quantity > 0),
        stats         JSONB,
        equipped_slot TEXT,
        position      INTEGER NOT NULL,
        UNIQUE (character_id, equipped_slot)
      );
      CREATE INDEX items_character_idx ON items (character_id);
    `,
  },
  {
    version: 3,
    name: "paliers de chasse",
    // { "<type de monstre>": { "kills": n, "cycles": n } }
    sql: `ALTER TABLE characters ADD COLUMN hunts JSONB NOT NULL DEFAULT '{}'::jsonb;`,
  },
  {
    version: 4,
    name: "coffre et quêtes journalières",
    // quests : { "day": "AAAA-MM-JJ", "list": [{ "id", "monsterType", "kills", "claimed", "level" }] }
    sql: `
      ALTER TABLE items ADD COLUMN in_storage BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE characters ADD COLUMN quests JSONB;
    `,
  },
  {
    version: 5,
    name: "builds : build actif, préréglages, garde-robe",
    // presets : { "<build>": { allocated, unspentPoints, skillOrder, equipment: { "<slot>": "<uid>" } } }.
    // Les personnages existants prennent le premier build de leur rôle ; les préréglages manquants
    // sont complétés au chargement (voir `persistence.ts`).
    // worn : objet porté par un build inactif seulement (garde-robe).
    sql: `
      ALTER TABLE characters
        ADD COLUMN build   TEXT,
        ADD COLUMN presets JSONB NOT NULL DEFAULT '{}'::jsonb;
      UPDATE characters SET build = CASE role
        WHEN 'guardian' THEN 'bulwark'
        WHEN 'support'  THEN 'volva'
        ELSE 'hunter' END;
      ALTER TABLE characters ALTER COLUMN build SET NOT NULL, ALTER COLUMN build SET DEFAULT 'hunter';
      ALTER TABLE items ADD COLUMN worn BOOLEAN NOT NULL DEFAULT false;
    `,
  },
  {
    version: 6,
    name: "stats de Ragnarok : attributs par build",
    // allocated (build actif) et presets.<build>.attributes : { str, agi, vit, int, dex, luk } de 1 à 99.
    // Les anciens points répartis (maxHp, attack, …) sont rendus : tous les builds repartent de 1 partout
    // avec les points de leur niveau. Les stats d'objets d'avant (attack, defense, power, heal) sont
    // converties au chargement (`convertLegacyStats`).
    sql: `
      UPDATE characters SET allocated = '{}'::jsonb, unspent_points = 0;
      UPDATE characters SET presets = COALESCE(
        (SELECT jsonb_object_agg(key, value - 'allocated' - 'unspentPoints') FROM jsonb_each(presets)),
        '{}'::jsonb
      );
    `,
  },
  {
    version: 7,
    name: "métiers : niveaux de métier et compétences apprises",
    // jobs : { "<job>": { level, xp } } ; skills (classe active) et presets.<job>.skills : { base, evolution }
    // ({ "<skill>": niveau }). build porte désormais la classe active, role sa classe de départ.
    // jobs = {} : personnage d'avant le contrat 2.11, converti au chargement (build → évolution du même nom).
    sql: `
      ALTER TABLE characters ADD COLUMN jobs JSONB NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE characters ADD COLUMN skills JSONB NOT NULL DEFAULT '{}'::jsonb;
    `,
  },
  {
    version: 8,
    name: "comptes Google : remise à zéro des personnages",
    // Choix de Gauthier (16/12/2026) : le passage aux comptes repart d'une base vide, les personnages
    // anonymes d'avant sont supprimés. Un compte = une identité Google (sub) ; ses sessions (jeton haché,
    // 30 jours) et les jetons de jeu de ses personnages (envoyés dans hello.token) meurent avec elles.
    // characters.account_id reste NULL pour les personnages du mode invité (tests uniquement).
    sql: `
      TRUNCATE items, characters RESTART IDENTITY CASCADE;

      CREATE TABLE accounts (
        id            BIGSERIAL PRIMARY KEY,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_login_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE account_identities (
        provider    TEXT NOT NULL,
        subject     TEXT NOT NULL,
        account_id  BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        email       TEXT,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (provider, subject)
      );

      CREATE TABLE account_sessions (
        token_hash  TEXT PRIMARY KEY,
        account_id  BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at  TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX account_sessions_account_idx ON account_sessions (account_id);

      ALTER TABLE characters ADD COLUMN account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE;
      CREATE INDEX characters_account_idx ON characters (account_id);

      CREATE TABLE character_tokens (
        token_hash    TEXT PRIMARY KEY,
        character_id  BIGINT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        session_hash  TEXT NOT NULL REFERENCES account_sessions(token_hash) ON DELETE CASCADE
      );
      CREATE INDEX character_tokens_session_idx ON character_tokens (session_hash);
    `,
  },
  {
    version: 9,
    name: "comptes par nom et mot de passe : fin de Google, remise à zéro",
    // Choix de Gauthier (17/12/2026) : la connexion Google est retirée, les comptes se créent à la main
    // (src/admin.ts) avec un nom et un mot de passe. Les comptes Google et leurs personnages sont effacés
    // (sessions et jetons de jeu suivent par cascade). Le mot de passe n'est stocké qu'haché (argon2id).
    // failed_logins / locked_until : blocage temporaire après trop de mauvais mots de passe.
    sql: `
      TRUNCATE items, characters, accounts RESTART IDENTITY CASCADE;
      DROP TABLE account_identities;

      ALTER TABLE accounts ADD COLUMN username TEXT NOT NULL UNIQUE;
      ALTER TABLE accounts ADD COLUMN password_hash TEXT NOT NULL;
      ALTER TABLE accounts ADD COLUMN password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now();
      ALTER TABLE accounts ADD COLUMN failed_logins INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE accounts ADD COLUMN locked_until TIMESTAMPTZ;
      ALTER TABLE accounts ALTER COLUMN last_login_at DROP NOT NULL;
      ALTER TABLE accounts ALTER COLUMN last_login_at DROP DEFAULT;
    `,
  },
  {
    version: 10,
    name: "marchand personnalisé : chariot et classement des forgerons",
    // Contrat 2.16 (choix de Gauthier, 18/12/2026) : objets rangés dans le chariot, points au classement des forgerons.
    sql: `
      ALTER TABLE items ADD COLUMN in_cart BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE characters ADD COLUMN forge_points INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 11,
    name: "échoppe de joueur",
    // Contrat 2.17 (choix de Gauthier, 18/12/2026) : échoppe ouverte (titre, lignes uid/quantité/prix, ventes),
    // NULL = fermée. Gardée pour recharger les échoppes hors ligne au démarrage du serveur.
    // (La migration 10 est celle du marchand, contrat 2.16.)
    sql: `
      ALTER TABLE characters ADD COLUMN vending JSONB;
      CREATE INDEX characters_vending_idx ON characters ((vending IS NOT NULL)) WHERE vending IS NOT NULL;
    `,
  },
  {
    version: 12,
    name: "une classe par personnage, trois builds",
    // Contrat 2.20 (choix de Gauthier, 18/12/2026) : un personnage n'a plus qu'une classe et trois builds
    // enregistrés (presets devient un tableau de 3, active_build le build actif). Les personnages d'avant, qui
    // pouvaient jouer plusieurs classes, sont effacés (objets, jetons de jeu par cascade) ; les comptes restent.
    sql: `
      TRUNCATE items, characters RESTART IDENTITY CASCADE;
      ALTER TABLE characters ALTER COLUMN presets SET DEFAULT '[]'::jsonb;
      ALTER TABLE characters ADD COLUMN active_build INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 13,
    name: "homoncule de l'alchimiste",
    // Contrat 2.21 (choix de Gauthier, 18/12/2026) : homoncule (espèce, niveau, XP, PV, faim, intimité,
    // compétences), NULL = aucun.
    sql: `
      ALTER TABLE characters ADD COLUMN homun JSONB;
    `,
  },
  {
    version: 14,
    name: "compteurs journaliers : heure de bonus, premier coup de boss (contrat 2.24)",
    sql: `
      ALTER TABLE characters ADD COLUMN daily JSONB;
    `,
  },
];

/** Applique les migrations manquantes, chacune dans sa transaction, sous un verrou consultatif. */
export async function migrate(pool: pg.Pool, migrations: Migration[] = MIGRATIONS): Promise<number[]> {
  const client = await pool.connect();
  const applied: number[] = [];
  try {
    // Verrou : deux serveurs qui démarrent ensemble n'appliquent pas deux fois la même migration.
    await client.query("SELECT pg_advisory_lock(727001)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    INTEGER PRIMARY KEY,
        name       TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const res = await client.query<{ version: number }>("SELECT version FROM schema_migrations");
    const done = new Set(res.rows.map((r) => r.version));
    for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
      if (done.has(m.version)) continue;
      await client.query("BEGIN");
      try {
        await client.query(m.sql);
        await client.query("INSERT INTO schema_migrations (version, name) VALUES ($1, $2)", [m.version, m.name]);
        await client.query("COMMIT");
        applied.push(m.version);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`migration ${m.version} (${m.name}) en échec : ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
    client.release();
  }
  return applied;
}
