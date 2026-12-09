
create table if not exists public.gr_erp_activity (
 id bigint generated always as identity primary key,
 company_id text not null,
 entity_table text not null,
 record_type text not null default '',
 entity_id text not null,
 field_name text not null,
 action text not null check (action in ('INSERT','UPDATE','DELETE')),
 old_value jsonb,
 new_value jsonb,
 actor_id uuid,
 occurred_at timestamptz not null default now()
);
create index if not exists gr_erp_activity_company_time_idx on public.gr_erp_activity(company_id,occurred_at desc);
create index if not exists gr_erp_activity_record_idx on public.gr_erp_activity(company_id,entity_table,record_type,entity_id,occurred_at desc);
alter table public.gr_erp_activity enable row level security;
revoke all on table public.gr_erp_activity from anon,authenticated;
grant select on table public.gr_erp_activity to authenticated;
drop policy if exists "erp activity scoped read" on public.gr_erp_activity;
create policy "erp activity scoped read" on public.gr_erp_activity for select to authenticated using (
 exists(select 1 from public.gr_profiles p where p.id=(select auth.uid()) and p.active and gr_erp_activity.company_id=any(p.company_ids))
 and (
   public.gr_is_admin()
   or (entity_table='gr_crm_records' and record_type<>'leads' and public.gr_crm_can(company_id,record_type,'view'))
   or (entity_table='gr_ops_records' and public.gr_ops_allowed(company_id,record_type,'view'))
   or (entity_table='gr_manufacturing_orders' and public.gr_ops_allowed(company_id,'work_order','view'))
   or (entity_table in ('gr_production_documents','gr_production_events','gr_production_balances') and public.gr_ops_allowed(company_id,case when record_type in ('po','receipt') then 'purchase_order' else 'material' end,'view'))
   or (entity_table in ('gr_inventory_location_balances','gr_inventory_location_movements','gr_inventory_locations') and public.gr_ops_allowed(company_id,'material','view'))
   or (entity_table='gr_dispatch_orders' and public.gr_ops_allowed(company_id,'dispatch_check','view'))
   or (entity_table in ('gr_lead_pipeline','gr_crm_customers') and public.gr_crm_can(company_id,'customers','view'))
   or (entity_table='gr_quotations' and public.gr_crm_can(company_id,'sales','view'))
 )
);
create schema if not exists gr_erp_private;
revoke all on schema gr_erp_private from public, anon, authenticated;
create or replace function gr_erp_private.log_activity() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
 old_data jsonb := case when TG_OP='INSERT' then '{}'::jsonb else to_jsonb(OLD) end;
 new_data jsonb := case when TG_OP='DELETE' then '{}'::jsonb else to_jsonb(NEW) end;
 co text; rid text; kind text; k text; oldval jsonb; newval jsonb;
begin
 co:=coalesce(nullif(new_data->>'company_id',''),nullif(old_data->>'company_id',''));
 if co is null then return coalesce(NEW,OLD); end if;
 kind:=coalesce(new_data->>'kind',old_data->>'kind','');
 rid:=coalesce(new_data->>'record_id',new_data->>'id',new_data->>'number',new_data->>'material_id',new_data->>'item_id',new_data->>'lead_id',new_data->>'company_id',
               old_data->>'record_id',old_data->>'id',old_data->>'number',old_data->>'material_id',old_data->>'item_id',old_data->>'lead_id',old_data->>'company_id','unknown');
 if TG_OP in ('INSERT','DELETE') then
   insert into public.gr_erp_activity(company_id,entity_table,record_type,entity_id,field_name,action,old_value,new_value,actor_id)
   values(co,TG_TABLE_NAME,kind,rid,'__record__',TG_OP,
       case when TG_OP='DELETE' then jsonb_build_object('record_id',rid,'name',coalesce(old_data#>>'{payload,name}',old_data->>'name')) else null end,
       case when TG_OP='INSERT' then jsonb_build_object('record_id',rid,'name',coalesce(new_data#>>'{payload,name}',new_data->>'name')) else null end,
       auth.uid());
 else
   for k in select v.k from (select jsonb_object_keys(old_data) k union select jsonb_object_keys(new_data) k) v loop
     if k in ('updated_at','created_at','created_by','id','record_id','company_id','kind','payload','actor','actor_id','auth_token','api_key','access_token','refresh_token','secret','password') then continue; end if;
     oldval:=old_data->k;newval:=new_data->k;
     if oldval is distinct from newval then
       insert into public.gr_erp_activity(company_id,entity_table,record_type,entity_id,field_name,action,old_value,new_value,actor_id)
       values(co,TG_TABLE_NAME,kind,rid,k,TG_OP,oldval,newval,auth.uid());
     end if;
   end loop;
   if old_data ? 'payload' or new_data ? 'payload' then
      for k in select v.k from (select jsonb_object_keys(coalesce(old_data->'payload','{}'::jsonb)) k
                               union select jsonb_object_keys(coalesce(new_data->'payload','{}'::jsonb)) k) v loop
        if k in ('access_token','refresh_token','api_key','password','secret','token') then continue; end if;
        oldval:=old_data->'payload'->k;newval:=new_data->'payload'->k;
        if oldval is distinct from newval then
          insert into public.gr_erp_activity(company_id,entity_table,record_type,entity_id,field_name,action,old_value,new_value,actor_id)
          values(co,TG_TABLE_NAME,kind,rid,k,TG_OP,oldval,newval,auth.uid());
        end if;
      end loop;
   end if;
 end if;
 if TG_OP='DELETE' then return OLD; end if;
 return NEW;
end $$;
revoke all on function gr_erp_private.log_activity() from public,anon,authenticated;
do $$
declare t text;
begin
 foreach t in array array[
  'gr_crm_records','gr_ops_records','gr_manufacturing_orders','gr_production_documents',
  'gr_production_balances','gr_production_events','gr_inventory_location_balances',
  'gr_inventory_location_movements','gr_dispatch_orders','gr_crm_customers',
  'gr_quotations','gr_lead_pipeline'
 ] loop
   if to_regclass('public.'||t) is not null then
    execute format('drop trigger if exists gr_erp_activity_capture on public.%I',t);
    execute format('create trigger gr_erp_activity_capture after insert or update or delete on public.%I for each row execute function gr_erp_private.log_activity()',t);
   end if;
 end loop;
end $$;
