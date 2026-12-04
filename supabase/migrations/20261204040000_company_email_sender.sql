-- How emails the app sends for a company look (Michael, 2026-12-04): the name they come
-- from and where replies go. The sending address stays the app's own mail account.
--
-- * email_from_name: e.g. "Acme Films". Emails people send from the app then come from
--   "<sender> via Acme Films" instead of "<sender> via Movie Production".
-- * email_reply_to: e.g. office@acmefilms.com. Replies go there instead of to whoever
--   pressed Send.
-- Company admins set them (the company's existing update rule); everyone in the company
-- can see them.

alter table public.companies add column if not exists email_from_name text
  check (email_from_name is null or (length(email_from_name) between 1 and 80 and email_from_name !~ '[<>"\r\n]'));
alter table public.companies add column if not exists email_reply_to text;

create or replace function public.tidy_company_email()
returns trigger language plpgsql set search_path = public as $$
begin
  new.email_from_name := nullif(trim(new.email_from_name), '');
  new.email_reply_to := public.check_email(new.email_reply_to);
  return new;
end;
$$;
drop trigger if exists companies_tidy_email on public.companies;
create trigger companies_tidy_email before insert or update of email_from_name, email_reply_to on public.companies
  for each row execute function public.tidy_company_email();
