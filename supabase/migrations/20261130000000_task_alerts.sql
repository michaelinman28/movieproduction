-- Alerts for task assignments: when a task is given to someone (with an account), they
-- get an alert that opens the task. Assigning yourself doesn't alert you.
--
-- * Assigning, or reassigning, alerts the new person (a reassigned task's alert is new
--   and unread again).
-- * The alert goes when it no longer applies: the task is given to someone else or
--   nobody, or deleted.

alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check check (kind in ('journal_shared', 'task_assigned'));

create or replace function public.alert_task_assigned()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.assignee_id is not distinct from old.assignee_id then return null; end if;
  -- The person it was given to before no longer has it.
  if tg_op = 'UPDATE' and old.assignee_id is not null then
    delete from alerts where kind = 'task_assigned' and item_id = new.id and user_id = old.assignee_id;
  end if;
  if new.assignee_id is null or new.assignee_id = auth.uid() then return null; end if;
  if not coalesce((select has_account from profiles where id = new.assignee_id), false) then return null; end if;
  insert into alerts (user_id, kind, project_id, item_id, actor_id)
  values (new.assignee_id, 'task_assigned', new.project_id, new.id, coalesce(auth.uid(), new.created_by))
  on conflict (user_id, kind, item_id) do update set created_at = now(), read_at = null, actor_id = excluded.actor_id;
  return null;
end;
$$;
drop trigger if exists tasks_assigned_alert on public.tasks;
create trigger tasks_assigned_alert after insert or update of assignee_id on public.tasks
  for each row execute function public.alert_task_assigned();

-- Deleting a task takes its alert away.
create or replace function public.unalert_task_deleted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from alerts where kind = 'task_assigned' and item_id = old.id;
  return null;
end;
$$;
drop trigger if exists tasks_deleted_unalert on public.tasks;
create trigger tasks_deleted_unalert after delete on public.tasks
  for each row execute function public.unalert_task_deleted();
