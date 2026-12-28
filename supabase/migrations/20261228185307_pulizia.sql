-- Ogni ora: via IP e browser salvati da Supabase Auth, via ciò che non serve più.

create extension if not exists pg_cron with schema pg_catalog;

create function private.cleanup() returns void
language sql volatile security definer set search_path = '' as $$
  update auth.sessions set ip = null, user_agent = null where ip is not null or user_agent is not null;
  update auth.audit_log_entries set ip_address = '' where ip_address <> '';
  delete from private.submissions where created_at < now() - interval '2 days';
  delete from auth.users u where u.is_anonymous and u.created_at < now() - interval '30 days'
    and not exists (select 1 from private.reports r where r.user_id = u.id);
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$$;
revoke execute on function private.cleanup() from public, anon, authenticated;

select cron.schedule('pulizia', '7 * * * *', 'select private.cleanup()');
