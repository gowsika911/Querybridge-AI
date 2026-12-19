-- QueryBridge AI: Read-only PostgreSQL role setup
-- Replace placeholders before running this script.

-- 1. Create a restricted login role
CREATE ROLE qb_readonly
WITH
    LOGIN
    PASSWORD 'CHANGE_THIS_TO_A_STRONG_PASSWORD'
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT;

-- 2. Allow connection to the target database
REVOKE ALL ON DATABASE your_database_name FROM qb_readonly;
GRANT CONNECT ON DATABASE your_database_name TO qb_readonly;

-- 3. Allow access to public schema without creating objects
REVOKE CREATE ON SCHEMA public FROM qb_readonly;
GRANT USAGE ON SCHEMA public TO qb_readonly;

-- 4. Give SELECT permission on existing tables
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM qb_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO qb_readonly;

-- 5. Set default query timeout
ALTER ROLE qb_readonly SET statement_timeout = '10s';

-- 6. Make new sessions read-only by default
ALTER ROLE qb_readonly SET default_transaction_read_only = on;

-- 7. Configure permissions for future tables
-- Replace actual_table_owner with the PostgreSQL role
-- that creates the tables.
-- Run this command for each table owner.

-- ALTER DEFAULT PRIVILEGES FOR ROLE actual_table_owner
-- IN SCHEMA public
-- GRANT SELECT ON TABLES TO qb_readonly;

-- 8. Security audit checklist (database administrator)
-- Check existing role memberships.
-- Check privileges granted to PUBLIC.
-- Check permissions on schemas other than public.
-- Check table ownership and row-level security policies.