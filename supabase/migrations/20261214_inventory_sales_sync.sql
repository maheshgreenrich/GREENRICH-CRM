-- Project only order-entry fields. Sales staff do not need production snapshot access.
create or replace function public.gr_saleable_inventory(p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id','inventory:'||case when w.company_id=p_company then '' else w.company_id||':' end||i.code,
   'workspace',w.company_id,'sku',i.code,'name',i.item->>'n','stock',i.item->'s',
   'price',i.item->'sp','tax',i.item->'gst','hsn',i.item->>'hsn','inventory',true,'inclusive',false
 ) order by i.code,w.company_id),'[]'::jsonb)
 from public.gr_composter_workspace w
 cross join lateral jsonb_each((w.snapshot->>'merp4')::jsonb->'I') i(code,item)
 where public.gr_crm_can(p_company,'sales','view')
 and coalesce(nullif(i.item->>'companyId',''),w.company_id)=p_company
 and i.item->'sl'='true'::jsonb;
$$;
revoke all on function public.gr_saleable_inventory(text) from public,anon;
grant execute on function public.gr_saleable_inventory(text) to authenticated;

-- Read current demand without copying order/customer records into the production store.
create or replace function public.gr_inventory_demand(p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',r.record_id,'company',r.company_id,'workspace',s->'inventory_product'->>'workspace',
   'number',coalesce(nullif(s->>'internal_order_id',''),nullif(s->>'order_id',''),r.record_id),
   'sku',coalesce(nullif(s->>'sku',''),s->'inventory_product'->>'sku'),
   'd',s->>'date','created',a.occurred_at,'by',coalesce(nullif(p.full_name,''),p.username),
   'q',s->'qty','state',coalesce(d.status,s->>'status'),
   'done',coalesce(d.status in ('Shipped','Delivered'),false) or s->>'status' in ('Completed','Dispatched','Shipped','Delivered')
 ) order by a.occurred_at desc nulls last),'[]'::jsonb)
 from public.gr_crm_records r
 cross join lateral (select r.payload as s) sale
 left join lateral (
   select actor_id,occurred_at from public.gr_erp_activity
   where entity_table='gr_crm_records' and record_type='sales' and company_id=r.company_id
    and entity_id=r.record_id and action='INSERT' order by occurred_at desc limit 1
 ) a on true
 left join public.gr_profiles p on p.id=coalesce(a.actor_id,r.created_by)
 left join lateral (
   select status from public.gr_dispatch_orders
   where company_id=r.company_id and source_sale_id=r.record_id order by approved_at desc limit 1
 ) d on true
 where r.company_id=p_company and r.kind='sales'
 and public.gr_crm_can(p_company,'products','view')
 and coalesce(s->>'status','Pending') not in ('Cancelled','Canceled','Returned','Rejected','Draft','Deleted')
 and coalesce(d.status,'Pending') not in ('Cancelled','Canceled','Returned');
$$;
revoke all on function public.gr_inventory_demand(text) from public,anon;
grant execute on function public.gr_inventory_demand(text) to authenticated;
