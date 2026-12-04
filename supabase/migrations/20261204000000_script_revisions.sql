-- Script import, revisions: omitted scenes, revision colors and revised lines.

-- A scene a new draft drops is marked Omitted and keeps its number (scene numbers are
-- locked once a script is in production), instead of disappearing.
alter type public.scene_status add value if not exists 'omitted';

-- Each draft's revision color, in the industry order: White, Blue, Pink, Yellow, Green,
-- Goldenrod, Buff, Salmon, Cherry (then round again as Double White…, in the label).
alter table public.script_versions add column if not exists color text
  check (color is null or color in ('white', 'blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon', 'cherry'));

-- Lines that are new or changed since the draft before, marked with an asterisk in the
-- margin like a printed revision. Worked out in the browser when the draft is imported.
alter table public.script_lines add column if not exists revised boolean not null default false;
