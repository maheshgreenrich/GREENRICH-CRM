-- Greenrich ONE Manufacturing Orders planning workspace (2026-12-01)
-- Planning records only. No stock issue, scrap posting, WO execution or FG receipt.
-- Access is company-scoped, reusing existing approved stock/work-order permissions.
create table if not exists public.gr_manufacturing_orders (
 id uuid primary key default gen_random_uuid(),
 company_id text not null check (company_id in ('grow-india','enviro-solutions')),
 mo_number bigint generated always as identity unique,
 status text not null default 'Draft' check (status in ('Draft','Confirmed','Cancelled')),
 payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload)='object'),
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists gr_manufacturing_orders_company_status
 on public.gr_manufacturing_orders(company_id,status,updated_at desc);
alter table public.gr_manufacturing_orders enable row level security;
revoke all on public.gr_manufacturing_orders from public,anon,authenticated;
grant select,insert,update on public.gr_manufacturing_orders to authenticated;
grant usage on sequence public.gr_manufacturing_orders_mo_number_seq to authenticated;
drop policy if exists "gr manufacturing read" on public.gr_manufacturing_orders;
create policy "gr manufacturing read" on public.gr_manufacturing_orders for select to authenticated
 using ((select auth.uid()) is not null and public.gr_ops_allowed(company_id,'work_order','view'));
drop policy if exists "gr manufacturing insert" on public.gr_manufacturing_orders;
create policy "gr manufacturing insert" on public.gr_manufacturing_orders for insert to authenticated
 with check ((select auth.uid())=created_by and public.gr_ops_allowed(company_id,'work_order','create') and status='Draft');
drop policy if exists "gr manufacturing update" on public.gr_manufacturing_orders;
create policy "gr manufacturing update" on public.gr_manufacturing_orders for update to authenticated
 using ((select auth.uid()) is not null and public.gr_ops_allowed(company_id,'work_order','edit'))
 with check ((select auth.uid()) is not null and public.gr_ops_allowed(company_id,'work_order','edit'));
