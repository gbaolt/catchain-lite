-- CATchain-Lite centralised baseline (I4): the registry operations.
-- Every public function is SECURITY DEFINER, takes the caller principal first,
-- and mirrors the Vyper contracts' role checks, revert strings, and integer math.
-- p_now stands in for block.timestamp so tests are deterministic.

-- Internal helpers --------------------------------------------------------------

CREATE FUNCTION _now_default() RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT floor(extract(epoch FROM clock_timestamp()))::bigint
$$;

CREATE FUNCTION _audit(p_actor text, p_action text, p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_prev bytea;
    v_seq  bigint;
    v_text text;
BEGIN
    -- Serialise appends so the chain stays linear under concurrency.
    PERFORM pg_advisory_xact_lock(hashtext(current_schema() || '.audit_log'));
    SELECT row_hash INTO v_prev FROM audit_log ORDER BY seq DESC LIMIT 1;
    IF v_prev IS NULL THEN
        v_prev := decode(repeat('00', 32), 'hex');
    END IF;
    v_seq := nextval(pg_get_serial_sequence('audit_log', 'seq'));
    v_text := v_seq::text || '|' || p_actor || '|' || p_action || '|' || p_payload::text;
    INSERT INTO audit_log (seq, actor, action, payload, prev_hash, row_hash)
    VALUES (v_seq, p_actor, p_action, p_payload, v_prev,
            public.digest(v_prev || convert_to(v_text, 'UTF8'), 'sha256'));
END $$;

CREATE FUNCTION _has_role(p_who text, p_role text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
    SELECT EXISTS (SELECT 1 FROM roles WHERE principal = p_who AND role = p_role)
$$;

CREATE FUNCTION _require_role(p_who text, p_role text, p_msg text DEFAULT 'access denied') RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
    IF NOT _has_role(p_who, p_role) THEN
        RAISE EXCEPTION '%', p_msg;
    END IF;
END $$;

CREATE FUNCTION _hex(p bytea) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN p IS NULL THEN NULL ELSE '0x' || encode(p, 'hex') END
$$;

CREATE FUNCTION _balance(p_account text, p_token bigint) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
    SELECT COALESCE((SELECT amount FROM balances WHERE account = p_account AND token_id = p_token), 0)
$$;

CREATE FUNCTION _credit(p_account text, p_token bigint, p_amt numeric) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path FROM CURRENT AS $$
    INSERT INTO balances (account, token_id, amount) VALUES (p_account, p_token, p_amt)
    ON CONFLICT (account, token_id) DO UPDATE SET amount = balances.amount + EXCLUDED.amount
$$;

CREATE FUNCTION _debit(p_account text, p_token bigint, p_amt numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
    IF _balance(p_account, p_token) < p_amt THEN
        RAISE EXCEPTION 'insufficient balance';
    END IF;
    UPDATE balances SET amount = amount - p_amt WHERE account = p_account AND token_id = p_token;
END $$;

-- CredibilityIndex.computeCI: CI = (alpha*O + beta*S) // 10^8.
CREATE FUNCTION compute_ci(p_criteria integer[]) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    w weights%ROWTYPE;
    o numeric;
    s numeric;
BEGIN
    SELECT * INTO w FROM weights WHERE id = 1;
    o := w.w_crr::numeric * p_criteria[1] + w.w_time::numeric * p_criteria[2]
       + w.w_fulf::numeric * p_criteria[3] + w.w_comp::numeric * p_criteria[4]
       + w.w_tran::numeric * p_criteria[5];
    s := w.w_innov::numeric * p_criteria[6] + w.w_align::numeric * p_criteria[7]
       + w.w_comm::numeric * p_criteria[8] + w.w_cons::numeric * p_criteria[9]
       + w.w_long::numeric * p_criteria[10];
    RETURN div(w.alpha::numeric * o + w.beta::numeric * s, 100000000)::integer;
END $$;

-- 1. CredibilityIndex.setWeights ---------------------------------------------------

CREATE FUNCTION set_weights(p_caller text, p_obj integer[], p_subj integer[],
                            p_alpha integer, p_beta integer,
                            p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_locked boolean;
BEGIN
    PERFORM _require_role(p_caller, 'MANAGER');
    SELECT locked INTO v_locked FROM weights WHERE id = 1;
    IF v_locked THEN
        RAISE EXCEPTION 'weights locked';
    END IF;
    IF array_length(p_obj, 1) IS DISTINCT FROM 5 OR array_length(p_subj, 1) IS DISTINCT FROM 5
       OR p_alpha IS NULL OR p_beta IS NULL
       OR p_alpha < 0 OR p_beta < 0 OR p_alpha > 65535 OR p_beta > 65535
       OR EXISTS (SELECT 1 FROM unnest(p_obj || p_subj) v WHERE v IS NULL OR v < 0 OR v > 65535)
       OR (SELECT sum(v) FROM unnest(p_obj) v) <> 10000
       OR (SELECT sum(v) FROM unnest(p_subj) v) <> 10000
       OR p_alpha + p_beta <> 10000 THEN
        RAISE EXCEPTION 'bad weights';
    END IF;
    UPDATE weights SET
        w_crr = p_obj[1], w_time = p_obj[2], w_fulf = p_obj[3], w_comp = p_obj[4], w_tran = p_obj[5],
        w_innov = p_subj[1], w_align = p_subj[2], w_comm = p_subj[3], w_cons = p_subj[4], w_long = p_subj[5],
        alpha = p_alpha, beta = p_beta
    WHERE id = 1;
    PERFORM _audit(p_caller, 'set_weights', jsonb_build_object(
        'obj', to_jsonb(p_obj), 'subj', to_jsonb(p_subj), 'alpha', p_alpha, 'beta', p_beta, 'now', p_now));
END $$;

-- Admin: grant a role (snekmate access_control.grantRole) ------------------------

CREATE FUNCTION grant_role(p_caller text, p_who text, p_role text,
                           p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
    PERFORM _require_role(p_caller, 'ADMIN');
    INSERT INTO roles (principal, role) VALUES (p_who, p_role) ON CONFLICT DO NOTHING;
    PERFORM _audit(p_caller, 'grant_role', jsonb_build_object('who', p_who, 'role', p_role, 'now', p_now));
END $$;

-- 2. Registry.addCertifier --------------------------------------------------------

CREATE FUNCTION add_certifier(p_caller text, p_c text, p_now bigint DEFAULT _now_default())
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_pos integer;
BEGIN
    PERFORM _require_role(p_caller, 'MANAGER');
    IF NOT _has_role(p_c, 'CERTIFIER') THEN
        RAISE EXCEPTION 'not certifier';
    END IF;
    IF EXISTS (SELECT 1 FROM certifiers WHERE addr = p_c) THEN
        RAISE EXCEPTION 'already added';
    END IF;
    SELECT count(*) INTO v_pos FROM certifiers;
    IF v_pos >= 16 THEN
        RAISE EXCEPTION 'too many certifiers';
    END IF;
    INSERT INTO certifiers (pos, addr) VALUES (v_pos, p_c);
    PERFORM _audit(p_caller, 'add_certifier', jsonb_build_object('certifier', p_c, 'pos', v_pos, 'now', p_now));
    RETURN v_pos;
END $$;

-- 3. Registry.setAffiliation ------------------------------------------------------

CREATE FUNCTION set_affiliation(p_caller text, p_c text, p_e text, p_b boolean,
                                p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
    PERFORM _require_role(p_caller, 'MANAGER');
    IF NOT _has_role(p_c, 'CERTIFIER') THEN
        RAISE EXCEPTION 'not certifier';
    END IF;
    INSERT INTO affiliations (certifier, entity, affiliated) VALUES (p_c, p_e, p_b)
    ON CONFLICT (certifier, entity) DO UPDATE SET affiliated = EXCLUDED.affiliated;
    PERFORM _audit(p_caller, 'set_affiliation', jsonb_build_object(
        'certifier', p_c, 'entity', p_e, 'affiliated', p_b, 'now', p_now));
END $$;

-- 4. Registry.publishGoal ---------------------------------------------------------

CREATE FUNCTION publish_goal(p_caller text, p_year bigint, p_target uint256, p_doc_hash bytea,
                             p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
    PERFORM _require_role(p_caller, 'ENTITY', 'not entity');
    IF p_target = 0 THEN
        RAISE EXCEPTION 'zero target';
    END IF;
    IF p_doc_hash IS NULL OR p_doc_hash = decode(repeat('00', 32), 'hex') THEN
        RAISE EXCEPTION 'empty hash';
    END IF;
    IF NOT (p_year > 1970 + p_now / 31556952) THEN
        RAISE EXCEPTION 'past year';
    END IF;
    IF EXISTS (SELECT 1 FROM goals WHERE entity = p_caller AND year = p_year) THEN
        RAISE EXCEPTION 'goal exists';
    END IF;
    INSERT INTO goals (entity, year, target_t, doc_hash, published_at)
    VALUES (p_caller, p_year, p_target, p_doc_hash, p_now);
    PERFORM _audit(p_caller, 'publish_goal', jsonb_build_object(
        'entity', p_caller, 'year', p_year, 'target_t', p_target, 'doc_hash', _hex(p_doc_hash), 'now', p_now));
END $$;

-- 5. Registry.registerProject -----------------------------------------------------

CREATE FUNCTION register_project(p_caller text, p_year bigint, p_expected uint256, p_due bigint,
                                 p_pdd_hash bytea, p_now bigint DEFAULT _now_default())
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_id bigint;
BEGIN
    PERFORM _require_role(p_caller, 'ENTITY', 'not entity');
    IF NOT EXISTS (SELECT 1 FROM goals WHERE entity = p_caller AND year = p_year) THEN
        RAISE EXCEPTION 'no goal';
    END IF;
    IF p_expected = 0 THEN
        RAISE EXCEPTION 'zero amount';
    END IF;
    IF NOT (p_due > p_now) THEN
        RAISE EXCEPTION 'past due date';
    END IF;
    IF p_pdd_hash IS NULL OR p_pdd_hash = decode(repeat('00', 32), 'hex') THEN
        RAISE EXCEPTION 'empty hash';
    END IF;
    UPDATE counters SET value = value + 1 WHERE name = 'next_project_id' RETURNING value - 1 INTO v_id;
    INSERT INTO projects (id, entity, state, year, expected_t, due_date, pdd_hash)
    VALUES (v_id, p_caller, 1, p_year, p_expected, p_due, p_pdd_hash);
    PERFORM _audit(p_caller, 'register_project', jsonb_build_object(
        'id', v_id, 'entity', p_caller, 'year', p_year, 'expected_t', p_expected,
        'due_date', p_due, 'pdd_hash', _hex(p_pdd_hash), 'now', p_now));
    RETURN v_id;
END $$;

-- 6. Registry.assignCertifier (round-robin with conflict-of-interest skip) --------

CREATE FUNCTION assign_certifier(p_caller text, p_id bigint, p_now bigint DEFAULT _now_default())
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_entity text;
    v_state  smallint;
    v_n      integer;
    v_ptr    bigint;
    v_c      text;
    k        integer;
BEGIN
    PERFORM _require_role(p_caller, 'MANAGER');
    SELECT entity, state INTO v_entity, v_state FROM projects WHERE id = p_id FOR UPDATE;
    IF COALESCE(v_state, 0) <> 1 THEN
        RAISE EXCEPTION 'bad state';
    END IF;
    SELECT count(*) INTO v_n FROM certifiers;
    SELECT value INTO v_ptr FROM counters WHERE name = 'cert_ptr' FOR UPDATE;
    IF v_n > 0 THEN
        FOR k IN 0 .. v_n - 1 LOOP
            SELECT addr INTO v_c FROM certifiers WHERE pos = (v_ptr + k) % v_n;
            IF v_c <> v_entity AND NOT COALESCE(
                (SELECT affiliated FROM affiliations WHERE certifier = v_c AND entity = v_entity), false) THEN
                UPDATE projects SET certifier = v_c, state = 2 WHERE id = p_id;
                UPDATE counters SET value = (v_ptr + k + 1) % v_n WHERE name = 'cert_ptr';
                PERFORM _audit(p_caller, 'assign_certifier', jsonb_build_object(
                    'id', p_id, 'certifier', v_c, 'now', p_now));
                RETURN v_c;
            END IF;
        END LOOP;
    END IF;
    RAISE EXCEPTION 'no eligible certifier';
END $$;

-- 7. Registry.validate --------------------------------------------------------------

CREATE FUNCTION validate(p_caller text, p_id bigint, p_ok boolean, p_v_hash bytea,
                         p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    p projects%ROWTYPE;
BEGIN
    SELECT * INTO p FROM projects WHERE id = p_id FOR UPDATE;
    IF COALESCE(p.state, 0) <> 2 THEN
        RAISE EXCEPTION 'bad state';
    END IF;
    IF p.certifier IS DISTINCT FROM p_caller THEN
        RAISE EXCEPTION 'not certifier';
    END IF;
    UPDATE projects SET state = CASE WHEN p_ok THEN 3 ELSE 4 END, v_hash = p_v_hash WHERE id = p_id;
    PERFORM _audit(p_caller, 'validate', jsonb_build_object(
        'id', p_id, 'ok', p_ok, 'v_hash', _hex(p_v_hash), 'now', p_now));
END $$;

-- 8. Registry.submitMonitoringReport ----------------------------------------------

CREATE FUNCTION submit_monitoring_report(p_caller text, p_id bigint, p_r_hash bytea, p_mask integer,
                                         p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    p           projects%ROWTYPE;
    v_on_time   boolean;
    v_disclosed integer;
BEGIN
    SELECT * INTO p FROM projects WHERE id = p_id FOR UPDATE;
    IF COALESCE(p.state, 0) <> 3 THEN
        RAISE EXCEPTION 'bad state';
    END IF;
    IF p.entity IS DISTINCT FROM p_caller THEN
        RAISE EXCEPTION 'not entity';
    END IF;
    IF p_mask IS NULL OR p_mask < 0 OR p_mask >= 64 THEN
        RAISE EXCEPTION 'bad mask';
    END IF;
    v_on_time := p_now <= p.due_date;
    v_disclosed := bit_count(p_mask::bit(6));
    UPDATE projects SET state = 5, r_hash = p_r_hash, on_time = v_on_time, disclosed = v_disclosed
    WHERE id = p_id;
    INSERT INTO stats (entity, reports, on_time) VALUES (p.entity, 1, v_on_time::integer)
    ON CONFLICT (entity) DO UPDATE SET reports = stats.reports + 1,
                                       on_time = stats.on_time + EXCLUDED.on_time;
    PERFORM _audit(p_caller, 'submit_monitoring_report', jsonb_build_object(
        'id', p_id, 'on_time', v_on_time, 'disclosed', v_disclosed, 'r_hash', _hex(p_r_hash), 'now', p_now));
END $$;

-- 9. Registry.verifyProject -------------------------------------------------------

CREATE FUNCTION verify_project(p_caller text, p_id bigint, p_baseline uint256, p_verified uint256,
                               p_annual uint256, p_v_hash bytea, p_scores integer[],
                               p_now bigint DEFAULT _now_default())
RETURNS integer[] LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    p        projects%ROWTYPE;
    st       stats%ROWTYPE;
    v_target numeric;
    v_met    integer;
    c_crr    integer;
    c_time   integer;
    c_fulf   integer;
    c_comp   integer;
    c_tran   integer;
    v_crit   integer[];
BEGIN
    SELECT * INTO p FROM projects WHERE id = p_id FOR UPDATE;
    IF COALESCE(p.state, 0) <> 5 THEN
        RAISE EXCEPTION 'bad state';
    END IF;
    IF p.certifier IS DISTINCT FROM p_caller THEN
        RAISE EXCEPTION 'not certifier';
    END IF;
    IF NOT (p_verified > 0 AND p_verified <= p_baseline) THEN
        RAISE EXCEPTION 'bad amount';
    END IF;
    IF array_length(p_scores, 1) IS DISTINCT FROM 5
       OR EXISTS (SELECT 1 FROM unnest(p_scores) v WHERE v IS NULL OR v < 0) THEN
        RAISE EXCEPTION 'bad amount';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(p_scores) v WHERE v > 10000) THEN
        RAISE EXCEPTION 'score > 10000';
    END IF;

    SELECT * INTO st FROM stats WHERE entity = p.entity FOR UPDATE;
    SELECT target_t INTO v_target FROM goals WHERE entity = p.entity AND year = p.year;
    v_met := CASE WHEN p_verified >= p.expected_t THEN 1 ELSE 0 END;

    c_crr  := div(p_verified * 10000, p_baseline)::integer;
    c_time := div(st.on_time * 10000, st.reports)::integer;
    c_fulf := div((st.met + v_met) * 10000, st.verified + 1)::integer;
    c_comp := CASE WHEN p_annual <= v_target THEN 10000 ELSE 0 END;
    c_tran := div(p.disclosed * 10000, 6)::integer;
    v_crit := ARRAY[c_crr, c_time, c_fulf, c_comp, c_tran] || p_scores;

    UPDATE projects SET state = 6, baseline_t = p_baseline, verified_t = p_verified,
                        v_hash = p_v_hash, criteria = v_crit
    WHERE id = p_id;
    UPDATE stats SET verified = verified + 1, met = met + v_met WHERE entity = p.entity;
    INSERT INTO annual (entity, year, annual_t) VALUES (p.entity, p.year, p_annual)
    ON CONFLICT (entity, year) DO UPDATE SET annual_t = EXCLUDED.annual_t;
    PERFORM _audit(p_caller, 'verify_project', jsonb_build_object(
        'id', p_id, 'certifier', p_caller, 'baseline_t', p_baseline, 'verified_t', p_verified,
        'annual_t', p_annual, 'criteria', to_jsonb(v_crit), 'v_hash', _hex(p_v_hash), 'now', p_now));
    RETURN v_crit;
END $$;

-- 10. Registry.approveIssuance (+ CarbonCredit.mintIssuance) ----------------------

CREATE FUNCTION approve_issuance(p_caller text, p_id bigint, p_now bigint DEFAULT _now_default())
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    p        projects%ROWTYPE;
    v_ci     integer;
    v_reward numeric;
    v_buffer numeric;
    v_buf_acct text;
BEGIN
    PERFORM _require_role(p_caller, 'MANAGER');
    SELECT * INTO p FROM projects WHERE id = p_id FOR UPDATE;
    IF COALESCE(p.state, 0) <> 6 THEN
        RAISE EXCEPTION 'bad state';
    END IF;
    UPDATE weights SET locked = true WHERE id = 1;
    v_ci := compute_ci(p.criteria);
    v_reward := div(p.verified_t * v_ci, 10000);
    v_buffer := p.verified_t - v_reward;
    UPDATE projects SET state = 7, ci_bps = v_ci, reward = v_reward, buffer = v_buffer WHERE id = p_id;
    SELECT value INTO v_buf_acct FROM config WHERE key = 'buffer';
    PERFORM _credit(p.entity, p_id, v_reward);
    PERFORM _credit(v_buf_acct, p_id, v_buffer);
    PERFORM _audit(p_caller, 'approve_issuance', jsonb_build_object(
        'id', p_id, 'entity', p.entity, 'ci_bps', v_ci, 'reward', v_reward, 'buffer', v_buffer, 'now', p_now));
    RETURN v_ci;
END $$;

-- 11. CarbonCredit.safeTransferFrom -----------------------------------------------
-- Operator approvals (setApprovalForAll) are not modelled: the caller must be the holder.

CREATE FUNCTION transfer(p_caller text, p_from text, p_to text, p_token bigint, p_amt uint256,
                         p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
    IF p_from = (SELECT value FROM config WHERE key = 'buffer') THEN
        RAISE EXCEPTION 'buffer locked';
    END IF;
    IF p_caller IS DISTINCT FROM p_from THEN
        RAISE EXCEPTION 'erc1155: caller is not token owner or approved';
    END IF;
    PERFORM _debit(p_from, p_token, p_amt);
    PERFORM _credit(p_to, p_token, p_amt);
    PERFORM _audit(p_caller, 'transfer', jsonb_build_object(
        'from', p_from, 'to', p_to, 'token_id', p_token, 'amount', p_amt, 'now', p_now));
END $$;

-- 12. CarbonCredit.retire ----------------------------------------------------------

CREATE FUNCTION retire(p_caller text, p_token bigint, p_amt uint256, p_year bigint, p_claim_hash bytea,
                       p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
BEGIN
    IF p_caller = (SELECT value FROM config WHERE key = 'buffer') THEN
        RAISE EXCEPTION 'buffer locked';
    END IF;
    IF p_amt = 0 THEN
        RAISE EXCEPTION 'zero amount';
    END IF;
    PERFORM _debit(p_caller, p_token, p_amt);
    INSERT INTO retirements (account, token_id, amount, year, claim_hash)
    VALUES (p_caller, p_token, p_amt, p_year, p_claim_hash);
    PERFORM _audit(p_caller, 'retire', jsonb_build_object(
        'account', p_caller, 'token_id', p_token, 'amount', p_amt, 'year', p_year,
        'claim_hash', _hex(p_claim_hash), 'now', p_now));
END $$;

-- 13. Registry.certify -------------------------------------------------------------

CREATE FUNCTION certify(p_caller text, p_year bigint, p_now bigint DEFAULT _now_default())
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_target  numeric;
    v_annual  numeric;
    v_gap     numeric;
    v_retired numeric;
BEGIN
    PERFORM _require_role(p_caller, 'ENTITY', 'not entity');
    IF EXISTS (SELECT 1 FROM certifications WHERE entity = p_caller AND year = p_year) THEN
        RAISE EXCEPTION 'already certified';
    END IF;
    SELECT target_t INTO v_target FROM goals WHERE entity = p_caller AND year = p_year;
    SELECT annual_t INTO v_annual FROM annual WHERE entity = p_caller AND year = p_year;
    IF v_target IS NULL OR COALESCE(v_annual, 0) = 0 THEN
        RAISE EXCEPTION 'no goal';
    END IF;
    v_gap := GREATEST(0, v_annual - v_target);
    SELECT COALESCE(sum(amount), 0) INTO v_retired FROM retirements
    WHERE account = p_caller AND year = p_year;
    IF v_retired < v_gap THEN
        RAISE EXCEPTION 'gap not covered';
    END IF;
    INSERT INTO certifications (entity, year, gap, retired) VALUES (p_caller, p_year, v_gap, v_retired);
    PERFORM _audit(p_caller, 'certify', jsonb_build_object(
        'entity', p_caller, 'year', p_year, 'gap', v_gap, 'retired', v_retired, 'now', p_now));
    RETURN v_gap;
END $$;

-- 14. Registry.revoke (+ CarbonCredit.burnForRevoke) -------------------------------

CREATE FUNCTION revoke(p_caller text, p_id bigint, p_reason text, p_now bigint DEFAULT _now_default())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    p          projects%ROWTYPE;
    v_buf_acct text;
    v_burned   numeric := 0;
    v_from_buf numeric := 0;
BEGIN
    PERFORM _require_role(p_caller, 'MANAGER');
    SELECT * INTO p FROM projects WHERE id = p_id FOR UPDATE;
    IF COALESCE(p.state, 0) NOT IN (6, 7) THEN
        RAISE EXCEPTION 'bad state';
    END IF;
    IF p.state = 7 THEN
        SELECT value INTO v_buf_acct FROM config WHERE key = 'buffer';
        v_burned := LEAST(_balance(p.entity, p_id), p.reward);
        v_from_buf := LEAST(p.reward - v_burned, _balance(v_buf_acct, p_id));
        PERFORM _debit(p.entity, p_id, v_burned);
        PERFORM _debit(v_buf_acct, p_id, v_from_buf);
    END IF;
    UPDATE projects SET state = 8 WHERE id = p_id;
    INSERT INTO revocations (project_id, burned, from_buffer, reason)
    VALUES (p_id, v_burned, v_from_buf, COALESCE(p_reason, ''));
    PERFORM _audit(p_caller, 'revoke', jsonb_build_object(
        'id', p_id, 'burned', v_burned, 'from_buffer', v_from_buf, 'reason', p_reason, 'now', p_now));
END $$;
