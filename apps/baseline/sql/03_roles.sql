-- CATchain-Lite centralised baseline (I4): principals and grants.
-- app_user: LOGIN, EXECUTE on the public registry functions, SELECT on views only.
-- The schema owner (the `catchain` docker superuser) plays the compromised DBA.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
        CREATE ROLE app_user LOGIN PASSWORD 'app_user';
    END IF;
END $$;

DO $$
DECLARE
    s text := current_schema();
    f text;
    v text;
BEGIN
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', s);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM PUBLIC, app_user', s);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM PUBLIC, app_user', s);
    EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM PUBLIC, app_user', s);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO app_user', s);

    FOR f IN
        SELECT p.oid::regprocedure::text
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = s AND p.proname IN (
            'set_weights', 'grant_role', 'add_certifier', 'set_affiliation', 'publish_goal',
            'register_project', 'assign_certifier', 'validate', 'submit_monitoring_report',
            'verify_project', 'approve_issuance', 'transfer', 'retire', 'certify', 'revoke',
            'compute_ci', '_now_default')
    LOOP
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO app_user', f);
    END LOOP;

    FOR v IN
        SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = s AND c.relkind = 'v'
    LOOP
        EXECUTE format('GRANT SELECT ON %I.%I TO app_user', s, v);
    END LOOP;
END $$;
