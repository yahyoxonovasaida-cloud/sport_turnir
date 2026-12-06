-- SPORTTURNIR — Supabase (PostgreSQL) sxemasi
-- Supabase Dashboard → SQL Editor → New query → shu faylni to'liq joylab, Run bosing.
-- Qayta ishga tushirish xavfsiz (IF NOT EXISTS / ON CONFLICT).

create extension if not exists "pgcrypto";

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text,
  first_name text not null default '',
  last_name text not null default '',
  phone text,
  role text not null default 'participant' check (role in ('participant','organizer','referee','chief_referee','moderator','superadmin')),
  status text not null default 'pending' check (status in ('pending','active','restricted','blocked')),
  email_verified boolean not null default false,
  lang text not null default 'uz' check (lang in ('uz','ru','en')),
  region text,
  timezone text default 'Asia/Tashkent',
  avatar_url text,
  google_sub text unique,
  birth_date date,
  gender text,
  bio text,
  referee_profile jsonb not null default '{}'::jsonb,  -- {license, category, sports:[], experience_years}
  settings jsonb not null default '{}'::jsonb,
  failed_logins int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists email_otps (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  purpose text not null check (purpose in ('register','reset')),
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists email_otps_email_idx on email_otps (email, purpose, created_at desc);

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  user_agent text,
  ip text,
  revoked boolean not null default false,
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists sports (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name jsonb not null,
  kind text not null default 'team' check (kind in ('team','individual')),
  icon text,
  active boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists venues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  region text,
  kind text default 'stadium',
  lat double precision,
  lng double precision,
  working_hours text,
  phone text,
  fields int not null default 1,
  active boolean not null default true,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists competitions (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references users(id) on delete restrict,
  title text not null,
  description text,
  sport_id uuid references sports(id),
  format text not null default 'league' check (format in ('league','knockout','group_playoff','double_elimination','swiss','heats','judged')),
  banner_url text,
  contact text,
  category jsonb not null default '{}'::jsonb,   -- {entry:'team'|'individual', age_min, age_max, gender, level, weight}
  min_entrants int not null default 2,
  max_entrants int not null default 16,
  team_size_min int not null default 1,
  team_size_max int not null default 1,
  reg_deadline timestamptz,
  start_date date,
  end_date date,
  venue_id uuid references venues(id) on delete set null,
  venue_text text,
  region text,
  chief_referee_id uuid references users(id) on delete set null,
  schedule_status text not null default 'none' check (schedule_status in ('none','draft','approved')),
  schedule_note text,
  rules jsonb not null default '{}'::jsonb,       -- {points:{win,draw,loss}, tiebreak:[...], match_minutes, groups}
  schedule_cfg jsonb not null default '{}'::jsonb,-- {days:[0-6], times:['10:00',..], fields:n, rest_minutes}
  fee numeric(12,2) not null default 0,
  currency text not null default 'UZS',
  visibility text not null default 'public' check (visibility in ('public','private','invite')),
  invite_code text,
  status text not null default 'draft' check (status in ('draft','review','published','registration_open','registration_closed','scheduled','in_progress','completed','archived','cancelled','suspended','postponed')),
  moderation text not null default 'ok' check (moderation in ('ok','hidden')),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists competitions_org_idx on competitions (organizer_id);
create index if not exists competitions_status_idx on competitions (status, start_date);

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references users(id) on delete cascade,
  sport_id uuid references sports(id),
  region text,
  logo_url text,
  invite_code text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('captain','member','reserve','coach')),
  vote_for uuid references users(id) on delete set null,
  status text not null default 'active' check (status in ('active','pending')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, user_id)
);

create table if not exists applications (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  applicant_id uuid not null references users(id) on delete cascade,
  team_id uuid references teams(id) on delete set null,
  entrant_name text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','waitlist','withdrawn','disqualified')),
  reject_reason text,
  note text,
  payment_status text not null default 'NONE' check (payment_status in ('NONE','PENDING','PROCESSING','PAID','FAILED','REFUNDED','CANCELLED')),
  group_name text,
  seed int,
  seed_value numeric,                -- reyting (shaxmat) yoki start vaqti, millisekund (yugurish/suzish)
  weight_class text,
  weight_kg numeric,
  weight_verified boolean not null default false,
  roster jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists applications_unique_active on applications (competition_id, applicant_id) where status not in ('cancelled','rejected');
create index if not exists applications_comp_idx on applications (competition_id, status);

create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id) on delete cascade,
  stage text not null default 'league' check (stage in ('league','group','knockout','double','swiss','heat','event')),
  round int not null default 1,
  number int not null default 1,
  group_name text,
  a_id uuid references applications(id) on delete set null,
  b_id uuid references applications(id) on delete set null,
  start_at timestamptz,
  field text,
  venue_id uuid references venues(id) on delete set null,
  referee_id uuid references users(id) on delete set null,
  referee_status text not null default 'none' check (referee_status in ('none','pending','accepted','declined')),
  status text not null default 'scheduled' check (status in ('scheduled','live','submitted','completed','cancelled')),
  score_a numeric,
  score_b numeric,
  details jsonb not null default '{}'::jsonb,
  winner_id uuid references applications(id) on delete set null,
  next_match_id uuid references matches(id) on delete set null,
  next_slot text check (next_slot in ('a','b')),
  loser_next_match_id uuid references matches(id) on delete set null,
  loser_next_slot text check (loser_next_slot in ('a','b')),
  bracket text,                      -- winners | losers | final | third
  label text,                        -- W1, L3, GF ...
  conditional boolean not null default false,
  published boolean not null default true,   -- false: jadval Bosh hakam tasdig'ini kutmoqda
  pairing jsonb,                     -- juftlash sababi
  note text,
  submitted_by uuid references users(id) on delete set null,
  confirmed_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists matches_comp_idx on matches (competition_id, round, number);
create index if not exists matches_ref_idx on matches (referee_id, start_at);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  type text not null,
  data jsonb not null default '{}'::jsonb,
  read boolean not null default false,
  archived boolean not null default false,
  important boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications (user_id, created_at desc);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references users(id) on delete cascade,
  to_id uuid not null references users(id) on delete cascade,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists messages_pair_idx on messages (from_id, to_id, created_at);

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references users(id) on delete cascade,
  kind text not null default 'complaint' check (kind in ('complaint','appeal')),
  target_type text not null check (target_type in ('competition','user','team','match','other')),
  target_id uuid,
  competition_id uuid references competitions(id) on delete set null,
  reason text not null,
  status text not null default 'open' check (status in ('open','resolved','dismissed','escalated')),
  resolution text,
  handled_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid references applications(id) on delete set null,
  competition_id uuid references competitions(id) on delete set null,
  user_id uuid references users(id) on delete set null,
  amount numeric(12,2) not null default 0,
  currency text not null default 'UZS',
  status text not null default 'PENDING' check (status in ('PENDING','PROCESSING','PAID','FAILED','REFUNDED','CANCELLED')),
  provider text not null default 'manual',
  provider_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists contact_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  message text not null,
  lang text default 'uz',
  status text not null default 'new' check (status in ('new','done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  actor_role text,
  action text not null,
  entity text,
  entity_id text,
  ip text,
  before jsonb,
  after jsonb,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists audit_created_idx on audit_logs (created_at desc);

-- XAVFSIZLIK: barcha jadvallarda RLS yoqiladi, policy yo'q => anon/public kalit bilan HECH NARSA o'qilmaydi.
-- Ma'lumotlarga faqat backend (service_role kaliti) kiradi.
do $$ declare t text; begin
  foreach t in array array['users','email_otps','sessions','sports','venues','competitions','teams','team_members','applications','matches','notifications','messages','reports','payments','audit_logs','contact_requests']
  loop execute format('alter table %I enable row level security', t); end loop;
end $$;

-- Sport turlari (seed)
insert into sports (code, kind, icon, name, config) values
 ('football','team','⚽','{"uz":"Futbol","ru":"Футбол","en":"Football"}','{"points":{"win":3,"draw":1,"loss":0},"draws":true}'),
 ('volleyball','team','🏐','{"uz":"Voleybol","ru":"Волейбол","en":"Volleyball"}','{"points":{"win":3,"draw":0,"loss":0},"draws":false}'),
 ('basketball','team','🏀','{"uz":"Basketbol","ru":"Баскетбол","en":"Basketball"}','{"points":{"win":2,"draw":0,"loss":1},"draws":false}'),
 ('chess','individual','♟️','{"uz":"Shaxmat","ru":"Шахматы","en":"Chess"}','{"points":{"win":1,"draw":0.5,"loss":0},"draws":true}'),
 ('tennis','individual','🎾','{"uz":"Tennis","ru":"Теннис","en":"Tennis"}','{"points":{"win":2,"draw":0,"loss":1},"draws":false}'),
 ('wrestling','individual','🤼','{"uz":"Kurash","ru":"Борьба","en":"Wrestling"}','{"points":{"win":3,"draw":1,"loss":0},"draws":false}'),
 ('athletics','individual','🏃','{"uz":"Yengil atletika","ru":"Лёгкая атлетика","en":"Athletics"}','{"points":{"win":3,"draw":1,"loss":0},"draws":false}'),
 ('other','team','🏅','{"uz":"Boshqa","ru":"Другое","en":"Other"}','{"points":{"win":3,"draw":1,"loss":0},"draws":true}')
on conflict (code) do nothing;

insert into sports (code, kind, icon, name, config) values
 ('minifootball','team','⚽','{"uz":"Mini-futbol","ru":"Мини-футбол","en":"Mini-football"}','{}'),
 ('handball','team','🤾','{"uz":"Gandbol","ru":"Гандбол","en":"Handball"}','{}'),
 ('checkers','individual','⛀','{"uz":"Shashka","ru":"Шашки","en":"Checkers"}','{}'),
 ('tabletennis','individual','🏓','{"uz":"Stol tennisi","ru":"Настольный теннис","en":"Table tennis"}','{}'),
 ('badminton','individual','🏸','{"uz":"Badminton","ru":"Бадминтон","en":"Badminton"}','{}'),
 ('judo','individual','🥋','{"uz":"Dzyudo","ru":"Дзюдо","en":"Judo"}','{}'),
 ('boxing','individual','🥊','{"uz":"Boks","ru":"Бокс","en":"Boxing"}','{}'),
 ('taekwondo','individual','🥋','{"uz":"Taekvondo","ru":"Тхэквондо","en":"Taekwondo"}','{}'),
 ('karate','individual','🥋','{"uz":"Karate","ru":"Каратэ","en":"Karate"}','{}'),
 ('swimming','individual','🏊','{"uz":"Suzish","ru":"Плавание","en":"Swimming"}','{}'),
 ('cycling','individual','🚴','{"uz":"Velosport","ru":"Велоспорт","en":"Cycling"}','{}'),
 ('gymnastics','individual','🤸','{"uz":"Gimnastika","ru":"Гимнастика","en":"Gymnastics"}','{}')
on conflict (code) do nothing;

-- ===== MIGRATSIYA (mavjud bazani yangilash; yangi bazada ham xavfsiz) =====
alter table users add column if not exists referee_profile jsonb not null default '{}'::jsonb;
alter table competitions add column if not exists chief_referee_id uuid references users(id) on delete set null;
alter table competitions add column if not exists schedule_status text not null default 'none';
alter table competitions add column if not exists schedule_note text;
alter table applications add column if not exists seed_value numeric;
alter table applications add column if not exists weight_class text;
alter table applications add column if not exists weight_kg numeric;
alter table applications add column if not exists weight_verified boolean not null default false;
alter table matches add column if not exists loser_next_match_id uuid references matches(id) on delete set null;
alter table matches add column if not exists loser_next_slot text;
alter table matches add column if not exists bracket text;
alter table matches add column if not exists label text;
alter table matches add column if not exists conditional boolean not null default false;
alter table matches add column if not exists published boolean not null default true;
alter table matches add column if not exists pairing jsonb;
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check check (role in ('participant','organizer','referee','chief_referee','moderator','superadmin'));
alter table competitions drop constraint if exists competitions_format_check;
alter table competitions add constraint competitions_format_check check (format in ('league','knockout','group_playoff','double_elimination','swiss','heats','judged'));
alter table applications drop constraint if exists applications_status_check;
alter table applications add constraint applications_status_check check (status in ('pending','approved','rejected','cancelled','waitlist','withdrawn','disqualified'));
alter table matches drop constraint if exists matches_stage_check;
alter table matches add constraint matches_stage_check check (stage in ('league','group','knockout','double','swiss','heat','event'));

-- Supabase yangi loyihalarida jadvallarga service_role huquqi avtomatik berilmaydi: backend (service_role) ishlashi uchun kerak.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
notify pgrst, 'reload schema';
