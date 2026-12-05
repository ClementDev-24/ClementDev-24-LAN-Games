-- Remove the password_resets table.
--
-- It was created for a link-based reset flow that was never built. The live
-- reset flow uses six-digit codes in email_otps with purpose = 'reset', so this
-- table has never been written to. Its two helpers in db.js (createReset at
-- line 463, consumeReset at line 468) are exported but have no caller anywhere
-- in the codebase, and the table held 0 rows when this migration was written.
--
-- Dropping it rather than carrying it forward keeps the schema honest about
-- what the application actually does.

DROP INDEX IF EXISTS idx_resets_user;
DROP TABLE IF EXISTS password_resets;
