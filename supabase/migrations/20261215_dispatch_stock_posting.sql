-- One issue per dispatch, regardless of status retries or delivery confirmation.
create table gr_erp_private.dispatch_stock_posting (
 dispatch_id uuid primary key, company_id text not null, workspace text not null,
 sku text not null, requested numeric not null check(requested>0),
 issued numeric not null check(issued>=0 and issued<=requested),
 posted_at timestamptz not null default now(), reversed_at timestamptz
);
revoke all on gr_erp_private.dispatch_stock_posting from public,anon,authenticated;
alter table gr_erp_private.dispatch_stock_posting enable row level security;

create function gr_erp_private.post_dispatch_stock(d public.gr_dispatch_orders, undo boolean, historical boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare
 p gr_erp_private.dispatch_stock_posting%rowtype;
 snap jsonb; state jsonb; item jsonb; history jsonb; sale jsonb;
 ws text; code text; label text; actor text; available numeric; delta numeric; balance numeric;
begin
 select * into p from gr_erp_private.dispatch_stock_posting where dispatch_id=d.id for update;
 if undo then
   if not found or p.reversed_at is not null then return; end if;
   ws:=p.workspace; code:=p.sku;
 else
   if found then
     if p.reversed_at is not null then raise exception 'Cancelled dispatch cannot be shipped again'; end if;
     return;
   end if;
   select payload into sale from public.gr_crm_records where company_id=d.company_id
     and kind='sales' and record_id=d.source_sale_id for share;
   if coalesce(sale->>'product_id','') not like 'inventory:%' then
     if d.source_snapshot#>>'{sale,product_id}' like 'inventory:%' then raise exception 'Inventory order missing or changed'; end if;
     return;
   end if;
   code:=sale->>'sku';
   ws:=coalesce(nullif(sale#>>'{inventory_product,workspace}',''),d.company_id);
   if code is null or code is distinct from d.sku or (sale->>'qty')::numeric is distinct from d.quantity
      or sale->>'product_id' is distinct from ('inventory:'||case when ws=d.company_id then '' else ws||':' end||code)
      or lower(sale->>'status') in ('cancelled','canceled','returned','deleted','draft','rejected') then
     raise exception 'Order changed. Verify the product and quantity before shipment.';
   end if;
 end if;
 select snapshot into snap from public.gr_composter_workspace where company_id=ws for update;
 state:=(snap->>'merp4')::jsonb;
 item:=state->'I'->code;
 available:=(item->>'s')::numeric;
 if available is null or coalesce(nullif(item->>'companyId',''),ws)<>d.company_id then
   raise exception 'Check inventory product and company for %',code;
 end if;
 if undo then
   delta:=p.issued;
   update gr_erp_private.dispatch_stock_posting set reversed_at=now() where dispatch_id=d.id;
   label:='Dispatch cancelled · '||d.order_id;
 else
   if available<d.quantity and not historical then
     raise exception 'Low stock for %: % on hand, % required. Shipment blocked.',code,available,d.quantity;
   end if;
   delta:=-least(greatest(available,0),d.quantity);
   insert into gr_erp_private.dispatch_stock_posting(dispatch_id,company_id,workspace,sku,requested,issued)
    values(d.id,d.company_id,ws,code,d.quantity,-delta);
   label:=case when historical then 'Shipment reconciliation · ' else 'Shipped · ' end||d.order_id;
   if -delta<d.quantity then label:=label||' · Uncovered quantity: '||(d.quantity+delta); end if;
 end if;
 balance:=available+delta;
 select coalesce(nullif(full_name,''),username) into actor from public.gr_profiles where id=auth.uid();
 actor:=case when historical then 'CRM reconciliation' else coalesce(actor,auth.uid()::text,'CRM Dispatch') end;
 state:=jsonb_set(state,array['I',code,'s'],to_jsonb(balance));
 state:=jsonb_set(state,'{S,mv}',coalesce(state#>'{S,mv}','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
  'c',code,'loc','Stores','q',delta,'bal',balance,'ref',label,'u',actor,'dispatchId',d.id,
  't',to_char(now() at time zone 'Asia/Kolkata','DD/MM/YYYY, HH24:MI:SS'))));
 history:=coalesce((snap->>'merp4a')::jsonb,'[]'::jsonb)||jsonb_build_array(jsonb_build_object(
   't',now(),'u',actor,'ks',jsonb_build_array(code),'m',code||' · '||label,
   'change',jsonb_build_object('before',available::text,'after',balance::text,'field','On hand (stores)','reason',label)));
 update public.gr_composter_workspace set snapshot=snap||jsonb_build_object('merp4',state::text,'merp4a',history::text)
 where company_id=ws;
end $$;
revoke all on function gr_erp_private.post_dispatch_stock(public.gr_dispatch_orders,boolean,boolean) from public,anon,authenticated;

create function gr_erp_private.dispatch_stock_event() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   if old.status in ('Shipped','Delivered') then raise exception 'Cancel shipment before deletion'; end if;
   return old;
 end if;
 if tg_op='UPDATE' then
   if (old.id,old.source_sale_id,old.company_id,old.sku,old.quantity) is distinct from
      (new.id,new.source_sale_id,new.company_id,new.sku,new.quantity) then
     raise exception 'Dispatch order, item and quantity are fixed after approval';
   end if;
   if old.status=new.status then return new; end if;
   if old.status in ('Shipped','Delivered') then
     if new.status='Cancelled' then perform gr_erp_private.post_dispatch_stock(old,true);
     elsif new.status not in ('Shipped','Delivered') then raise exception 'Cancel shipment before reopening';
     end if;
     return new;
   end if;
 end if;
 if new.status in ('Shipped','Delivered') then perform gr_erp_private.post_dispatch_stock(new,false); end if;
 return new;
end $$;
revoke all on function gr_erp_private.dispatch_stock_event() from public,anon,authenticated;
create trigger gr_dispatch_stock_event after insert or update or delete on public.gr_dispatch_orders
 for each row execute function gr_erp_private.dispatch_stock_event();

-- During the administrative repair only, preserve the last human editor for system writes.
create or replace function public.gr_composter_revision() returns trigger language plpgsql set search_path='' as $$
begin
 new.revision:=old.revision+1; new.changed_by:=coalesce(auth.uid(),old.changed_by); new.changed_at:=now(); return new;
end $$;
-- Only the two verified, unposted shipments. Abort if stores changed during review.
do $$
declare d public.gr_dispatch_orders; n int:=0;
begin
 if not exists(select 1 from public.gr_dispatch_orders where id in
   ('e71c3621-c909-48ab-ae5f-7b24a9ba810b','fe76f7b5-af59-43f1-a0a0-36a8494c9b93')) then return; end if;
 if not exists(select 1 from public.gr_composter_workspace where company_id='enviro-solutions'
   and revision=162 and (snapshot->>'merp4')::jsonb#>>'{I,FG-001,s}'='1' for update) then
   raise exception 'Recheck inventory before reconciliation';
 end if;
 for d in select * from public.gr_dispatch_orders where company_id='grow-india' and sku='FG-001'
   and id in ('e71c3621-c909-48ab-ae5f-7b24a9ba810b','fe76f7b5-af59-43f1-a0a0-36a8494c9b93')
   and order_id in ('GRE-GI-000004','GRE-GI-000005') and status in ('Shipped','Delivered') and quantity=1
   order by dispatched_at,id for update loop
   perform gr_erp_private.post_dispatch_stock(d,false,true);
   n:=n+1;
 end loop;
 if n<>2 then raise exception 'Recheck shipment history'; end if;
end $$;
create or replace function public.gr_composter_revision() returns trigger language plpgsql set search_path='' as $$
begin
 new.revision:=old.revision+1; new.changed_by:=auth.uid(); new.changed_at:=now(); return new;
end $$;
