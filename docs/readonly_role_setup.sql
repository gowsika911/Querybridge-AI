-- Create a read-only role for QueryBridge AI
CREATE ROLE qb_readonly
WITH LOGIN
PASSWORD 'CHANGE_THIS_TO_A_STRONG_PASSWORD';

-- Remove unnecessary permissions
REVOKE ALL ON DATABASE your_database_name FROM qb_readonly;

-- Allow connection to the database
GRANT CONNECT ON DATABASE your_database_name TO qb_readonly;

-- Allow access to public schema
GRANT USAGE ON SCHEMA public TO qb_readonly;

-- Allow SELECT operations on existing tables
GRANT SELECT ON ALL TABLES IN SCHEMA public TO qb_readonly;

-- Allow SELECT on future tables
ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT SELECT ON TABLES TO qb_readonly;

-- Set query execution timeout
ALTER ROLE qb_readonly SET statement_timeout = '10s';