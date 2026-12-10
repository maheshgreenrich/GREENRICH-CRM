
BEGIN;
CREATE OR REPLACE FUNCTION public.gr_mfg_release_bom(
 p_company text, p_mo uuid, p_reviewed_lines jsonb, p_note text, p_attested boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $body$
DECLARE
 v_actor uuid := (select auth.uid());
 v_role text;
 v_mo public.gr_manufacturing_orders%ROWTYPE;
 v_crm jsonb;
 v_code text;
 v_revision text;
 v_aliases text[];
 v_root text;
 v_alias text;
 v_line record;
 v_parent jsonb;
 v_child jsonb;
 v_payload jsonb;
 v_expected jsonb := '[]'::jsonb;
 v_count integer := 0;
 v_released integer := 0;
 v_seen text[] := ARRAY[]::text[];
 v_stage_from integer;
 v_stage_to integer;
BEGIN
 IF v_actor IS NULL OR NOT public.gr_ops_allowed(p_company,'bom','approve') THEN
  RAISE EXCEPTION 'Engineering BOM release requires Stock Approval permission for this company';
 END IF;
 IF p_attested IS DISTINCT FROM TRUE OR length(btrim(coalesce(p_note,'')))<12 THEN
  RAISE EXCEPTION 'Verify BOM quantities/units and enter a meaningful Engineering review note (12+ characters)';
 END IF;
 IF jsonb_typeof(p_reviewed_lines)<>'array' OR jsonb_array_length(p_reviewed_lines)>200
  OR jsonb_array_length(p_reviewed_lines)=0 THEN
  RAISE EXCEPTION 'Engineering review must contain the full BOM tree (1-200 lines)';
 END IF;
 SELECT r.name INTO v_role FROM public.gr_profiles p
 JOIN public.gr_roles r ON r.id=p.role_id
 WHERE p.id=v_actor AND p.active AND p_company=ANY(p.company_ids);
 SELECT * INTO v_mo FROM public.gr_manufacturing_orders
 WHERE company_id=p_company AND id=p_mo FOR UPDATE;
 IF NOT FOUND OR v_mo.status<>'Draft' THEN
  RAISE EXCEPTION 'BOM Engineering review requires a saved Draft MO in this company';
 END IF;
 IF v_actor=v_mo.created_by AND v_role<>'Admin' THEN
  RAISE EXCEPTION 'MO creator needs a separate authorised Engineering reviewer';
 END IF;
 v_code:=nullif(btrim(v_mo.payload->>'product_code'),'');
 v_revision:=coalesce(nullif(v_mo.payload->>'bom_revision',''),'Draft 0');
 IF v_code IS NULL THEN RAISE EXCEPTION 'MO product is missing';END IF;
 v_aliases:=ARRAY[lower(v_code)];
 SELECT payload INTO v_crm FROM public.gr_crm_records WHERE company_id=p_company
 AND kind='products' AND lower(payload->>'sku')=lower(v_code) LIMIT 1;
 IF v_crm IS NOT NULL THEN
  FOR v_alias IN SELECT jsonb_array_elements_text(
   CASE WHEN jsonb_typeof(v_crm->'sku_aliases')='array'
    THEN v_crm->'sku_aliases' ELSE '[]'::jsonb END
  ) LOOP v_aliases:=array_append(v_aliases,lower(v_alias));END LOOP;
 END IF;
 SELECT b.payload->>'parent_code' INTO v_root
 FROM public.gr_ops_records b
 WHERE b.company_id=p_company AND b.kind='bom'
 AND lower(b.payload->>'parent_code')=ANY(v_aliases)
 AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=v_revision
 ORDER BY CASE WHEN lower(b.payload->>'parent_code')=lower(v_code) THEN 0 ELSE 1 END,
 b.payload->>'parent_code' LIMIT 1;
 IF v_root IS NULL THEN RAISE EXCEPTION 'No BOM mapped to MO product % / %',v_code,v_revision;END IF;
 IF EXISTS(
  WITH RECURSIVE t(code,depth,trail,cycle) AS (
   SELECT v_root,0,ARRAY[lower(v_root)]::text[],false
   UNION ALL
   SELECT b.payload->>'child_code',t.depth+1,t.trail||lower(b.payload->>'child_code'),
    lower(b.payload->>'child_code')=ANY(t.trail)
   FROM t JOIN public.gr_ops_records b
   ON b.company_id=p_company AND b.kind='bom'
   AND lower(b.payload->>'parent_code')=lower(t.code)
   AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=v_revision
   WHERE t.depth<12 AND NOT t.cycle
  ) SELECT 1 FROM t WHERE cycle
 ) THEN RAISE EXCEPTION 'BOM contains a circular material dependency; fix the cycle first';END IF;
 FOR v_line IN
 WITH RECURSIVE t(code,depth,trail) AS (
  SELECT v_root,0,ARRAY[lower(v_root)]::text[]
  UNION ALL
  SELECT b.payload->>'child_code',t.depth+1,t.trail||lower(b.payload->>'child_code')
  FROM t JOIN public.gr_ops_records b
  ON b.company_id=p_company AND b.kind='bom'
   AND lower(b.payload->>'parent_code')=lower(t.code)
   AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=v_revision
  WHERE t.depth<12 AND NOT(lower(b.payload->>'child_code')=ANY(t.trail))
 )
 SELECT DISTINCT b.record_id,b.payload FROM t
 JOIN public.gr_ops_records b ON b.company_id=p_company AND b.kind='bom'
 AND lower(b.payload->>'parent_code')=lower(t.code)
 AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=v_revision
 ORDER BY b.record_id
 LOOP
  IF v_line.record_id=ANY(v_seen) THEN CONTINUE;END IF;
  v_seen:=array_append(v_seen,v_line.record_id);
  v_payload:=v_line.payload;
  IF nullif(v_payload->>'parent_code','') IS NULL
   OR nullif(v_payload->>'child_code','') IS NULL
   OR jsonb_typeof(v_payload->'qty')<>'number'
   OR (v_payload->>'qty')::numeric<=0
   OR (v_payload->>'qty')::numeric<>round((v_payload->>'qty')::numeric,6)
   OR nullif(v_payload->>'uom','') IS NULL
  THEN RAISE EXCEPTION 'Invalid engineering BOM material/quantity/unit on %',v_line.record_id;END IF;
  SELECT payload INTO v_parent FROM public.gr_ops_records
   WHERE company_id=p_company AND kind='material'
    AND lower(payload->>'code')=lower(v_payload->>'parent_code') LIMIT 1;
  SELECT payload INTO v_child FROM public.gr_ops_records
   WHERE company_id=p_company AND kind='material'
    AND lower(payload->>'code')=lower(v_payload->>'child_code') LIMIT 1;
  IF v_parent IS NULL OR v_child IS NULL THEN
   RAISE EXCEPTION 'Both BOM materials must exist in company inventory: % → %',
    v_payload->>'parent_code',v_payload->>'child_code';END IF;
  IF lower(btrim(v_payload->>'uom'))<>lower(btrim(coalesce(v_child->>'uom',''))) THEN
   RAISE EXCEPTION 'BOM unit does not match inventory unit for %',v_payload->>'child_code'; END IF;
  v_stage_from:=CASE upper(coalesce(v_parent->>'type',v_parent->>'material_type',''))
    WHEN 'FG' THEN 1 WHEN 'SFG' THEN 2 WHEN 'IM' THEN 3 WHEN 'RM' THEN 4 ELSE 0 END;
  v_stage_to:=CASE upper(coalesce(v_child->>'type',v_child->>'material_type',''))
    WHEN 'FG' THEN 1 WHEN 'SFG' THEN 2 WHEN 'IM' THEN 3 WHEN 'RM' THEN 4 ELSE 0 END;
  IF v_stage_from=0 OR v_stage_to<=v_stage_from THEN
   RAISE EXCEPTION 'Incorrect FG → SFG → IM → RM sequence for % → %',
    v_payload->>'parent_code',v_payload->>'child_code';END IF;
  v_expected:=v_expected||jsonb_build_array(jsonb_build_object(
   'id',v_line.record_id,
   'parent',v_payload->>'parent_code',
   'child',v_payload->>'child_code',
   'qty',to_jsonb((v_payload->>'qty')::numeric),
   'uom',v_payload->>'uom',
   'revision',coalesce(nullif(v_payload->>'revision',''),'Draft 0')
  ));
  v_count:=v_count+1;
 END LOOP;
 IF v_count<>jsonb_array_length(p_reviewed_lines)
  OR NOT(v_expected @> p_reviewed_lines AND p_reviewed_lines @> v_expected)
 THEN RAISE EXCEPTION 'BOM changed since review. Reload the complete hierarchy and verify quantities before release';END IF;
 IF EXISTS (
   WITH RECURSIVE t(code,depth,trail) AS(
    SELECT v_root,0,ARRAY[lower(v_root)]::text[]
    UNION ALL
    SELECT b.payload->>'child_code',t.depth+1,t.trail||lower(b.payload->>'child_code')
    FROM t JOIN public.gr_ops_records b
    ON b.company_id=p_company AND b.kind='bom'
    AND lower(b.payload->>'parent_code')=lower(t.code)
    AND coalesce(nullif(b.payload->>'revision',''),'Draft 0')=v_revision
    WHERE t.depth<12 AND NOT(lower(b.payload->>'child_code')=ANY(t.trail))
   ) SELECT 1 FROM t
    JOIN public.gr_ops_records m ON m.company_id=p_company AND m.kind='material'
     AND lower(m.payload->>'code')=lower(t.code)
    WHERE t.depth>=12 AND upper(coalesce(m.payload->>'type',''))<>'RM'
 ) THEN RAISE EXCEPTION 'BOM hierarchy depth exceeds 12; resolve the structure';END IF;
 UPDATE public.gr_ops_records b SET payload=b.payload||jsonb_build_object(
  'status','Validated','needs_review',false,
  'engineering_released_by',v_actor::text,'engineering_released_at',now()::text,
  'engineering_review_note',btrim(p_note),'engineering_review_mo',p_mo::text,
  'engineering_review_revision',v_revision
 ),updated_at=now()
 WHERE b.company_id=p_company AND b.kind='bom'
 AND b.record_id=ANY(v_seen)
 AND (coalesce(b.payload->>'status','')<>'Validated'
   OR coalesce((b.payload->>'needs_review')::boolean,false));
 GET DIAGNOSTICS v_released=ROW_COUNT;
 RETURN jsonb_build_object('product',v_code,'revision',v_revision,
  'reviewed_lines',v_count,'released_lines',v_released,'message','Engineering BOM released. The MO can now be reviewed for production approval.');
END
$body$;
REVOKE ALL ON FUNCTION public.gr_mfg_release_bom(text,uuid,jsonb,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gr_mfg_release_bom(text,uuid,jsonb,text,boolean) TO authenticated;
COMMIT;
