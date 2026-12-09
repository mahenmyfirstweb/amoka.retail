-- 55: Forgot password for a user without an email on file: they enter their email,
-- the admin approves it in User Master (email saved to the login, reset link sent).
alter table password_reset_requests add column if not exists new_email text;
