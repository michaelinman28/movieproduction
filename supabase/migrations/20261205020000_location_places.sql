-- Where each location is on a map (Material redesign: the Locations page's map).
-- A cache worked out from the location's address by the API (geocoding), kept apart from
-- project_locations so it isn't in the activity log: it's derived, never typed by a person,
-- and is worked out again whenever the address changes (`address` is the one it was found for).
create table if not exists public.location_places (
  location_id uuid primary key references public.project_locations (id) on delete cascade on update cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  address text not null,
  latitude double precision,
  longitude double precision,
  found_at timestamptz not null default now(),
  constraint location_places_lat check (latitude is null or latitude between -90 and 90),
  constraint location_places_lng check (longitude is null or longitude between -180 and 180)
);
create index if not exists location_places_project_idx on public.location_places (project_id);

-- The row takes its location's project, so a place can't be filed under another project.
create or replace function public.location_place_project()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select project_id into new.project_id from public.project_locations where id = new.location_id;
  if new.project_id is null then raise exception 'No such location'; end if;
  return new;
end $$;
drop trigger if exists location_places_project on public.location_places;
create trigger location_places_project before insert or update on public.location_places
  for each row execute function public.location_place_project();

alter table public.location_places enable row level security;
drop policy if exists location_places_select on public.location_places;
create policy location_places_select on public.location_places for select to authenticated
  using (public.can_access_project(project_id));
-- Anyone who may edit the project's locations may store where one is.
drop policy if exists location_places_insert on public.location_places;
create policy location_places_insert on public.location_places for insert to authenticated
  with check (public.can_access_project(project_id));
drop policy if exists location_places_update on public.location_places;
create policy location_places_update on public.location_places for update to authenticated
  using (public.can_access_project(project_id)) with check (public.can_access_project(project_id));
grant select, insert, update on public.location_places to authenticated;
