-- The simulator includes approvals, resets and role switching. Only users with
-- complete stock and purchasing rights may manage its shared company state.
create table public.gr_composter_workspace (
  company_id text primary key,
  revision bigint not null default 1,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  changed_by uuid not null default auth.uid(),
  changed_at timestamptz not null default now()
);
alter table public.gr_composter_workspace enable row level security;
revoke all on public.gr_composter_workspace from public, anon, authenticated;
grant select, insert(company_id,snapshot), update(snapshot)
 on public.gr_composter_workspace to authenticated;
create policy composter_full_access on public.gr_composter_workspace
 for all to authenticated using (
   (select auth.uid()) is not null and not exists (
     select 1 from unnest(array['view','create','edit','approve','delete','export']) a
     where public.gr_ops_allowed(company_id,'work_order',a) is not true
        or public.gr_ops_allowed(company_id,'requisition',a) is not true
   )
 );
create function public.gr_composter_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
 new.revision := old.revision + 1;
 new.changed_by := auth.uid();
 new.changed_at := now();
 return new;
end $$;
revoke execute on function public.gr_composter_revision() from public, anon, authenticated;
create trigger gr_composter_update before update on public.gr_composter_workspace
 for each row execute function public.gr_composter_revision();
