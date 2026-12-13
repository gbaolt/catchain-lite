-- CATchain-Lite centralised baseline (I4): schema.
-- Run with search_path set to the target schema (see catchain_baseline.db).
-- pgcrypto must already exist in schema public.

CREATE DOMAIN uint256 AS numeric(78, 0)
    CHECK (VALUE >= 0 AND VALUE <= 115792089237316195423570985008687907853269984665640564039457584007913129639935);

CREATE DOMAIN bytes32 AS bytea
    CHECK (octet_length(VALUE) = 32);

-- Deployment-time constants and counters (CarbonCredit.buffer, Registry next id, certifier ptr).
CREATE TABLE config (
    key   text PRIMARY KEY,
    value text NOT NULL
);

CREATE TABLE counters (
    name  text PRIMARY KEY,
    value bigint NOT NULL
);

CREATE TABLE roles (
    principal text NOT NULL,
    role      text NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'CERTIFIER', 'ENTITY')),
    PRIMARY KEY (principal, role)
);

CREATE TABLE certifiers (
    pos  integer PRIMARY KEY CHECK (pos >= 0 AND pos < 16),
    addr text NOT NULL
);

CREATE TABLE affiliations (
    certifier  text NOT NULL,
    entity     text NOT NULL,
    affiliated boolean NOT NULL,
    PRIMARY KEY (certifier, entity)
);

CREATE TABLE goals (
    entity       text NOT NULL,
    year         bigint NOT NULL,
    target_t     uint256 NOT NULL,
    doc_hash     bytes32 NOT NULL,
    published_at bigint NOT NULL,
    PRIMARY KEY (entity, year)
);

-- Project.state: 0 NONE, 1 REGISTERED, 2 ASSIGNED, 3 VALIDATED, 4 REJECTED,
-- 5 REPORTED, 6 VERIFIED, 7 ISSUED, 8 REVOKED.
CREATE TABLE projects (
    id         bigint PRIMARY KEY,
    entity     text NOT NULL,
    certifier  text,
    state      smallint NOT NULL CHECK (state BETWEEN 0 AND 8),
    year       bigint NOT NULL,
    expected_t uint256 NOT NULL,
    due_date   bigint NOT NULL,
    pdd_hash   bytes32,
    v_hash     bytes32,
    r_hash     bytes32,
    on_time    boolean NOT NULL DEFAULT false,
    disclosed  integer NOT NULL DEFAULT 0,
    baseline_t uint256 NOT NULL DEFAULT 0,
    verified_t uint256 NOT NULL DEFAULT 0,
    criteria   integer[] NOT NULL DEFAULT '{0,0,0,0,0,0,0,0,0,0}'
               CHECK (array_length(criteria, 1) = 10),
    ci_bps     integer NOT NULL DEFAULT 0 CHECK (ci_bps BETWEEN 0 AND 10000),
    reward     uint256 NOT NULL DEFAULT 0,
    buffer     uint256 NOT NULL DEFAULT 0
);

CREATE TABLE stats (
    entity   text PRIMARY KEY,
    reports  bigint NOT NULL DEFAULT 0,
    on_time  bigint NOT NULL DEFAULT 0,
    verified bigint NOT NULL DEFAULT 0,
    met      bigint NOT NULL DEFAULT 0
);

CREATE TABLE annual (
    entity   text NOT NULL,
    year     bigint NOT NULL,
    annual_t uint256 NOT NULL,
    PRIMARY KEY (entity, year)
);

CREATE TABLE certifications (
    entity  text NOT NULL,
    year    bigint NOT NULL,
    gap     uint256 NOT NULL,
    retired uint256 NOT NULL,
    PRIMARY KEY (entity, year)
);

-- CredibilityIndex weights: 5 objective, 5 subjective, alpha, beta (all bps) + lock flag.
CREATE TABLE weights (
    id      integer PRIMARY KEY CHECK (id = 1),
    w_crr   integer NOT NULL DEFAULT 0,
    w_time  integer NOT NULL DEFAULT 0,
    w_fulf  integer NOT NULL DEFAULT 0,
    w_comp  integer NOT NULL DEFAULT 0,
    w_tran  integer NOT NULL DEFAULT 0,
    w_innov integer NOT NULL DEFAULT 0,
    w_align integer NOT NULL DEFAULT 0,
    w_comm  integer NOT NULL DEFAULT 0,
    w_cons  integer NOT NULL DEFAULT 0,
    w_long  integer NOT NULL DEFAULT 0,
    alpha   integer NOT NULL DEFAULT 0,
    beta    integer NOT NULL DEFAULT 0,
    locked  boolean NOT NULL DEFAULT false
);

-- CarbonCredit ERC-1155 balances; token_id = project id.
CREATE TABLE balances (
    account  text NOT NULL,
    token_id bigint NOT NULL,
    amount   uint256 NOT NULL,
    PRIMARY KEY (account, token_id)
);

CREATE TABLE retirements (
    id         bigserial PRIMARY KEY,
    account    text NOT NULL,
    token_id   bigint NOT NULL,
    amount     uint256 NOT NULL,
    year       bigint NOT NULL,
    claim_hash bytes32
);

CREATE TABLE revocations (
    project_id  bigint PRIMARY KEY,
    burned      uint256 NOT NULL,
    from_buffer uint256 NOT NULL,
    reason      text NOT NULL
);

-- Append-only, SHA-256 hash-chained audit log.
-- row_hash = sha256(prev_hash || utf8(seq || '|' || actor || '|' || action || '|' || payload::text))
-- Genesis prev_hash = 32 zero bytes.
CREATE TABLE audit_log (
    seq       bigserial PRIMARY KEY,
    ts        timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor     text NOT NULL,
    action    text NOT NULL,
    payload   jsonb NOT NULL,
    prev_hash bytea NOT NULL CHECK (octet_length(prev_hash) = 32),
    row_hash  bytea NOT NULL CHECK (octet_length(row_hash) = 32)
);

INSERT INTO counters (name, value) VALUES ('next_project_id', 1), ('cert_ptr', 0);
INSERT INTO weights (id) VALUES (1);

-- Triggers --------------------------------------------------------------------

CREATE FUNCTION trg_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit log is append-only';
END $$;

CREATE TRIGGER audit_log_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION trg_audit_append_only();

-- Goals are write-once (mirrors Registry.publishGoal, which has no update path).
CREATE FUNCTION trg_goals_write_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'goal exists';
END $$;

CREATE TRIGGER goals_write_once
    BEFORE UPDATE OR DELETE ON goals
    FOR EACH ROW EXECUTE FUNCTION trg_goals_write_once();

-- State machine: only the transitions in ARCHITECTURE.md section 3 are allowed.
CREATE FUNCTION trg_project_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state <> 1 THEN
            RAISE EXCEPTION 'bad state';
        END IF;
    ELSIF NEW.state <> OLD.state AND NOT (
           (OLD.state = 1 AND NEW.state = 2)
        OR (OLD.state = 2 AND NEW.state IN (3, 4))
        OR (OLD.state = 3 AND NEW.state = 5)
        OR (OLD.state = 5 AND NEW.state = 6)
        OR (OLD.state = 6 AND NEW.state IN (7, 8))
        OR (OLD.state = 7 AND NEW.state = 8)
    ) THEN
        RAISE EXCEPTION 'bad state';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER projects_state_machine
    BEFORE INSERT OR UPDATE ON projects
    FOR EACH ROW EXECUTE FUNCTION trg_project_state();

-- Read-only views for app_user --------------------------------------------------

CREATE VIEW v_roles AS SELECT * FROM roles;
CREATE VIEW v_certifiers AS SELECT * FROM certifiers;
CREATE VIEW v_affiliations AS SELECT * FROM affiliations;
CREATE VIEW v_goals AS SELECT * FROM goals;
CREATE VIEW v_projects AS SELECT * FROM projects;
CREATE VIEW v_stats AS SELECT * FROM stats;
CREATE VIEW v_annual AS SELECT * FROM annual;
CREATE VIEW v_certifications AS SELECT * FROM certifications;
CREATE VIEW v_weights AS SELECT * FROM weights;
CREATE VIEW v_balances AS SELECT * FROM balances;
CREATE VIEW v_retirements AS SELECT * FROM retirements;
CREATE VIEW v_revocations AS SELECT * FROM revocations;
CREATE VIEW v_audit_log AS SELECT * FROM audit_log;
CREATE VIEW v_config AS SELECT * FROM config;
