-- SportTurnir: murabbiy roli va sardor saylovi (Supabase → SQL Editor'da BIR MARTA ishga tushiring)
alter table team_members drop constraint if exists team_members_role_check;
alter table team_members add constraint team_members_role_check check (role in ('captain','member','reserve','coach'));
alter table team_members add column if not exists vote_for uuid references users(id) on delete set null;
