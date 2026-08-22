-- Caps a restaurant at one account per role: one Owner, one Manager and
-- one Kitchen Staff login, each shared by whoever is on shift.
--
-- SYSTEM_ADMIN rows keep a NULL "restaurantId", and Postgres treats NULLs
-- as distinct in a unique index, so this does not limit admin accounts.
--
-- Fails loudly if a restaurant already holds two accounts of one role;
-- such rows have to be merged or removed before this migration applies.
CREATE UNIQUE INDEX "users_restaurantId_role_key" ON "users"("restaurantId", "role");
