import mysql from "mysql2/promise";
import type { RowDataPacket } from "mysql2";
import { createHash } from "node:crypto";

// GoDaddy Node.js Hosting injects these env vars for the managed MySQL instance.
// Locally, set them in .env so `next dev` can connect to a dev database.
const DB_CONFIG = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || "3306"),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  // 10 → 16 (2026-11-25, the load-time review): a page load answers ~40
  // routes at once and most read the database, so 10 connections queued
  // fast routes behind slow ones. Not higher: preview and production share
  // this MySQL instance (two pools against one max_connections).
  // `DB_POOL_SIZE` overrides (clamped 4–40). Idle connections are released
  // after a minute so a quiet process does not hold sixteen open.
  connectionLimit: poolSize(process.env.DB_POOL_SIZE),
  maxIdle: 4,
  idleTimeout: 60_000,
  enableKeepAlive: true,
  connectTimeout: 10_000,
};

function poolSize(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.max(4, Math.min(40, Math.round(n))) : 16;
}

const SCHEMA_STATEMENTS = [
  // Daily Force Protection posture per watched entry, for day-over-day deltas
  // ("what changed"). entry_key is stable across edits (country name / base
  // label), not the prefs id (which is timestamped).
  `CREATE TABLE IF NOT EXISTS force_posture_daily (
    day         VARCHAR(10)  NOT NULL,
    entry_key   VARCHAR(160) NOT NULL,
    label       VARCHAR(80)  NOT NULL,
    cocom       VARCHAR(16)  NOT NULL,
    composite   VARCHAR(10)  NOT NULL,
    PRIMARY KEY (day, entry_key)
  ) ENGINE=InnoDB`,
  // Daily SITREP status per base (worst LED seen that day per axis) — powers
  // the "last 7 days" strip + changed-since-yesterday markers.
  `CREATE TABLE IF NOT EXISTS sitrep_status_daily (
    day     VARCHAR(10) NOT NULL,
    icao    VARCHAR(4)  NOT NULL,
    wx      VARCHAR(1)  NOT NULL,
    ops     VARCHAR(1)  NOT NULL,
    threat  VARCHAR(1)  NOT NULL,
    PRIMARY KEY (day, icao)
  ) ENGINE=InnoDB`,

  // Team state (lib/crewState): crew COUNTS per qualification level — total
  // and outs (crew rest / on mission / DNIF / other); availability is derived.
  // Deliberately no names, no individuals. Shared, crew-maintained,
  // attributed by email like sitrep_limfacs.
  `CREATE TABLE IF NOT EXISTS crew_state (
    qual        VARCHAR(32)  NOT NULL,
    label       VARCHAR(80)  NOT NULL DEFAULT '',
    total       INT          NOT NULL DEFAULT 0,
    crew_rest   INT          NOT NULL DEFAULT 0,
    on_mission  INT          NOT NULL DEFAULT 0,
    dnif        INT          NOT NULL DEFAULT 0,
    other       INT          NOT NULL DEFAULT 0,
    note        VARCHAR(200) NULL,
    sort        INT          NOT NULL DEFAULT 0,
    updated_by  VARCHAR(255) NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (qual)
  ) ENGINE=InnoDB`,

  // Daily AIS transit count per chokepoint (lib/chokepointAis): distinct MMSI
  // seen in the strait's counting box and the minutes the bridge was actually
  // listening that day — the denominator that keeps a short listen from
  // reading as low traffic. Baseline = per-observed-hour rate over prior days.
  `CREATE TABLE IF NOT EXISTS chokepoint_transits_daily (
    day              VARCHAR(10) NOT NULL,
    chokepoint_id    VARCHAR(32) NOT NULL,
    distinct_mmsi    INT         NOT NULL DEFAULT 0,
    observed_minutes INT         NOT NULL DEFAULT 0,
    PRIMARY KEY (day, chokepoint_id)
  ) ENGINE=InnoDB`,

  // Daily Indications & Warning rollup — one row per warning problem per UTC day
  // (latest computed score wins). Powers the baseline (trailing-mean raw_score,
  // so the board scores ANOMALY not level) and the trajectory series. Same
  // lazy-on-request, day-rollup pattern as sitrep_status_daily / force_posture_daily.
  `CREATE TABLE IF NOT EXISTS warning_daily (
    problem_id     VARCHAR(64) NOT NULL,
    day            VARCHAR(10) NOT NULL,
    raw_score      DOUBLE      NOT NULL,
    anomaly        DOUBLE      NOT NULL,
    level          VARCHAR(16) NOT NULL,
    mobility_count INT         NULL,
    updated_at     DATETIME(3) NOT NULL,
    PRIMARY KEY (problem_id, day)
  ) ENGINE=InnoDB`,

  // I&W decision log: a call logged against an indicator, with the expectation
  // that makes it falsifiable and a horizon at which the board reopens it for
  // scoring. SHARED per problem (the crew maintains one board, same as
  // sitrep_limfacs) and attributed via `by_email`. outcome NULL = still open.
  `CREATE TABLE IF NOT EXISTS warning_decisions (
    id           VARCHAR(64)  NOT NULL,
    problem_id   VARCHAR(64)  NOT NULL,
    indicator_id VARCHAR(64)  NULL,
    call_kind    VARCHAR(16)  NOT NULL,
    expectation  TEXT         NOT NULL,
    horizon_days INT          NOT NULL,
    created_at   DATETIME(3)  NOT NULL,
    due_at       DATETIME(3)  NOT NULL,
    outcome      VARCHAR(16)  NULL,
    scored_at    DATETIME(3)  NULL,
    score_note   TEXT         NULL,
    by_email     VARCHAR(255) NOT NULL DEFAULT '',
    PRIMARY KEY (id),
    INDEX idx_wd_problem (problem_id, due_at)
  ) ENGINE=InnoDB`,

  // I&W analyst annotations (lib/annotations.ts): a dated note on a board or
  // on one indicator — what the crew knows that the sensors cannot. Shared
  // per problem, attributed by `by_email`; resolving is one-way
  // (resolved_at NULL = open). Never changes a level or a weight.
  `CREATE TABLE IF NOT EXISTS warning_annotations (
    id           VARCHAR(64)  NOT NULL,
    problem_id   VARCHAR(64)  NOT NULL,
    indicator_id VARCHAR(64)  NULL,
    note         TEXT         NOT NULL,
    by_email     VARCHAR(255) NOT NULL DEFAULT '',
    created_at   DATETIME(3)  NOT NULL,
    resolved_at  DATETIME(3)  NULL,
    resolved_by  VARCHAR(255) NULL,
    PRIMARY KEY (id),
    INDEX idx_wa_problem (problem_id, created_at)
  ) ENGINE=InnoDB`,

  // Mission lines (lib/missionLineStore): a Zulu day, an airframe, the fields
  // of interest in order, planned | execution. Deliberately coarse — no
  // label, note, tail, callsign, load or time column exists, by the
  // operator's decision (docs/PLAN-MISSION-OBJECT.md).
  `CREATE TABLE IF NOT EXISTS mission_lines (
    id          VARCHAR(36)  NOT NULL,
    day         VARCHAR(10)  NOT NULL,
    airframe    VARCHAR(8)   NOT NULL,
    fields      JSON         NOT NULL,
    status      VARCHAR(12)  NOT NULL DEFAULT 'planned',
    updated_by  VARCHAR(255) NULL,
    updated_at  DATETIME(3)  NOT NULL,
    outcome     VARCHAR(12)  NULL,
    outcome_by  VARCHAR(255) NULL,
    outcome_at  DATETIME(3)  NULL,
    PRIMARY KEY (id),
    INDEX idx_ml_day (day)
  ) ENGINE=InnoDB`,

  // The daily snapshot by email (lib/snapshotStore): one work address per
  // user, confirmed by a code sent to it (only the code's SHA-256 is kept),
  // the chosen sections; and a log of every send with its outcome.
  `CREATE TABLE IF NOT EXISTS snapshot_settings (
    user_email    VARCHAR(255) NOT NULL,
    to_address    VARCHAR(254) NULL,
    confirmed_at  DATETIME(3)  NULL,
    code_hash     CHAR(64)     NULL,
    code_expires  DATETIME(3)  NULL,
    code_tries    INT          NOT NULL DEFAULT 0,
    sections      JSON         NULL,
    updated_at    DATETIME(3)  NOT NULL,
    PRIMARY KEY (user_email)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS snapshot_sends (
    id          BIGINT       NOT NULL AUTO_INCREMENT,
    user_email  VARCHAR(255) NOT NULL,
    sent_at     DATETIME(3)  NOT NULL,
    kind        VARCHAR(12)  NOT NULL,
    ok          TINYINT(1)   NOT NULL,
    bytes       INT          NULL,
    to_address  VARCHAR(254) NULL,
    subject     VARCHAR(255) NULL,
    error       VARCHAR(255) NULL,
    PRIMARY KEY (id),
    INDEX idx_ss_user (user_email, sent_at)
  ) ENGINE=InnoDB`,

  // How each line READ on each day it was inside the horizon (lib/lineVerify):
  // the worst LED that day and the amber / red driver kinds behind it — the
  // forecast the one-tap outcome scores. Day-peak per (line, observed day).
  `CREATE TABLE IF NOT EXISTS line_read_daily (
    line_id      VARCHAR(36)  NOT NULL,
    observed_day VARCHAR(10)  NOT NULL,
    line_day     VARCHAR(10)  NOT NULL,
    lead_days    INT          NOT NULL,
    worst        VARCHAR(1)   NOT NULL,
    worst_rank   INT          NOT NULL,
    kinds        JSON         NULL,
    lead_text    VARCHAR(255) NULL,
    PRIMARY KEY (line_id, observed_day),
    INDEX idx_lrd_day (line_day)
  ) ENGINE=InnoDB`,

  // Declared themes (lib/themeStore): a name and a few phrases the operator
  // wants read against their own sources (lib/themes). Shared, attributed.
  `CREATE TABLE IF NOT EXISTS osint_themes (
    id          VARCHAR(36)  NOT NULL,
    name        VARCHAR(40)  NOT NULL,
    phrases     JSON         NOT NULL,
    by_email    VARCHAR(255) NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id)
  ) ENGINE=InnoDB`,

  // Cue detectors (lib/cueStore, lib/cueGrammar): a template plus the
  // crew's additions (callsign families, extra phrases, exclusions). The four
  // built-in detectors run without a row; a row with enabled = 0 turns one
  // off. Shared and crew-maintained, attributed — the osint_themes model.
  `CREATE TABLE IF NOT EXISTS osint_cues (
    id          VARCHAR(40)  NOT NULL,
    template    VARCHAR(24)  NOT NULL,
    name        VARCHAR(60)  NOT NULL,
    config      JSON         NULL,
    enabled     TINYINT(1)   NOT NULL DEFAULT 1,
    by_email    VARCHAR(255) NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id)
  ) ENGINE=InnoDB`,

  // Cue detectors — known rotations (posts at the place read routine),
  // author tier overrides (the app suggests, you decide) and ✓ / ✕ per post.
  `CREATE TABLE IF NOT EXISTS cue_rotations (
    id          VARCHAR(40)  NOT NULL,
    label       VARCHAR(60)  NOT NULL,
    place       VARCHAR(40)  NOT NULL,
    assets      JSON         NULL,
    until_day   DATE         NULL,
    by_email    VARCHAR(255) NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS cue_author_tiers (
    author      VARCHAR(80)  NOT NULL,
    tier        VARCHAR(16)  NOT NULL,
    by_email    VARCHAR(255) NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (author)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS cue_feedback (
    detector_id VARCHAR(40)  NOT NULL,
    item_id     VARCHAR(160) NOT NULL,
    verdict     VARCHAR(8)   NOT NULL,
    by_email    VARCHAR(255) NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (detector_id, item_id)
  ) ENGINE=InnoDB`,

  // The crew's ✓ / ✕ on a theme's matched items (lib/themeStore,
  // lib/themeTuning): a phrase's precision, and the items a suggestion must
  // not learn from. One mark per theme per item; the phrase that matched it.
  `CREATE TABLE IF NOT EXISTS theme_feedback (
    theme_id    VARCHAR(36)  NOT NULL,
    item_id     VARCHAR(255) NOT NULL,
    verdict     VARCHAR(4)   NOT NULL,
    phrase      VARCHAR(60)  NOT NULL DEFAULT '',
    by_email    VARCHAR(255) NULL,
    created_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (theme_id, item_id)
  ) ENGINE=InnoDB`,

  // Proposed themes the crew declined ("never") — lib/themeProposals. Shared
  // like the register itself, permanent, attributed. The key is the
  // proposal's stable dismiss key (seed:… / narrow:…).
  `CREATE TABLE IF NOT EXISTS theme_proposal_dismissed (
    dkey        VARCHAR(191) NOT NULL,
    by_email    VARCHAR(255) NULL,
    created_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (dkey)
  ) ENGINE=InnoDB`,

  // Crew state history (lib/crewStore.snapshotCrewDay): the day's LAST counts
  // per qualification, so availability can be read as a series and joined
  // to the recorded demand outlooks (lib/crewTrend). Counts only, no names.
  `CREATE TABLE IF NOT EXISTS crew_state_daily (
    day         VARCHAR(10) NOT NULL,
    qual        VARCHAR(32) NOT NULL,
    total       INT NOT NULL DEFAULT 0,
    crew_rest   INT NOT NULL DEFAULT 0,
    on_mission  INT NOT NULL DEFAULT 0,
    dnif        INT NOT NULL DEFAULT 0,
    other       INT NOT NULL DEFAULT 0,
    PRIMARY KEY (day, qual)
  ) ENGINE=InnoDB`,

  // Per-indicator daily state (lib/warningStore.recordIndicatorDay): the
  // composite in warning_daily cannot say which indicator moved first —
  // this can (lib/leadIndicators). `live` = the sensor answered that day,
  // so dormant-because-dead is distinguishable from dormant-because-quiet.
  `CREATE TABLE IF NOT EXISTS indicator_daily (
    problem_id    VARCHAR(64) NOT NULL,
    indicator_id  VARCHAR(64) NOT NULL,
    day           VARCHAR(10) NOT NULL,
    state         VARCHAR(16) NOT NULL,
    score         DOUBLE      NOT NULL,
    confidence    DOUBLE      NOT NULL,
    live          TINYINT     NOT NULL DEFAULT 1,
    updated_at    DATETIME(3) NOT NULL,
    PRIMARY KEY (problem_id, indicator_id, day)
  ) ENGINE=InnoDB`,

  // Demand-horizon forecast of record (lib/demandStore): the day's LAST
  // outlook per combatant command, scored 7 days later by
  // lib/demandVerifyAssemble against observed lift and posture.
  `CREATE TABLE IF NOT EXISTS demand_horizon_daily (
    day         VARCHAR(10)  NOT NULL,
    aor         VARCHAR(16)  NOT NULL,
    direction   VARCHAR(8)   NOT NULL,
    score       INT          NOT NULL,
    confidence  VARCHAR(8)   NOT NULL,
    drivers     JSON         NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (day, aor)
  ) ENGINE=InnoDB`,

  // Numeric sensor baselines (lib/sensorStore): one value per sensor key per
  // UTC day, day-peak on duplicate — generalises warning_daily.mobility_count
  // so any counted observation (GPS-interference cells over an AOI,
  // ransomware victims in a window) can be scored against ITS OWN trailing
  // normal. A dead sensor writes nothing, never a fake 0.
  `CREATE TABLE IF NOT EXISTS sensor_daily (
    sensor_key  VARCHAR(96)  NOT NULL,
    day         VARCHAR(10)  NOT NULL,
    value       DOUBLE       NOT NULL,
    updated_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (sensor_key, day)
  ) ENGINE=InnoDB`,

  // Open-tracking beyond news: which SITREP bases, I&W boards and Regional
  // countries each user actually opens. Personal (keyed by user_email, no
  // legacy '' rows — the table is newer than the multi-user split), counts
  // only, fire-and-forget writes. Read by the command palette as a rank
  // boost; nothing else consumes it yet.
  `CREATE TABLE IF NOT EXISTS surface_opens (
    surface      VARCHAR(16)  NOT NULL,
    item_id      VARCHAR(128) NOT NULL,
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    opens        INT          NOT NULL DEFAULT 0,
    last_open_at BIGINT       NOT NULL,
    PRIMARY KEY (surface, item_id, user_email),
    INDEX idx_so_user (user_email, last_open_at)
  ) ENGINE=InnoDB`,

  // Imported X (Twitter) posts from dead-x-capture bookmarklet files. Post id
  // is the PK so re-importing the same capture is idempotent. Pruned on every
  // import: rows older than 14 days (by import time) and beyond the newest
  // 1000 are dropped — this is a rolling working set, not an archive.
  `CREATE TABLE IF NOT EXISTS x_items (
    id            VARCHAR(40)  NOT NULL PRIMARY KEY,
    url           VARCHAR(500) NOT NULL DEFAULT '',
    author        VARCHAR(120) NOT NULL DEFAULT '',
    handle        VARCHAR(30)  NOT NULL DEFAULT '',
    posted_at     DATETIME(3)  NULL,
    text          TEXT         NOT NULL,
    metrics       JSON         NULL,
    quoted        JSON         NULL,
    source_kind   VARCHAR(16)  NOT NULL,
    source_label  VARCHAR(80)  NOT NULL,
    imported_at   DATETIME(3)  NOT NULL,
    INDEX idx_x_items_posted   (posted_at),
    INDEX idx_x_items_imported (imported_at)
  ) ENGINE=InnoDB`,

  // Commander-entered LIMFACs for the SITREP mission-impact layer. SHARED per
  // base (the whole crew sees the same airfield LIMFACs), attributed to the
  // entering user. Auto-derived LIMFACs are computed from signals and NOT
  // stored — only human-known ones live here.
  `CREATE TABLE IF NOT EXISTS sitrep_limfacs (
    id          VARCHAR(36)  NOT NULL PRIMARY KEY,
    icao        VARCHAR(4)   NOT NULL,
    fn          VARCHAR(32)  NOT NULL,
    capability  VARCHAR(8)   NOT NULL,
    driver      VARCHAR(300) NOT NULL,
    impact      VARCHAR(500) NOT NULL,
    mitigation  VARCHAR(500) NULL,
    ask         VARCHAR(500) NULL,
    ccir        TINYINT(1)   NOT NULL DEFAULT 0,
    from_iso    VARCHAR(32)  NULL,
    to_iso      VARCHAR(32)  NULL,
    status      VARCHAR(12)  NOT NULL DEFAULT 'new',
    entered_by  VARCHAR(255) NULL,
    created_at  DATETIME(3)  NOT NULL,
    updated_at  DATETIME(3)  NOT NULL,
    INDEX idx_limfac_icao (icao, status)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS saved_items (
    id          VARCHAR(255) NOT NULL,
    user_email  VARCHAR(255) NOT NULL DEFAULT '',
    type        VARCHAR(32)  NOT NULL,
    title       TEXT         NOT NULL,
    content     MEDIUMTEXT   NOT NULL,
    source      VARCHAR(255) NOT NULL,
    link        TEXT         NULL,
    saved_at    DATETIME(3)  NOT NULL,
    PRIMARY KEY (id, user_email),
    INDEX idx_saved_at (saved_at)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS user_prefs (
    id                   TINYINT     NOT NULL PRIMARY KEY DEFAULT 1,
    role                 TEXT        NULL,
    priority_topics      JSON        NULL,
    deprioritize_topics  JSON        NULL,
    watchlist            JSON        NULL,
    local_feed_key       VARCHAR(64) NOT NULL DEFAULT 'colorado',
    local_zipcode        VARCHAR(16) NOT NULL DEFAULT '',
    local_city           VARCHAR(255) NOT NULL DEFAULT '',
    local_lat            DOUBLE      NULL,
    local_lon            DOUBLE      NULL,
    theme                VARCHAR(32) NOT NULL DEFAULT 'nightwatch',
    timezone             VARCHAR(64) NOT NULL DEFAULT 'America/Chicago',
    timezone_mode        VARCHAR(16) NOT NULL DEFAULT 'auto',
    sitrep_bases         JSON        NULL,
    last_updated         DATETIME(3) NOT NULL
  ) ENGINE=InnoDB`,

  // Per-user personal preferences (multi-user phase 2): JSON overlay of the
  // PERSONAL subset of UserPrefs (lib/userPrefs PERSONAL_PREF_KEYS). The
  // user_prefs single row remains TEAM config + the owner's personal values
  // (single-user-era legacy); crew accounts overlay this table on top of
  // app defaults — never on the owner's personal values.
  `CREATE TABLE IF NOT EXISTS user_personal_prefs (
    user_email   VARCHAR(255) NOT NULL PRIMARY KEY,
    prefs        JSON         NOT NULL,
    last_updated DATETIME(3)  NOT NULL
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS article_prefs (
    id           TINYINT      NOT NULL DEFAULT 1,
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    keywords     JSON         NOT NULL,
    sources      JSON         NOT NULL,
    last_updated DATETIME(3)  NOT NULL,
    PRIMARY KEY (user_email)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS newsletter_prefs (
    id           TINYINT      NOT NULL DEFAULT 1,
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    open_counts  JSON         NOT NULL,
    feedback     JSON         NOT NULL,
    last_updated DATETIME(3)  NOT NULL,
    PRIMARY KEY (user_email)
  ) ENGINE=InnoDB`,

  // Single-row store for cross-device UI state that isn't a "preference" proper
  // (so it stays out of UserPrefs and can't be clobbered by a prefs Save): OSINT
  // dismissed clusters, map provider/layer choices, newsletter quiet-prompt
  // dismissals. Shallow-merged JSON blob keyed by namespaced strings.
  `CREATE TABLE IF NOT EXISTS app_ui_state (
    id         TINYINT      NOT NULL DEFAULT 1,
    user_email VARCHAR(255) NOT NULL DEFAULT '',
    state      JSON         NOT NULL,
    updated_at DATETIME(3)  NOT NULL,
    PRIMARY KEY (user_email)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS newsletter_cache (
    id         VARCHAR(255) PRIMARY KEY,
    user_email VARCHAR(255) NOT NULL DEFAULT '',
    summary    JSON         NOT NULL,
    cached_at  BIGINT       NOT NULL,
    INDEX idx_cached_at (cached_at),
    INDEX idx_nl_user (user_email, cached_at)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS email_classification_cache (
    id             VARCHAR(255) NOT NULL,
    account_email  VARCHAR(255) NOT NULL,
    priority       VARCHAR(8)   NOT NULL,
    summary        TEXT         NOT NULL,
    prompt_hash    VARCHAR(32)  NOT NULL,
    cached_at      BIGINT       NOT NULL,
    PRIMARY KEY (id, account_email),
    INDEX idx_email_cache_cached_at   (cached_at),
    INDEX idx_email_cache_prompt_hash (prompt_hash)
  ) ENGINE=InnoDB`,

  // Email tab (REVIEW-2026-10 §4): the user's own calls on individual
  // emails — a per-message priority override and the Keep flag — plus the
  // model's call at the time, so every override is also a CORRECTION the
  // learning layer (lib/emailLearning.ts) can read. Per user: a crew
  // member's keep never hides an email from the owner. 90-day rolling.
  `CREATE TABLE IF NOT EXISTS email_prefs (
    user_email     VARCHAR(255) NOT NULL,
    account_email  VARCHAR(255) NOT NULL,
    message_id     VARCHAR(255) NOT NULL,
    priority_set   VARCHAR(8)   NULL,
    priority_model VARCHAR(8)   NULL,
    keep           TINYINT(1)   NOT NULL DEFAULT 0,
    sender         VARCHAR(255) NOT NULL DEFAULT '',
    subject        VARCHAR(255) NOT NULL DEFAULT '',
    updated_at     BIGINT       NOT NULL,
    PRIMARY KEY (user_email, account_email, message_id),
    INDEX idx_email_prefs_user (user_email, updated_at)
  ) ENGINE=InnoDB`,

  // Emails cleared from the Email tab, with whether they were opened first —
  // the weak "cleared without opening" signal (lib/emailLearning
  // suggestFromClears). Per user, 30-day window, pruned on write.
  `CREATE TABLE IF NOT EXISTS email_clears (
    user_email     VARCHAR(255) NOT NULL,
    account_email  VARCHAR(255) NOT NULL,
    message_id     VARCHAR(255) NOT NULL,
    sender         VARCHAR(255) NOT NULL DEFAULT '',
    priority_model VARCHAR(8)   NULL,
    opened         TINYINT(1)   NOT NULL DEFAULT 0,
    cleared_at     BIGINT       NOT NULL,
    PRIMARY KEY (user_email, account_email, message_id),
    INDEX idx_email_clears_user (user_email, cleared_at)
  ) ENGINE=InnoDB`,

  // Action-item extraction cached PER MESSAGE (an email's action does not
  // change), so a new arrival sends only itself to the model.
  `CREATE TABLE IF NOT EXISTS email_action_cache (
    message_id     VARCHAR(255) NOT NULL,
    account_email  VARCHAR(255) NOT NULL,
    actions        JSON         NULL,
    cached_at      BIGINT       NOT NULL,
    PRIMARY KEY (message_id, account_email),
    INDEX idx_email_action_cached (cached_at)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS files (
    id            VARCHAR(36)  NOT NULL,
    filename      VARCHAR(255) NOT NULL,
    mime_type     VARCHAR(127) NOT NULL,
    size_bytes    BIGINT       NOT NULL,
    description   TEXT         NULL,
    tags          JSON         NULL,
    doc_id        VARCHAR(36)  NULL,
    data          LONGBLOB     NOT NULL,
    uploaded_at   DATETIME(3)  NOT NULL,
    PRIMARY KEY (id),
    INDEX idx_files_uploaded (uploaded_at DESC),
    INDEX idx_files_doc      (doc_id),
    CONSTRAINT fk_files_doc FOREIGN KEY (doc_id) REFERENCES documents(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS document_versions (
    id           VARCHAR(36)  NOT NULL,
    doc_id       VARCHAR(36)  NOT NULL,
    title        VARCHAR(255) NOT NULL,
    content      MEDIUMTEXT   NOT NULL,
    tags         JSON         NULL,
    saved_at     DATETIME(3)  NOT NULL,
    PRIMARY KEY (id),
    INDEX idx_dv_doc_saved (doc_id, saved_at DESC),
    CONSTRAINT fk_dv_doc FOREIGN KEY (doc_id) REFERENCES documents(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS osint_triage_cache (
    id           VARCHAR(255) NOT NULL,
    priority     VARCHAR(8)   NOT NULL,
    reason       VARCHAR(120) NOT NULL,
    prompt_hash  VARCHAR(32)  NOT NULL,
    cached_at    BIGINT       NOT NULL,
    PRIMARY KEY (id),
    INDEX idx_osint_cache_cached_at   (cached_at),
    INDEX idx_osint_cache_prompt_hash (prompt_hash)
  ) ENGINE=InnoDB`,

  // user_memory / surface_state / app_ui_state / briefing_cache are PERSONAL
  // surfaces: keyed by user_email since the multi-user split. Rows written
  // before the split carry user_email = '' and are honoured as the OWNER's
  // legacy rows (see lib/currentUser.ts).
  `CREATE TABLE IF NOT EXISTS user_memory (
    id           TINYINT      NOT NULL DEFAULT 1,
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    content      MEDIUMTEXT   NOT NULL,
    last_updated DATETIME(3)  NOT NULL,
    PRIMARY KEY (user_email)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS surface_state (
    surface       VARCHAR(64)  NOT NULL,
    user_email    VARCHAR(255) NOT NULL DEFAULT '',
    last_seen_at  BIGINT       NOT NULL,
    PRIMARY KEY (surface, user_email)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS vip_suggestions_cache (
    account_email  VARCHAR(255) NOT NULL PRIMARY KEY,
    suggestions    JSON         NOT NULL,
    computed_at    BIGINT       NOT NULL
  ) ENGINE=InnoDB`,

  // The weekly reading digest, one row per user (2026-11-25): it lived in
  // process memory only, so every deploy paid a fresh Sonnet call per user.
  // The levels a user SAW at their last look, per surface ("oe" = Glance,
  // "osint" = the command board) — the OE delta compares against this, not
  // against whole days (lib/oeDelta.ts rollLook, 2026-11-25).
  `CREATE TABLE IF NOT EXISTS level_looks (
    user_email   VARCHAR(255) NOT NULL,
    surface      VARCHAR(16)  NOT NULL,
    last_look_at BIGINT       NOT NULL,
    last_levels  JSON         NOT NULL,
    baseline_at  BIGINT       NULL,
    baseline     JSON         NULL,
    PRIMARY KEY (user_email, surface)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS digest_cache (
    user_email   VARCHAR(255) NOT NULL PRIMARY KEY,
    day          VARCHAR(10)  NOT NULL,              -- UTC day it was generated
    digest       JSON         NOT NULL,
    generated_at BIGINT       NOT NULL
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS briefing_cache (
    date         VARCHAR(10)  NOT NULL,               -- YYYY-MM-DD in user's tz
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    tz           VARCHAR(64)  NOT NULL DEFAULT 'UTC', -- zone-briefs coexist per day
    briefing     JSON         NOT NULL,
    generated_at BIGINT       NOT NULL,
    PRIMARY KEY (date, user_email, tz)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS news_overview_cache (
    date         VARCHAR(10) NOT NULL PRIMARY KEY,   -- YYYY-MM-DD in user's tz
    tz           VARCHAR(64) NOT NULL DEFAULT 'UTC',
    ctx_hash     VARCHAR(16) NOT NULL DEFAULT '',    -- hash of role/topics/watchlist; mismatch forces re-curate
    payload      JSON        NOT NULL,               -- { critical: NewsItem[], discover: NewsItem[], mode }
    generated_at BIGINT      NOT NULL
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS documents (
    id         VARCHAR(36)  NOT NULL PRIMARY KEY,
    title      VARCHAR(255) NOT NULL,
    content    MEDIUMTEXT   NOT NULL,
    tags       JSON         NOT NULL,
    aliases    JSON         NULL,
    collection VARCHAR(64)  NULL,                       -- one-level grouping; NULL = "No collection"
    doc_type   VARCHAR(16)  NOT NULL DEFAULT 'note',    -- lib/docTypes.ts vocabulary
    props      JSON         NULL,                       -- key:value properties (era, course, …)
    pinned     TINYINT(1)   NOT NULL DEFAULT 0,
    created_at DATETIME(3)  NOT NULL,
    updated_at DATETIME(3)  NOT NULL,
    INDEX idx_documents_updated (updated_at DESC),
    INDEX idx_documents_pinned (pinned),
    FULLTEXT INDEX idx_documents_fts (title, content)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS document_links (
    doc_id       VARCHAR(36)  NOT NULL,
    target_type  VARCHAR(32)  NOT NULL,    -- 'doc' | 'article' | 'email' | 'event'
    target_id    VARCHAR(255) NOT NULL,
    target_title TEXT         NULL,
    relation     VARCHAR(16)  NULL,        -- typed wiki-link: supports | contradicts | …
    note         VARCHAR(500) NULL,        -- free-text annotation from [[Title | rel: note]]
    PRIMARY KEY (doc_id, target_type, target_id),
    INDEX idx_doc_links_target (target_type, target_id),
    CONSTRAINT fk_doc_links_doc FOREIGN KEY (doc_id)
      REFERENCES documents(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS anthropic_usage (
    id                    BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
    route                 VARCHAR(64)  NOT NULL,    -- 'chat' | 'briefing' | 'email_triage' | …
    model                 VARCHAR(64)  NOT NULL,    -- e.g. 'claude-haiku-4-5'
    input_tokens          INT          NOT NULL DEFAULT 0,
    output_tokens         INT          NOT NULL DEFAULT 0,
    cache_creation_tokens INT          NOT NULL DEFAULT 0,
    cache_read_tokens     INT          NOT NULL DEFAULT 0,
    cost_micros           BIGINT       NOT NULL DEFAULT 0,   -- micro-USD (10^-6 USD)
    created_at            BIGINT       NOT NULL,             -- ms epoch
    INDEX idx_usage_created (created_at),
    INDEX idx_usage_route   (route)
  ) ENGINE=InnoDB`,

  // Trend-sensing time series (NEXT-LEVEL-PLAN P1). Deterministic per-day
  // counts of terms extracted from public-source items (news/OSINT/crisis) —
  // never email content. signal_seen is the dedup ledger so 90 s polling never
  // double-counts an item; it is load-bearing, not an optimization.
  `CREATE TABLE IF NOT EXISTS signal_daily_counts (
    date  VARCHAR(10)  NOT NULL,
    kind  VARCHAR(16)  NOT NULL,
    term  VARCHAR(120) NOT NULL,
    count INT          NOT NULL DEFAULT 0,
    PRIMARY KEY (date, kind, term),
    INDEX idx_sdc_term (kind, term, date)
  ) ENGINE=InnoDB`,

  // Per-user upload tokens for UNATTENDED X capture (the browser extension /
  // local script posts to /api/osint/x-import with a bearer token instead of an
  // interactive session). Only the SHA-256 hash is stored — the plaintext is
  // shown once at generation and never recoverable (same discipline as ACLED).
  `CREATE TABLE IF NOT EXISTS x_upload_tokens (
    token_hash   VARCHAR(64)  NOT NULL,
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    label        VARCHAR(80)  NOT NULL DEFAULT '',
    created_at   DATETIME(3)  NOT NULL,
    last_used_at DATETIME(3)  NULL,
    PRIMARY KEY (token_hash),
    INDEX idx_xtok_user (user_email)
  ) ENGINE=InnoDB`,

  // Web-push subscriptions (installable app → OS notifications). One row per
  // browser endpoint; `seen_ids` is THAT device's watermark over the stable
  // alert ids from lib/alerts.ts, because the server keeps no global one.
  // When the alerts pass first saw each alert id (lib/alertFirstSeen.ts) —
  // the brief card's "Since this brief" line. 0 = there before the store began.
  `CREATE TABLE IF NOT EXISTS alert_first_seen (
    id         VARCHAR(191) NOT NULL,
    first_seen BIGINT       NOT NULL,
    last_seen  BIGINT       NOT NULL,
    PRIMARY KEY (id),
    INDEX idx_alert_seen_last (last_seen)
  )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint     VARCHAR(1024) NOT NULL,
    user_email   VARCHAR(255)  NOT NULL DEFAULT '',
    p256dh       VARCHAR(256)  NOT NULL,
    auth         VARCHAR(128)  NOT NULL,
    label        VARCHAR(80)   NOT NULL DEFAULT '',
    seen_ids     JSON          NULL,
    created_at   DATETIME(3)   NOT NULL,
    last_push_at DATETIME(3)   NULL,
    PRIMARY KEY (endpoint(255)),
    INDEX idx_push_user (user_email)
  ) ENGINE=InnoDB`,

  // Captured analysis articles (the reader-capture flow) — single articles the
  // user manually captures from content they're reading via their own access
  // (e.g. DoD MWR Libraries WSJ). Rolling working set, not an archive.
  `CREATE TABLE IF NOT EXISTS captured_articles (
    id           VARCHAR(40)  NOT NULL,
    url          VARCHAR(600) NOT NULL DEFAULT '',
    title        VARCHAR(400) NOT NULL,
    byline       VARCHAR(160) NULL,
    published_at VARCHAR(32)  NULL,
    source       VARCHAR(80)  NOT NULL DEFAULT 'Analysis',
    text         MEDIUMTEXT   NOT NULL,
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    captured_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id),
    INDEX idx_capart_time (captured_at)
  ) ENGINE=InnoDB`,

  // Captured map events (reader-capture from a public conflict map like
  // LiveUAMap that blocks datacenter IPs). Short, time-sensitive items — rolling
  // working set (14 days / newest 1000), same as x_items.
  `CREATE TABLE IF NOT EXISTS captured_events (
    id           VARCHAR(40)  NOT NULL,
    url          VARCHAR(600) NOT NULL,
    title        VARCHAR(300) NOT NULL,
    source_url   VARCHAR(600) NULL,
    published_at VARCHAR(32)  NULL,
    source       VARCHAR(80)  NOT NULL DEFAULT 'events',
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    captured_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id),
    INDEX idx_capev_time (captured_at)
  ) ENGINE=InnoDB`,

  // Captured official notices (browser-capture of a ministry's announcements
  // page — first source PRC MOFCOM, which has no API). A notice is a standing
  // record, so it keeps longer than events (180 days / newest 500).
  `CREATE TABLE IF NOT EXISTS captured_notices (
    id           VARCHAR(40)  NOT NULL,
    url          VARCHAR(600) NOT NULL,
    title        VARCHAR(300) NOT NULL,
    body         TEXT         NULL,
    published_on VARCHAR(10)  NULL,
    host         VARCHAR(120) NOT NULL,
    source       VARCHAR(40)  NOT NULL DEFAULT 'notices',
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    captured_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (id),
    INDEX idx_capnt_time (captured_at)
  ) ENGINE=InnoDB`,

  // UKMTO recent incidents (lib/ukmto.ts) — the Royal Navy's maritime
  // incident log, keyed by its own reference ("163-26"). Rows arrive from the
  // direct fetch when the host answers AND from a browser capture when it
  // does not (UKMTO is reported to block automated access). An incident is a
  // standing record: 180 days / newest 600. Positions are decimal degrees;
  // placement says whether they were reported or placed at a named area.
  `CREATE TABLE IF NOT EXISTS captured_ukmto (
    ref          VARCHAR(16)  NOT NULL,
    label        VARCHAR(40)  NOT NULL,
    incident_on  VARCHAR(10)  NULL,
    incident_at  VARCHAR(24)  NULL,
    reported_by  VARCHAR(80)  NULL,
    lat          DOUBLE       NULL,
    lon          DOUBLE       NULL,
    placement    VARCHAR(10)  NULL,
    area         VARCHAR(60)  NULL,
    body         TEXT         NOT NULL,
    url          VARCHAR(300) NOT NULL,
    via          VARCHAR(10)  NOT NULL DEFAULT 'fetch',
    user_email   VARCHAR(255) NOT NULL DEFAULT '',
    captured_at  DATETIME(3)  NOT NULL,
    PRIMARY KEY (ref),
    INDEX idx_ukmto_day (incident_on),
    INDEX idx_ukmto_time (captured_at)
  ) ENGINE=InnoDB`,

  // Term co-occurrence (lib/trends.recordDailySignals, PLAN §7 E3): watch×topic
  // and region×topic pairs per item, so "Hormuz and tanker rising together for
  // the first time in 60 days" is answerable. Public-source items only, same
  // boundary as signal_daily_counts; 90-day retention.
  `CREATE TABLE IF NOT EXISTS signal_pair_daily (
    date  VARCHAR(10)  NOT NULL,
    a     VARCHAR(140) NOT NULL,
    b     VARCHAR(140) NOT NULL,
    count INT          NOT NULL DEFAULT 0,
    PRIMARY KEY (date, a, b),
    INDEX idx_spd_pair (a, b, date)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS signal_seen (
    id   VARCHAR(40) NOT NULL PRIMARY KEY,
    date VARCHAR(10) NOT NULL,
    INDEX idx_seen_date (date)
  ) ENGINE=InnoDB`,

  // TDY / travel trips. The active trip (today within [start,end]) becomes the
  // user's "effective location", overriding home for weather + local news +
  // the morning brief, then auto-reverts when the trip ends.
  `CREATE TABLE IF NOT EXISTS trips (
    id          VARCHAR(36)  NOT NULL PRIMARY KEY,
    user_email  VARCHAR(255) NOT NULL DEFAULT '',
    label       VARCHAR(120) NOT NULL,
    location    VARCHAR(200) NOT NULL,
    lat         DOUBLE       NOT NULL,
    lon         DOUBLE       NOT NULL,
    start_date  VARCHAR(10)  NOT NULL,
    end_date    VARCHAR(10)  NOT NULL,
    tz          VARCHAR(64)  NULL,
    feed_key    VARCHAR(64)  NULL,
    notes       TEXT         NULL,
    source      VARCHAR(16)  NOT NULL DEFAULT 'manual',
    event_id    VARCHAR(255) NULL,
    created_at  DATETIME(3)  NOT NULL,
    INDEX idx_trips_dates (start_date, end_date)
  ) ENGINE=InnoDB`,

  // Keep-in-touch / relationship cadence. A roster of important people, each
  // with a check-in cadence; "last_contacted" is set manually (mark-contacted),
  // and the app surfaces who's due/overdue on the Calendar tab.
  `CREATE TABLE IF NOT EXISTS contacts (
    id             VARCHAR(36)  NOT NULL PRIMARY KEY,
    user_email     VARCHAR(255) NOT NULL DEFAULT '',
    name           VARCHAR(160) NOT NULL,
    email          VARCHAR(254) NULL,
    cadence_days   INT          NOT NULL DEFAULT 90,
    tier           VARCHAR(24)  NULL,
    last_contacted VARCHAR(10)  NULL,
    notes          TEXT         NULL,
    created_at     DATETIME(3)  NOT NULL,
    INDEX idx_contacts_name (name)
  ) ENGINE=InnoDB`,

  // Household bill sightings. The silence watch needs to know a biller's
  // cadence, which cannot be read from a single fetch window — it needs
  // memory. Keyed by message id so recording the same statement twice is a
  // no-op and the history stays honest across re-fetches.
  `CREATE TABLE IF NOT EXISTS household_bills (
    message_id   VARCHAR(80)  NOT NULL PRIMARY KEY,
    biller_id    VARCHAR(40)  NOT NULL,
    seen_date    VARCHAR(10)  NOT NULL,
    amount_cents INT          NULL,
    due_date     VARCHAR(10)  NULL,
    subject      VARCHAR(255) NULL,
    created_at   BIGINT       NOT NULL,
    INDEX idx_hb_biller (biller_id, seen_date)
  ) ENGINE=InnoDB`,

  // Persisted family deadlines. Without this the school digest's 14-day Gmail
  // window IS the memory: a form due in six weeks, mentioned once, vanished
  // from the board about a fortnight later while still being due. `state` is
  // the lifecycle (open/done/dismissed); LAPSED is derived from due_iso vs
  // today, never stored, so no sweeper job is needed and a row cannot rot into
  // the wrong state on a day the app was not opened.
  `CREATE TABLE IF NOT EXISTS family_deadlines (
    id          VARCHAR(160) NOT NULL,
    user_email  VARCHAR(255) NOT NULL DEFAULT '',
    title       VARCHAR(240) NOT NULL,
    detail      TEXT         NULL,
    due_iso     VARCHAR(10)  NULL,
    person_id   VARCHAR(40)  NULL,
    source_id   VARCHAR(80)  NOT NULL,
    buried      TINYINT(1)   NOT NULL DEFAULT 0,
    first_seen  DATETIME(3)  NOT NULL,
    last_seen   DATETIME(3)  NOT NULL,
    state       VARCHAR(16)  NOT NULL DEFAULT 'open',
    state_at    DATETIME(3)  NULL,
    snoozed_until VARCHAR(10) NULL,
    due_source  VARCHAR(8)   NULL,
    PRIMARY KEY (id, user_email),
    INDEX idx_fd_user (user_email, due_iso)
  ) ENGINE=InnoDB`,

  // The running brief per family member (REVIEW-2026-10 F4): the previous
  // text plus only NEW mail goes to the model, which updates it. source_ids
  // = the message ids the brief has incorporated, so "new" is a set
  // difference, never a guess.
  `CREATE TABLE IF NOT EXISTS family_person_brief (
    user_email  VARCHAR(255) NOT NULL,
    person_id   VARCHAR(40)  NOT NULL,
    summary     TEXT         NOT NULL,
    whats_new   TEXT         NULL,
    source_ids  JSON         NULL,
    updated_at  BIGINT       NOT NULL,
    PRIMARY KEY (user_email, person_id)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS thread_sessions (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    date          VARCHAR(10) NOT NULL UNIQUE,
    generated_at  DATETIME(3) NOT NULL,
    through_line  TEXT        NOT NULL,
    article_count INT         NOT NULL DEFAULT 0,
    article_hash  VARCHAR(16) NOT NULL DEFAULT ''  -- article set + ctx; match = replay, don't regenerate
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS threads (
    id                  INT AUTO_INCREMENT PRIMARY KEY,
    session_id          INT          NOT NULL,
    label               VARCHAR(255) NOT NULL,
    headline            TEXT         NOT NULL,
    summary             TEXT         NOT NULL,
    trend               VARCHAR(16)  NOT NULL,
    sources             JSON         NOT NULL,
    newsletter_context  TEXT         NULL,
    article_ids         JSON         NOT NULL,
    INDEX idx_threads_label (label),
    INDEX idx_threads_session (session_id),
    FULLTEXT INDEX idx_threads_fts (label, headline, summary),
    CONSTRAINT fk_threads_session FOREIGN KEY (session_id)
      REFERENCES thread_sessions(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
];

// Additive column migrations for already-existing tables. MySQL < 8.0.29 has
// no `ADD COLUMN IF NOT EXISTS`, so we ignore "duplicate column" errors and
// let everything else surface.
// (table, column, ALTER statement). Each runs only if the column is absent —
// we look up information_schema first so a transient failure mid-rollout
// doesn't leave the schema half-applied with no recovery path. Repeated boots
// of the same version are no-ops.
const COLUMN_MIGRATIONS: { table: string; column: string; ddl: string }[] = [
  // Newsletter summaries are per user (review 2026-12-21): each comes from its
  // owner's inbox. '' = pre-split rows, honoured as the OWNER's (lib/userScope).
  { table: "newsletter_cache", column: "user_email", ddl: "ALTER TABLE newsletter_cache ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT '', ADD INDEX idx_nl_user (user_email, cached_at)" },
  // Daily snapshot automatic send (2026-12-07, step 2). refresh_enc holds the
  // signed-in Google refresh token ENCRYPTED (lib/tokenVault.ts), kept only
  // while the daily send is on.
  { table: "snapshot_settings", column: "auto_enabled", ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_enabled TINYINT NOT NULL DEFAULT 0" },
  { table: "snapshot_settings", column: "auto_time",    ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_time VARCHAR(5) NOT NULL DEFAULT '05:30'" },
  { table: "snapshot_settings", column: "auto_zone",    ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_zone VARCHAR(64) NOT NULL DEFAULT 'UTC'" },
  { table: "snapshot_settings", column: "refresh_enc",  ddl: "ALTER TABLE snapshot_settings ADD COLUMN refresh_enc TEXT NULL" },
  { table: "snapshot_settings", column: "auto_day",     ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_day CHAR(10) NULL" },
  { table: "snapshot_settings", column: "auto_ok",      ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_ok TINYINT NOT NULL DEFAULT 0" },
  { table: "snapshot_settings", column: "auto_tries",   ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_tries INT NOT NULL DEFAULT 0" },
  { table: "snapshot_settings", column: "auto_at",      ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_at DATETIME(3) NULL" },
  { table: "snapshot_settings", column: "auto_error",   ddl: "ALTER TABLE snapshot_settings ADD COLUMN auto_error VARCHAR(255) NULL" },
  { table: "user_prefs",  column: "vip_senders",               ddl: "ALTER TABLE user_prefs ADD COLUMN vip_senders                JSON NULL" },
  { table: "user_prefs",  column: "mute_senders",              ddl: "ALTER TABLE user_prefs ADD COLUMN mute_senders               JSON NULL" },
  { table: "user_prefs",  column: "dismissed_vip_suggestions", ddl: "ALTER TABLE user_prefs ADD COLUMN dismissed_vip_suggestions  JSON NULL" },
  // Watchlist recommendations the user has declined — bare term = "stop
  // suggesting I add this", "drop:term" = "stop suggesting I remove it".
  { table: "user_prefs",  column: "dismissed_watch_suggestions", ddl: "ALTER TABLE user_prefs ADD COLUMN dismissed_watch_suggestions JSON NULL" },
  { table: "user_prefs",  column: "tracked_locations",         ddl: "ALTER TABLE user_prefs ADD COLUMN tracked_locations          JSON NULL" },
  { table: "user_prefs",  column: "markets_watchlist",         ddl: "ALTER TABLE user_prefs ADD COLUMN markets_watchlist          JSON NULL" },
  { table: "user_prefs",  column: "osint_feeds",               ddl: "ALTER TABLE user_prefs ADD COLUMN osint_feeds                JSON NULL" },
  { table: "user_memory", column: "pending_exchanges",         ddl: "ALTER TABLE user_memory ADD COLUMN pending_exchanges JSON NULL" },
  { table: "briefing_cache", column: "tz",                     ddl: "ALTER TABLE briefing_cache ADD COLUMN tz VARCHAR(64) NOT NULL DEFAULT 'UTC'" },
  // Threads-first landing (2026-10-05): the day's generation count, so a feed
  // that moves through the day cannot spend past THREADS_MAX_GENERATIONS.
  { table: "thread_sessions", column: "generations",           ddl: "ALTER TABLE thread_sessions ADD COLUMN generations INT NOT NULL DEFAULT 1" },
  { table: "threads",         column: "amc",                   ddl: "ALTER TABLE threads ADD COLUMN amc TEXT NULL" },
  // Dates in your mail (2026-10-05): the triage's `dates` ride the same cache row.
  { table: "email_classification_cache", column: "dates",      ddl: "ALTER TABLE email_classification_cache ADD COLUMN dates JSON NULL" },
  // The "why" line (2026-10-06): the triage's one-clause reason rides the same row.
  { table: "email_classification_cache", column: "why",        ddl: "ALTER TABLE email_classification_cache ADD COLUMN why VARCHAR(255) NULL" },
  { table: "news_overview_cache", column: "ctx_hash",          ddl: "ALTER TABLE news_overview_cache ADD COLUMN ctx_hash VARCHAR(16) NOT NULL DEFAULT ''" },
  // Threads run on Opus over the whole article set — the priciest call in the
  // app. Hash of the article ids + user context; an unchanged set replays the
  // stored session instead of regenerating.
  { table: "thread_sessions", column: "article_hash",          ddl: "ALTER TABLE thread_sessions ADD COLUMN article_hash VARCHAR(16) NOT NULL DEFAULT ''" },
  // Family tab: the declared household roster + watched school/household senders.
  { table: "user_prefs", column: "family_profile",              ddl: "ALTER TABLE user_prefs ADD COLUMN family_profile JSON NULL" },
  { table: "user_prefs",  column: "ai_enabled",                ddl: "ALTER TABLE user_prefs ADD COLUMN ai_enabled TINYINT(1) NOT NULL DEFAULT 1" },
  { table: "user_prefs",  column: "ai_feature_toggles",        ddl: "ALTER TABLE user_prefs ADD COLUMN ai_feature_toggles JSON NULL" },
  { table: "user_prefs",  column: "disabled_news_sources",     ddl: "ALTER TABLE user_prefs ADD COLUMN disabled_news_sources JSON NULL" },
  { table: "warning_daily", column: "mobility_count",          ddl: "ALTER TABLE warning_daily ADD COLUMN mobility_count INT NULL" },
  // The SITREP strip's fourth and fifth LEDs, recorded from PLAN §6 D1 on;
  // NULL on older rows (unobserved, not green).
  { table: "sitrep_status_daily", column: "infra",             ddl: "ALTER TABLE sitrep_status_daily ADD COLUMN infra VARCHAR(1) NULL" },
  { table: "sitrep_status_daily", column: "spectrum",          ddl: "ALTER TABLE sitrep_status_daily ADD COLUMN spectrum VARCHAR(1) NULL" },
  { table: "family_deadlines", column: "snoozed_until",        ddl: "ALTER TABLE family_deadlines ADD COLUMN snoozed_until VARCHAR(10) NULL" },
  // Set date (2026-10-06): "user" marks a date the operator set or cleared; an extraction never overwrites it.
  { table: "family_deadlines", column: "due_source",           ddl: "ALTER TABLE family_deadlines ADD COLUMN due_source VARCHAR(8) NULL" },
  { table: "x_upload_tokens", column: "expected_interval_hours", ddl: "ALTER TABLE x_upload_tokens ADD COLUMN expected_interval_hours INT NULL" },
  { table: "user_prefs",  column: "mission_profile",           ddl: "ALTER TABLE user_prefs ADD COLUMN mission_profile JSON NULL" },
  { table: "user_prefs",  column: "newsletter_sources",        ddl: "ALTER TABLE user_prefs ADD COLUMN newsletter_sources JSON NULL" },
  { table: "user_prefs",  column: "metar_stations",            ddl: "ALTER TABLE user_prefs ADD COLUMN metar_stations JSON NULL" },
  { table: "user_prefs",  column: "force_locations",           ddl: "ALTER TABLE user_prefs ADD COLUMN force_locations JSON NULL" },
  { table: "user_prefs",  column: "countries_of_interest",     ddl: "ALTER TABLE user_prefs ADD COLUMN countries_of_interest JSON NULL" },
  { table: "documents",   column: "archived",                  ddl: "ALTER TABLE documents ADD COLUMN archived TINYINT(1) NOT NULL DEFAULT 0" },
  { table: "user_prefs",  column: "acled_email",               ddl: "ALTER TABLE user_prefs ADD COLUMN acled_email    VARCHAR(255) NULL" },
  { table: "user_prefs",  column: "acled_password",            ddl: "ALTER TABLE user_prefs ADD COLUMN acled_password TEXT NULL" },
  { table: "user_prefs",  column: "sitrep_bases",              ddl: "ALTER TABLE user_prefs ADD COLUMN sitrep_bases JSON NULL" },
  { table: "user_prefs",  column: "timezone_mode",             ddl: "ALTER TABLE user_prefs ADD COLUMN timezone_mode VARCHAR(16) NOT NULL DEFAULT 'auto'" },
  { table: "documents",       column: "aliases",  ddl: "ALTER TABLE documents ADD COLUMN aliases JSON NULL" },
  { table: "documents",       column: "collection", ddl: "ALTER TABLE documents ADD COLUMN collection VARCHAR(64) NULL" },
  { table: "documents",       column: "doc_type",   ddl: "ALTER TABLE documents ADD COLUMN doc_type VARCHAR(16) NOT NULL DEFAULT 'note'" },
  { table: "documents",       column: "props",      ddl: "ALTER TABLE documents ADD COLUMN props JSON NULL" },
  { table: "document_links",  column: "relation", ddl: "ALTER TABLE document_links ADD COLUMN relation VARCHAR(16) NULL" },
  { table: "document_links",  column: "note",     ddl: "ALTER TABLE document_links ADD COLUMN note VARCHAR(500) NULL" },
  // P7 instrumentation: wall-time of the model call and (where measurable) the
  // upstream assembly phase, so latency claims cite measured baselines.
  { table: "anthropic_usage", column: "duration_ms",           ddl: "ALTER TABLE anthropic_usage ADD COLUMN duration_ms INT NULL" },
  { table: "anthropic_usage", column: "assembly_ms",           ddl: "ALTER TABLE anthropic_usage ADD COLUMN assembly_ms INT NULL" },
  // Cross-device sync of the newsletter hide/keep sets (previously localStorage
  // only, so a newsletter dismissed on desktop reappeared on mobile).
  { table: "newsletter_prefs", column: "dismissed",            ddl: "ALTER TABLE newsletter_prefs ADD COLUMN dismissed JSON NULL" },
  { table: "newsletter_prefs", column: "kept",                 ddl: "ALTER TABLE newsletter_prefs ADD COLUMN kept      JSON NULL" },
  // Calendar-derived TDY trips: `source` distinguishes auto-synced ('calendar')
  // from hand-entered ('manual') trips so a re-sync never clobbers manual ones;
  // `event_id` keys a calendar trip to its source event for idempotent upsert.
  // Captured map events carry their REPORTED coordinates when the page had
  // them (2026-10-27): a placed event joins a strait / base / country by
  // distance. NULL = the page carried none; never filled in.
  // A declared theme attached to I&W boards (2026-11-04): problem ids, JSON.
  { table: "osint_themes", column: "boards", ddl: "ALTER TABLE osint_themes ADD COLUMN boards JSON NULL" },
  // Theme tuning (2026-11-08): exclusion phrases and the suggested terms the
  // crew declined ("never suggest" — permanent).
  { table: "osint_themes", column: "exclude", ddl: "ALTER TABLE osint_themes ADD COLUMN exclude JSON NULL" },
  { table: "osint_themes", column: "dismissed", ddl: "ALTER TABLE osint_themes ADD COLUMN dismissed JSON NULL" },
  { table: "captured_events", column: "lat", ddl: "ALTER TABLE captured_events ADD COLUMN lat DOUBLE NULL" },
  { table: "captured_events", column: "lon", ddl: "ALTER TABLE captured_events ADD COLUMN lon DOUBLE NULL" },
  { table: "trips", column: "source",   ddl: "ALTER TABLE trips ADD COLUMN source   VARCHAR(16)  NOT NULL DEFAULT 'manual'" },
  { table: "trips", column: "event_id", ddl: "ALTER TABLE trips ADD COLUMN event_id VARCHAR(255) NULL" },
  // Multi-user split (phase 1): personal surfaces gain a user_email key.
  // Pre-split rows keep user_email = '' and read as the owner's legacy rows.
  { table: "briefing_cache",  column: "user_email", ddl: "ALTER TABLE briefing_cache  ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "surface_state",   column: "user_email", ddl: "ALTER TABLE surface_state   ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "app_ui_state",    column: "user_email", ddl: "ALTER TABLE app_ui_state    ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "user_memory",     column: "user_email", ddl: "ALTER TABLE user_memory     ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "anthropic_usage", column: "user_email", ddl: "ALTER TABLE anthropic_usage ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  // Phase 2b satellites: same legacy-'' pattern.
  { table: "saved_items",      column: "user_email", ddl: "ALTER TABLE saved_items      ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "article_prefs",    column: "user_email", ddl: "ALTER TABLE article_prefs    ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "newsletter_prefs", column: "user_email", ddl: "ALTER TABLE newsletter_prefs ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "trips",            column: "user_email", ddl: "ALTER TABLE trips            ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  { table: "contacts",         column: "user_email", ddl: "ALTER TABLE contacts         ADD COLUMN user_email VARCHAR(255) NOT NULL DEFAULT ''" },
  // Mission-line outcome (the one-tap "how did it go", lib/lineVerify).
  { table: "mission_lines", column: "outcome",    ddl: "ALTER TABLE mission_lines ADD COLUMN outcome    VARCHAR(12)  NULL" },
  { table: "mission_lines", column: "outcome_by", ddl: "ALTER TABLE mission_lines ADD COLUMN outcome_by VARCHAR(255) NULL" },
  { table: "mission_lines", column: "outcome_at", ddl: "ALTER TABLE mission_lines ADD COLUMN outcome_at DATETIME(3)  NULL" },
];

// Primary-key rebuilds for the multi-user split: the personal tables move to
// (original key, user_email) composite PKs. Each runs only when the PRIMARY
// index doesn't yet include user_email (fresh installs create the composite
// PK directly, so these are no-ops there). Runs AFTER COLUMN_MIGRATIONS so
// the column is guaranteed to exist.
// Each entry runs its DDL when the table's PRIMARY KEY does not yet include
// `column` — the column IS the marker for "this rebuild already happened".
const KEY_MIGRATIONS: { table: string; column: string; ddl: string }[] = [
  { table: "briefing_cache", column: "user_email", ddl: "ALTER TABLE briefing_cache DROP PRIMARY KEY, ADD PRIMARY KEY (date, user_email)" },
  { table: "surface_state",  column: "user_email", ddl: "ALTER TABLE surface_state  DROP PRIMARY KEY, ADD PRIMARY KEY (surface, user_email)" },
  { table: "app_ui_state",   column: "user_email", ddl: "ALTER TABLE app_ui_state   DROP PRIMARY KEY, ADD PRIMARY KEY (user_email)" },
  { table: "user_memory",    column: "user_email", ddl: "ALTER TABLE user_memory    DROP PRIMARY KEY, ADD PRIMARY KEY (user_email)" },
  { table: "saved_items",      column: "user_email", ddl: "ALTER TABLE saved_items      DROP PRIMARY KEY, ADD PRIMARY KEY (id, user_email)" },
  { table: "article_prefs",    column: "user_email", ddl: "ALTER TABLE article_prefs    DROP PRIMARY KEY, ADD PRIMARY KEY (user_email)" },
  { table: "newsletter_prefs", column: "user_email", ddl: "ALTER TABLE newsletter_prefs DROP PRIMARY KEY, ADD PRIMARY KEY (user_email)" },
  // Cross-device brief: one row per zone so two devices in different timezones
  // (Auto mode, traveling) stop ping-pong regenerating over each other.
  { table: "briefing_cache", column: "tz", ddl: "ALTER TABLE briefing_cache DROP PRIMARY KEY, ADD PRIMARY KEY (date, user_email, tz)" },
];

interface ColumnRow extends RowDataPacket { cnt: number }

async function columnExists(pool: mysql.Pool, table: string, column: string): Promise<boolean> {
  const [rows] = await pool.query<ColumnRow[]>(
    `SELECT COUNT(*) AS cnt FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [table, column]
  );
  return rows.length > 0 && Number(rows[0].cnt) > 0;
}

async function pkIncludes(pool: mysql.Pool, table: string, column: string): Promise<boolean> {
  const [rows] = await pool.query<ColumnRow[]>(
    `SELECT COUNT(*) AS cnt FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = ? AND index_name = 'PRIMARY' AND column_name = ?`,
    [table, column]
  );
  return rows.length > 0 && Number(rows[0].cnt) > 0;
}

let initPromise: Promise<mysql.Pool> | null = null;

const SECONDARY_INDEXES = [
  { table: "trips",       index: "idx_trips_user",    ddl: "ALTER TABLE trips       ADD INDEX idx_trips_user (user_email, start_date)" },
  { table: "contacts",    index: "idx_contacts_user", ddl: "ALTER TABLE contacts    ADD INDEX idx_contacts_user (user_email)" },
  { table: "saved_items", index: "idx_saved_user",    ddl: "ALTER TABLE saved_items ADD INDEX idx_saved_user (user_email, saved_at)" },
];

// ── Cold-start fast path (housekeeping 2026-11-04) ─────────────────────────
// Every cold process used to run all ~150 schema statements (53 CREATE TABLE
// IF NOT EXISTS, a column / key / index probe per migration, the owner
// backfill) before its first query. Now a FINGERPRINT of the whole schema
// definition (+ the owner, whose backfill is part of it) is stored in
// `schema_meta`; when it matches AND every table exists, the full pass is
// skipped — three queries instead of ~150. Any change to a CREATE, a
// migration or an index changes the fingerprint and the next boot runs the
// full (idempotent) pass and stamps the new one. A table dropped by hand is
// caught by the table count, so the fast path can never hide a missing table.
const SCHEMA_TABLES = SCHEMA_STATEMENTS.map((s) => /CREATE TABLE IF NOT EXISTS\s+`?(\w+)`?/i.exec(s)?.[1]).filter((t): t is string => !!t);
function schemaFingerprint(): string {
  const owner = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  return createHash("sha256")
    .update(JSON.stringify([SCHEMA_STATEMENTS, COLUMN_MIGRATIONS, KEY_MIGRATIONS, SECONDARY_INDEXES, owner]))
    .digest("hex").slice(0, 32);
}
interface MetaRow extends RowDataPacket { v: string }

async function schemaIsCurrent(pool: mysql.Pool, fp: string): Promise<boolean> {
  await pool.query("CREATE TABLE IF NOT EXISTS schema_meta (k VARCHAR(32) PRIMARY KEY, v VARCHAR(128) NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)");
  const [rows] = await pool.query<MetaRow[]>("SELECT v FROM schema_meta WHERE k = 'schema'");
  if (rows[0]?.v !== fp) return false;
  const [cnt] = await pool.query<ColumnRow[]>(
    `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN (?)`,
    [SCHEMA_TABLES],
  );
  return Number(cnt[0]?.cnt ?? 0) >= SCHEMA_TABLES.length;
}

async function initSchema(pool: mysql.Pool): Promise<mysql.Pool> {
  const fp = schemaFingerprint();
  try { if (await schemaIsCurrent(pool, fp)) return pool; } catch { /* fall through to the full pass */ }
  await fullSchemaPass(pool);
  await pool.query("INSERT INTO schema_meta (k, v) VALUES ('schema', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [fp]).catch(() => {});
  return pool;
}

async function fullSchemaPass(pool: mysql.Pool): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await pool.query(stmt);
  }
  for (const { table, column, ddl } of COLUMN_MIGRATIONS) {
    if (await columnExists(pool, table, column)) continue;
    try {
      await pool.query(ddl);
    } catch (err) {
      const code = (err as { code?: string }).code;
      // Still tolerate ER_DUP_FIELDNAME in case of a race between the check
      // and the ALTER (e.g. two concurrent boots).
      if (code !== "ER_DUP_FIELDNAME") throw err;
    }
  }
  for (const { table, column, ddl } of KEY_MIGRATIONS) {
    if (await pkIncludes(pool, table, column)) continue;
    await pool.query(ddl);
  }
  // One-time legacy backfill: stamp pre-multi-user rows (user_email = '')
  // with the OWNER's email so the '' fallback branches become dead paths.
  // Fixes the shadowing class outright (e.g. a fresh owner-keyed user_memory
  // row hiding the legacy row's content) and means a session that somehow
  // carries no email matches NOTHING instead of the owner's legacy data.
  // UPDATE IGNORE: if an owner-keyed row already exists (PK conflict), the
  // legacy row is left in place and the read-side exact-first fallback still
  // resolves correctly. Idempotent — after the first boot there are no ''
  // rows left to touch. anthropic_usage deliberately keeps '' (= "shared").
  const owner = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  if (owner) {
    for (const table of ["briefing_cache", "user_memory", "surface_state", "app_ui_state",
                         "saved_items", "article_prefs", "newsletter_prefs", "trips", "contacts"]) {
      await pool.query(`UPDATE IGNORE ${table} SET user_email = ? WHERE user_email = ''`, [owner]).catch(() => {});
    }
  }
  // Secondary indexes for the new per-user predicates (PKs don't cover them:
  // saved_items' PK is (id, user_email) — id leftmost — and trips/contacts
  // keep their id PKs). Without these, per-user list queries are table scans.
  for (const { table, index, ddl } of SECONDARY_INDEXES) {
    const [idx] = await pool.query<ColumnRow[]>(
      `SELECT COUNT(*) AS cnt FROM information_schema.statistics
       WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`,
      [table, index]
    );
    if (Number(idx[0]?.cnt ?? 0) === 0) await pool.query(ddl);
  }
}

export function getDb(): Promise<mysql.Pool> {
  if (!initPromise) {
    if (!DB_CONFIG.host || !DB_CONFIG.user || !DB_CONFIG.database) {
      return Promise.reject(
        new Error(
          "Database env vars missing (DB_HOST/DB_USER/DB_NAME). " +
            "On GoDaddy these are auto-injected; locally, set them in .env."
        )
      );
    }
    const pool = mysql.createPool(DB_CONFIG);
    initPromise = initSchema(pool).catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export default getDb;
