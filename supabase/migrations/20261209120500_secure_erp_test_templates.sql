-- Greenrich ONE private test-only Mini ERP HTML.
-- The source upload (including BoM and supplier details) is not served
-- from the public GitHub Pages site.
create table if not exists public.gr_erp_test_templates (
 template_key text primary key,
 html text not null,
 updated_at timestamptz not null default now()
);
alter table public.gr_erp_test_templates enable row level security;
revoke all on public.gr_erp_test_templates from public,anon,authenticated;
grant select on public.gr_erp_test_templates to authenticated;
drop policy if exists "erp test template stock users read" on public.gr_erp_test_templates;
create policy "erp test template stock users read" on public.gr_erp_test_templates
 for select to authenticated using (
  (select auth.uid()) is not null and (
    public.gr_ops_allowed('grow-india','material','view') or
    public.gr_ops_allowed('enviro-solutions','material','view')
  )
);
-- Template body is supplied only through authenticated admin-managed data operations,
-- never committed to this public source repository.
