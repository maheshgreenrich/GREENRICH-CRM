-- Sales choices only. Never merge balances or rewrite historical order references.
create or replace function public.gr_saleable_inventory(p_company text)
returns jsonb language sql stable security definer set search_path='' as $$
 with products as (
   select w.company_id as workspace, i.code, nullif(i.item->>'companyId','') as assigned,
          case when i.code in ('FG-001','FG-101','FG-102','FG-103') then ''
               else lower(btrim(i.item->>'n')) end as identity_name, i.item->>'n' as name,
          i.item->'sl' as saleable, i.item->'s' as stock, i.item->'sp' as price,
          i.item->'gst' as tax, i.item->>'hsn' as hsn
   from public.gr_composter_workspace w
   cross join lateral jsonb_each((w.snapshot->>'merp4')::jsonb->'I') i(code,item)
   where public.gr_crm_can(p_company,'sales','view')
 ), resolved as (
   -- The two initial inventories share seed products. Enviro is the original
   -- catalog for mirrored defaults. Explicit assignments supersede all defaults.
   select *, bool_or(assigned is not null) over product as has_assignment,
          bool_or(workspace='enviro-solutions') over product as in_original
   from products
   window product as (partition by code,identity_name)
 ), owned as (
   select distinct on (code,identity_name) *
   from resolved
   where case when has_assignment then assigned=p_company
              when in_original or identity_name='' then workspace='enviro-solutions' and workspace=p_company
              else workspace=p_company end
   order by code,identity_name,(workspace=p_company) desc,workspace
 )
 -- Apply Sales last so disabling the real product never exposes a seed copy.
 select coalesce(jsonb_agg(jsonb_build_object(
   'id','inventory:'||case when workspace=p_company then '' else workspace||':' end||code,
   'company_id',p_company,'workspace',workspace,'sku',code,'name',name,'stock',stock,
   'price',price,'tax',tax,'hsn',hsn,'inventory',true,'inclusive',false
 ) order by code,workspace),'[]'::jsonb)
 from owned where saleable='true'::jsonb;
$$;
revoke all on function public.gr_saleable_inventory(text) from public,anon;
grant execute on function public.gr_saleable_inventory(text) to authenticated;
