-- Keep the sales price and original product snapshot intact. Project availability from stores.
create or replace function public.gr_sales_inventory_availability(p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 with orders as (
   select r.record_id as id,coalesce(nullif(r.payload#>>'{inventory_product,workspace}',''),r.company_id) as workspace,
     coalesce(nullif(r.payload#>>'{inventory_product,sku}',''),nullif(r.payload->>'sku',''),split_part(r.payload->>'product_id',':',2)) as sku,
     (r.payload->>'qty')::numeric as qty, r.payload->>'date' as ordered,
     r.payload->>'product_id' as product_id,
     coalesce(d.status,'') as dispatch_status,d.approved_at,
     (select min(a.occurred_at) from public.gr_erp_activity a where a.company_id=r.company_id
       and a.entity_table='gr_crm_records' and a.record_type='sales' and a.entity_id=r.record_id and a.action='INSERT') as created
   from public.gr_crm_records r
   left join public.gr_dispatch_orders d on d.company_id=r.company_id and d.source_sale_id=r.record_id
   where public.gr_crm_can(p_company,'sales','view') and r.company_id=p_company and r.kind='sales'
     and r.payload->>'product_id' like 'inventory:%'
     and lower(coalesce(r.payload->>'status','pending')) in ('pending','approved','confirmed','processing','ready to dispatch','partially dispatched','partly dispatched','packing','packed')
     and coalesce(d.status,'Pending') not in ('Shipped','Delivered','Cancelled','Returned')
     and (r.payload->>'qty')::numeric>0
 ), items as materialized (
   select w.company_id as workspace,i.key as sku,
     coalesce(nullif(i.value->>'companyId',''),w.company_id)<>p_company as different_company,
     case when coalesce(nullif(i.value->>'companyId',''),w.company_id)=p_company
       then greatest(0,(i.value->>'s')::numeric) end as stock
   from public.gr_composter_workspace w
   cross join lateral jsonb_each((w.snapshot->>'merp4')::jsonb->'I') i
   where w.company_id in (select workspace from orders)
 ), queue as (
   select o.*,i.stock,i.different_company,
    coalesce(sum(qty) over (partition by o.workspace,o.sku order by approved_at nulls last,created nulls last,ordered,id
      rows between unbounded preceding and 1 preceding),0) as reserved
   from orders o left join items i using(workspace,sku)
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'product_id',product_id,'qty',qty,
   'different_company',different_company,'stock',stock,'allocated',least(qty,greatest(0,stock-reserved)),'dispatch',dispatch_status) order by id),'[]'::jsonb)
 from queue;
$$;
revoke all on function public.gr_sales_inventory_availability(text) from public,anon;
grant execute on function public.gr_sales_inventory_availability(text) to authenticated;

-- Reject a stale approval even if it was initiated from an older browser.
create or replace function public.gr_check_inventory_dispatch()
returns trigger language plpgsql security definer set search_path='' as $$
declare sale jsonb; allocation jsonb;
begin
 select payload into sale from public.gr_crm_records
 where company_id=new.company_id and record_id=new.source_sale_id and kind='sales' for share;
 if sale is null and new.source_snapshot#>>'{sale,product_id}' like 'inventory:%' then raise exception 'Sales order no longer available.'; end if;
 if coalesce(sale->>'product_id','') not like 'inventory:%' then return new; end if;
 perform 1 from public.gr_composter_workspace
 where company_id=coalesce(nullif(sale#>>'{inventory_product,workspace}',''),new.company_id) for share;
 select item into allocation from jsonb_array_elements(public.gr_sales_inventory_availability(new.company_id)) item
 where item->>'id'=new.source_sale_id;
 if allocation is null or allocation->>'stock' is null or (allocation->>'qty')::numeric is distinct from new.quantity
    or (allocation->>'allocated')::numeric<new.quantity or sale->>'sku' is distinct from new.sku then
   raise exception 'Stock or order changed. Check available quantity before approval.';
 end if;
 return new;
end $$;
revoke all on function public.gr_check_inventory_dispatch() from public,anon,authenticated;
create trigger gr_check_inventory_dispatch_before_insert before insert on public.gr_dispatch_orders
 for each row execute function public.gr_check_inventory_dispatch();

-- A workspace can hold items owned by either company. Use the product assignment.
create or replace function public.gr_saleable_inventory(p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id','inventory:'||case when w.company_id=p_company then '' else w.company_id||':' end||i.code,
   'company_id',p_company,'workspace',w.company_id,'sku',i.code,'name',i.item->>'n','stock',i.item->'s',
   'price',i.item->'sp','tax',i.item->'gst','hsn',i.item->>'hsn','inventory',true,'inclusive',false
 ) order by i.code,w.company_id),'[]'::jsonb)
 from public.gr_composter_workspace w
 cross join lateral jsonb_each((w.snapshot->>'merp4')::jsonb->'I') i(code,item)
 where public.gr_crm_can(p_company,'sales','view')
 and coalesce(nullif(i.item->>'companyId',''),w.company_id)=p_company
 and i.item->'sl'='true'::jsonb;
$$;
