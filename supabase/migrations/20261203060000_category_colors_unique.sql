-- Each element category in a company has its own highlight color. Gray (#64748b) means
-- no color of its own and can be shared, so a company with more categories than colors
-- can still add one. Existing duplicates get the next free color.

-- The colors to pick from, in order (keep in step with HIGHLIGHT_COLORS in src/lib/script/colors.ts).
create or replace function public.highlight_palette()
returns text[] language sql immutable as $$
  select array['#ea580c','#fdba74','#d97706','#ca8a04','#a16207','#92400e','#65a30d','#4d7c0f',
               '#16a34a','#0891b2','#0ea5e9','#2563eb','#1e3a8a','#4f46e5','#8b5cf6','#9333ea',
               '#c026d3','#f472b6','#fb7185','#db2777','#9f1239','#78716c','#475569'];
$$;

-- A free color for a category: its standard one if no other category has it, else the
-- first free one in the palette, else gray.
create or replace function public.free_category_color(cid uuid, self uuid, n text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c from (select standard_element_color(n) as c) s
      where c <> '#64748b' and not exists (select 1 from element_categories where company_id = cid and color = s.c and id is distinct from self)),
    (select c from unnest(highlight_palette()) with ordinality as p(c, i)
      where not exists (select 1 from element_categories where company_id = cid and color = p.c and id is distinct from self)
      order by i limit 1),
    '#64748b');
$$;

-- Untangle existing duplicates (and give gray custom categories a color), category by category.
do $$
declare r record;
begin
  for r in
    select id, company_id, name, color,
           row_number() over (partition by company_id, color order by sort_order, name) as dup
      from element_categories order by company_id, sort_order, name
  loop
    if r.color = '#64748b' or r.dup > 1 then
      update element_categories set color = free_category_color(r.company_id, r.id, r.name) where id = r.id;
    end if;
  end loop;
end;
$$;

create unique index if not exists element_categories_color_idx
  on public.element_categories (company_id, color) where color <> '#64748b';

-- A new category gets a free color; changing to a color another category uses is refused.
create or replace function public.color_new_element_category()
returns trigger language plpgsql security definer set search_path = public as $$
declare other text;
begin
  new.color := lower(coalesce(new.color, '#64748b'));
  if tg_op = 'INSERT' then
    if new.color = '#64748b' or exists (select 1 from element_categories where company_id = new.company_id and color = new.color) then
      new.color := free_category_color(new.company_id, null, new.name);
    end if;
  elsif new.color is distinct from old.color and new.color <> '#64748b' then
    other := (select name from element_categories where company_id = new.company_id and color = new.color and id <> new.id limit 1);
    if other is not null then
      raise exception '% already uses that color. Pick another, or change %''s color first.', other, other;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists element_categories_color on public.element_categories;
create trigger element_categories_color before insert or update of color on public.element_categories
  for each row execute function public.color_new_element_category();
