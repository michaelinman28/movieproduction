-- A project can show phone numbers on all its call sheets: the project's own page, every
-- personal link (My call included: it gains a Key contacts box), the shared link, and both
-- printed layouts. Off (the default) keeps things as they were: phones on the full sheet,
-- none on My call, and the shared link shows them only when its sharer ticks "Show phone numbers".
alter table public.projects
  add column call_sheet_phones boolean not null default false;

comment on column public.projects.call_sheet_phones is
  'Show phone numbers on all call sheets (personal and shared links, My call, print).';

-- The personal and shared links tell the page about the setting, and the shared link shows
-- phones whenever the project says so.
do $$
declare src text; f text;
  old_project constant text := $r$'call_sheet_layout', p.call_sheet_layout)$r$;
  new_project constant text := $r$'call_sheet_layout', p.call_sheet_layout, 'call_sheet_phones', p.call_sheet_phones)$r$;
  old_ph constant text := $r$ph := d.share_phones;$r$;
  new_ph constant text := $r$ph := d.share_phones or exists (select 1 from projects pp where pp.id = d.project_id and pp.call_sheet_phones);$r$;
begin
  foreach f in array array['call_sheet_for_link(uuid)', 'call_sheet_for_share(uuid)'] loop
    src := pg_get_functiondef(('public.' || f)::regprocedure);
    if (length(src) - length(replace(src, old_project, ''))) / length(old_project) <> 1 then
      raise exception '% changed; update the call sheet phones migration', f;
    end if;
    src := replace(src, old_project, new_project);
    if f = 'call_sheet_for_share(uuid)' then
      if (length(src) - length(replace(src, old_ph, ''))) / length(old_ph) <> 1 then
        raise exception '% phones changed; update the call sheet phones migration', f;
      end if;
      src := replace(src, old_ph, new_ph);
    end if;
    execute src;
  end loop;
end;
$$;
