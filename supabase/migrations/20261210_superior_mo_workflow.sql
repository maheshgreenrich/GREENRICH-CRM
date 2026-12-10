-- Greenrich ONE MO approval + multi-level BOM Work Orders, 2026-12-10.
-- Existing mo_number identity is unchanged. No stock or purchase movements in this migration.
BEGIN;
CREATE SCHEMA IF NOT EXISTS gr_mfg_private;
CREATE OR REPLACE FUNCTION gr_mfg_private.create_workorders(p_company text,p_order uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
 m public.gr_manufacturing_orders%ROWTYPE;
 root text; code text; rev text; qty numeric; aliases text[];
 crm jsonb; node record; mat jsonb; item_id text; origin text; stage text;
 operation text; vendor text; route text; components jsonb;
 count_wo integer:=0; old_count integer; wo_id uuid; alias text;
BEGIN
 SELECT * INTO m FROM public.gr_manufacturing_orders
  WHERE company_id=p_company AND id=p_order FOR UPDATE;
 IF NOT FOUND OR m.status<>'Confirmed' THEN RAISE EXCEPTION 'MO must be approved first';END IF;
 SELECT count(*) INTO old_count FROM public.gr_ops_records
  WHERE company_id=p_company AND kind='work_order' AND payload->>'mo_id'=p_order::text;
 IF old_count>0 THEN RETURN old_count;END IF;
 code:=nullif(btrim(m.payload->>'product_code'),'');
 rev:=coalesce(nullif(m.payload->>'bom_revision',''),'Draft 0');
 qty:=(m.payload->>'quantity')::numeric;
 IF code IS NULL OR qty IS NULL OR qty<=0 OR qty>100000000 OR qty<>round(qty,6)
  THEN RAISE EXCEPTION 'Select a valid product and positive MO quantity';END IF;
 aliases:=ARRAY[lower(code)];
 SELECT payload INTO crm FROM public.gr_crm_records
  WHERE company_id=p_company AND kind='products' AND lower(payload->>'sku')=lower(code) LIMIT 1;
 IF crm IS NOT NULL THEN
  IF crm->>'bom_type'='kit' THEN RAISE EXCEPTION 'Kit products are not manufacturable';END IF;
  FOR alias IN SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(crm->'sku_aliases')='array'
   THEN crm->'sku_aliases' ELSE '[]'::jsonb END) LOOP
   aliases:=array_append(aliases,lower(alias));
  END LOOP;
 END IF;
 SELECT b.payload->>'parent_code' INTO root FROM public.gr_ops_records b
  WHERE b.company_id=p_company AND b.kind='bom'
   AND lower(b.payload->>'parent_code')=ANY(aliases)
   AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=rev
  ORDER BY CASE WHEN lower(b.payload->>'parent_code')=lower(code) THEN 0 ELSE 1 END,
   b.payload->>'parent_code' LIMIT 1;
 IF root IS NULL THEN RAISE EXCEPTION 'No BOM for product % and revision %. Configure and validate it in Inventory',code,rev;END IF;
 FOR node IN
  WITH RECURSIVE tree(code,parent,qty,depth,trail,cyclic) AS(
   SELECT root::text,NULL::text,qty::numeric,0::int,ARRAY[lower(root)]::text[],false
   UNION ALL
   SELECT (b.payload->>'child_code')::text,t.code,
    t.qty*(b.payload->>'qty')::numeric,t.depth+1,
    t.trail||lower(b.payload->>'child_code'),
    lower(b.payload->>'child_code')=ANY(t.trail)
   FROM tree t JOIN public.gr_ops_records b ON b.company_id=p_company AND b.kind='bom'
    AND lower(b.payload->>'parent_code')=lower(t.code)
    AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=rev
   WHERE t.depth<12 AND NOT t.cyclic
  )
  SELECT * FROM tree ORDER BY depth DESC,code
 LOOP
  IF node.cyclic THEN RAISE EXCEPTION 'BOM cycle at %',node.code;END IF;
  IF node.qty<=0 OR node.qty>100000000 OR node.qty<>round(node.qty,6)
   THEN RAISE EXCEPTION 'Invalid BOM quantity for %',node.code;END IF;
  IF node.depth>0 AND EXISTS(
    SELECT 1 FROM public.gr_ops_records b WHERE b.company_id=p_company AND b.kind='bom'
     AND lower(b.payload->>'parent_code')=lower(node.parent)
     AND lower(b.payload->>'child_code')=lower(node.code)
     AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=rev
     AND (coalesce(b.payload->>'status','')<>'Validated'
      OR coalesce((b.payload->>'needs_review')::boolean,false)))
   THEN RAISE EXCEPTION 'Engineering review required: % → %',node.parent,node.code; END IF;
  SELECT r.record_id,r.payload INTO item_id,mat FROM public.gr_ops_records r
   WHERE r.company_id=p_company AND r.kind='material'
    AND (lower(r.record_id)=lower(node.code) OR lower(r.payload->>'code')=lower(node.code))
   ORDER BY CASE WHEN lower(r.record_id)=lower(node.code) THEN 0 ELSE 1 END LIMIT 1;
  origin:='material';
  IF mat IS NULL THEN
   SELECT r.record_id,r.payload INTO item_id,mat FROM public.gr_crm_records r
    WHERE r.company_id=p_company AND r.kind='products'
     AND (lower(r.payload->>'sku')=lower(node.code)
      OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(
       CASE WHEN jsonb_typeof(r.payload->'sku_aliases')='array'
        THEN r.payload->'sku_aliases' ELSE '[]'::jsonb END) x
       WHERE lower(x)=lower(node.code))) LIMIT 1;
   origin:='products';
  END IF;
  IF mat IS NULL THEN RAISE EXCEPTION 'BOM item % missing from Inventory',node.code;END IF;
  stage:=upper(coalesce(nullif(mat->>'material_type',''),nullif(mat->>'type',''),'FG'));
  IF stage IN ('RM','RW') THEN CONTINUE;END IF;
  route:=coalesce(nullif(mat->>'bom_type',''),'mfg');
  IF route='kit' THEN RAISE EXCEPTION 'Kit % cannot be a Work Order',node.code;END IF;
  IF NOT EXISTS(SELECT 1 FROM public.gr_ops_records b
    WHERE b.company_id=p_company AND b.kind='bom' AND lower(b.payload->>'parent_code')=lower(node.code)
     AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=rev)
   THEN RAISE EXCEPTION 'Intermediate product % has no BOM; complete the BOM first',node.code; END IF;
  IF EXISTS(SELECT 1 FROM public.gr_ops_records b
   WHERE b.company_id=p_company AND b.kind='bom'
    AND lower(b.payload->>'parent_code')=lower(node.code)
    AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=rev
    AND (coalesce(b.payload->>'status','')<>'Validated'
     OR coalesce((b.payload->>'needs_review')::boolean,false)))
   THEN RAISE EXCEPTION 'Engineering approval pending on BOM of %',node.code; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('code',b.payload->>'child_code',
   'quantity',node.qty*(b.payload->>'qty')::numeric,
   'qty_per_unit',(b.payload->>'qty')::numeric,
   'uom',coalesce(b.payload->>'uom','nos')) ORDER BY b.payload->>'child_code'),'[]'::jsonb)
  INTO components FROM public.gr_ops_records b
   WHERE b.company_id=p_company AND b.kind='bom'
    AND lower(b.payload->>'parent_code')=lower(node.code)
    AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=rev;
  count_wo:=count_wo+1;wo_id:=gen_random_uuid();
  operation:=coalesce(nullif(mat->>'operation',''),nullif(mat->>'op',''),'Production');
  vendor:=coalesce(nullif(mat->>'preferred_vendor',''),nullif(mat->>'vendor',''),'In-house');
  INSERT INTO public.gr_ops_records(company_id,kind,record_id,payload,created_by)
  VALUES(p_company,'work_order',wo_id::text,jsonb_build_object(
   'id',wo_id::text,'mo_id',p_order::text,
   'mo_ref','WH/MO/'||lpad(m.mo_number::text,5,'0'),
   'work_number','WO-'||m.mo_number||'-'||lpad(count_wo::text,3,'0'),
   'product_code',CASE WHEN node.depth=0 THEN code ELSE node.code END,
   'bom_code',node.code,'parent_code',node.parent,
   'material_id',item_id,'origin',origin,
   'product_name',coalesce(mat->>'name',node.code),
   'quantity',node.qty,'planned_qty',node.qty,'received_qty',0,
   'uom',coalesce(nullif(mat->>'uom',''),m.payload->>'uom','nos'),
   'operation',operation,'vendor',vendor,'route',route,'level',node.depth,
   'components',components,'bom_revision',rev,'status','Pending',
   'created_by',m.created_by::text,'created_at',now()::text),m.created_by);
 END LOOP;
 IF count_wo=0 THEN RAISE EXCEPTION 'No manufacturable BOM steps found';END IF;
 RETURN count_wo;
END $fn$;
CREATE OR REPLACE FUNCTION gr_mfg_private.guard_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE reviewer_role text;actor uuid:=(select auth.uid());
BEGIN
 IF NEW.company_id<>OLD.company_id OR NEW.id<>OLD.id OR NEW.mo_number<>OLD.mo_number
  OR NEW.created_by<>OLD.created_by THEN RAISE EXCEPTION 'MO identity cannot change';END IF;
 IF OLD.status='Confirmed' AND NEW.payload IS DISTINCT FROM OLD.payload AND NEW.status=OLD.status
  THEN RAISE EXCEPTION 'Approved MO is locked; use a controlled revision';END IF;
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  SELECT r.name INTO reviewer_role FROM public.gr_profiles p JOIN public.gr_roles r ON r.id=p.role_id
   WHERE p.id=actor AND p.active AND NEW.company_id=ANY(p.company_ids);
  IF OLD.status<>'Draft' THEN RAISE EXCEPTION 'Only Draft Manufacturing Orders can be reviewed';END IF;
  IF NEW.status='Confirmed' THEN
   IF NOT public.gr_ops_allowed(NEW.company_id,'work_order','approve')
    OR (OLD.created_by=actor AND reviewer_role<>'Admin')
    THEN RAISE EXCEPTION 'Superior approval required; MO creator cannot approve own order';END IF;
   NEW.payload:=NEW.payload||jsonb_build_object('approved_by',actor::text,'approved_at',now()::text);
  ELSIF NEW.status='Cancelled' THEN
   IF NOT (public.gr_ops_allowed(NEW.company_id,'work_order','approve')
    OR (OLD.created_by=actor AND public.gr_ops_allowed(NEW.company_id,'work_order','edit')))
    THEN RAISE EXCEPTION 'MO cancellation permission denied';END IF;
   NEW.payload:=NEW.payload||jsonb_build_object('cancelled_by',actor::text,'cancelled_at',now()::text);
  ELSE RAISE EXCEPTION 'Invalid MO transition';END IF;
 END IF;
 RETURN NEW;
END $fn$;
CREATE OR REPLACE FUNCTION gr_mfg_private.after_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF OLD.status='Draft' AND NEW.status='Confirmed' THEN
  PERFORM gr_mfg_private.create_workorders(NEW.company_id,NEW.id);
 END IF;
 RETURN NULL;
END $fn$;
DROP TRIGGER IF EXISTS gr_mfg_review_guard ON public.gr_manufacturing_orders;
CREATE TRIGGER gr_mfg_review_guard BEFORE UPDATE ON public.gr_manufacturing_orders
 FOR EACH ROW EXECUTE FUNCTION gr_mfg_private.guard_review();
DROP TRIGGER IF EXISTS gr_mfg_after_review ON public.gr_manufacturing_orders;
CREATE TRIGGER gr_mfg_after_review AFTER UPDATE ON public.gr_manufacturing_orders
 FOR EACH ROW EXECUTE FUNCTION gr_mfg_private.after_review();
CREATE OR REPLACE FUNCTION public.gr_mfg_review(p_company text,p_mo uuid,p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m public.gr_manufacturing_orders%ROWTYPE;actor uuid:=(select auth.uid());
BEGIN
 IF actor IS NULL OR NOT public.gr_ops_allowed(p_company,'work_order','approve')
 THEN RAISE EXCEPTION 'Manufacturing approval permission denied';END IF;
 IF p_decision NOT IN('approve','reject') THEN RAISE EXCEPTION 'Review decision must be approve or reject';END IF;
 SELECT * INTO m FROM public.gr_manufacturing_orders
  WHERE company_id=p_company AND id=p_mo FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Manufacturing Order not found';END IF;
 IF m.status<>'Draft' THEN RAISE EXCEPTION 'This MO was already reviewed';END IF;
 UPDATE public.gr_manufacturing_orders
  SET status=CASE WHEN p_decision='approve' THEN 'Confirmed' ELSE 'Cancelled' END,
   payload=CASE WHEN p_decision='reject' THEN payload||jsonb_build_object('review_result','Rejected')
     ELSE payload END,updated_at=now()
  WHERE company_id=p_company AND id=p_mo RETURNING * INTO m;
 RETURN jsonb_build_object('id',m.id,'mo_number',m.mo_number,'status',m.status,
  'work_orders',(SELECT count(*) FROM public.gr_ops_records w
   WHERE w.company_id=p_company AND w.kind='work_order' AND w.payload->>'mo_id'=p_mo::text));
END $fn$;
REVOKE ALL ON FUNCTION public.gr_mfg_review(text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gr_mfg_review(text,uuid,text) TO authenticated;
COMMIT;