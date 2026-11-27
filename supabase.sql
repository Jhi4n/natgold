create extension if not exists btree_gist;
create table public.barbers(id uuid primary key default gen_random_uuid(), name text not null, active boolean not null default true);
create table public.services(id uuid primary key default gen_random_uuid(), name text not null, duration_minutes integer not null check(duration_minutes>0), price numeric(10,2) check(price>=0));
create table public.appointments(id uuid primary key default gen_random_uuid(), barber_id uuid not null references public.barbers, service_id uuid not null references public.services, starts_at timestamptz not null, ends_at timestamptz not null, customer_name text not null, phone text not null, status text not null default 'pending' check(status in ('pending','confirmed','cancelled')), check(ends_at>starts_at), exclude using gist(barber_id with =, tstzrange(starts_at,ends_at,'[)') with &&) where(status in ('pending','confirmed')));
alter table public.barbers enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
-- No anonymous writes or reads of personal data. Add authorized server/RPC after schedule validation.
