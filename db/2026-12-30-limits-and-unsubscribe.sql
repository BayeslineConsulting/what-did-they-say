-- Limits on sign-ups and online plans, so nobody can flood the list or the database.
-- Per visitor per hour is generous on purpose: a whole ward can share one building's wifi.
create table if not exists public.use_counts (
  who text not null, what text not null, hour timestamptz not null, n int not null default 1,
  primary key (who, what, hour)
);
alter table public.use_counts enable row level security;
revoke all on public.use_counts from anon, authenticated;

-- Counts one use for this visitor and refuses past the limit. The address is stored scrambled
-- and rows are cleared after a day.
create or replace function public.count_use(p_what text, p_each int, p_all int) returns void
language plpgsql security definer set search_path = '' as $$
declare h json; v_who text; v_hour timestamptz := date_trunc('hour', now()); v_n int;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  v_who := md5('use_counts:' || coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), 'unknown'));
  delete from public.use_counts where hour < now() - interval '1 day';
  insert into public.use_counts as t (who, what, hour) values (v_who, p_what, v_hour)
    on conflict (who, what, hour) do update set n = t.n + 1 returning t.n into v_n;
  if v_n > p_each then raise exception 'Too many tries from here. Please wait an hour.' using errcode = 'P0001'; end if;
  insert into public.use_counts as t (who, what, hour) values ('everyone', p_what, v_hour)
    on conflict (who, what, hour) do update set n = t.n + 1 returning t.n into v_n;
  if v_n > p_all then raise exception 'This is very busy right now. Please try again later.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.count_use(text, int, int) from public, anon, authenticated;

create or replace function public.subscribers_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('request.headers', true) is not null then perform public.count_use('signup', 60, 3000); end if;
  return new;
end $$;
revoke all on function public.subscribers_limit() from public, anon, authenticated;
drop trigger if exists subscribers_limit on public.subscribers;
create trigger subscribers_limit before insert on public.subscribers for each row execute function public.subscribers_limit();

create or replace function public.plan_create(p_conf text, p_data jsonb) returns uuid
language plpgsql security definer set search_path to '' as $function$
declare v_id uuid;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'invalid plan'; end if;
  if octet_length(p_data::text) > 30000 then raise exception 'plan too large'; end if;
  perform public.count_use('plan', 60, 3000);
  insert into public.plans (conf, data) values (p_conf, p_data) returning id into v_id;
  return v_id;
end $function$;

-- Unsubscribe: each person gets a private code that goes in the link at the bottom of every email.
alter table public.subscribers add column if not exists leave_code uuid not null default gen_random_uuid();
create unique index if not exists subscribers_leave_code on public.subscribers (leave_code);
create or replace function public.leave_list(p_code uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.subscribers set unsubscribed_at = coalesce(unsubscribed_at, now()) where leave_code = p_code;
  return found;
end $$;
revoke all on function public.leave_list(uuid) from public;
grant execute on function public.leave_list(uuid) to anon, authenticated;
