-- Apply an MO's explicitly selected draft vendor routing to the WOs generated
-- by its server-controlled approval transaction. Never consume stock here.
BEGIN;
DO $ddl$
DECLARE
  src text;
  oldtext text := $old$vendor:=coalesce(nullif(mat->>'preferred_vendor',''),nullif(mat->>'vendor',''),'In-house');$old$;
  newtext text := $new$vendor:=coalesce(nullif(btrim(m.payload->'work_routes'->>node.code),''),
   nullif(mat->>'preferred_vendor',''),nullif(mat->>'vendor',''),'In-house');
  IF lower(btrim(vendor))<>'in-house' AND NOT EXISTS(
   SELECT 1 FROM public.gr_ops_records allowed_vendor
   WHERE allowed_vendor.company_id=p_company AND allowed_vendor.kind='vendor'
    AND lower(btrim(allowed_vendor.payload->>'name'))=lower(btrim(vendor))
  ) THEN
   RAISE EXCEPTION 'Work Order vendor % for % is not mapped in the company Vendor Master',vendor,node.code;
  END IF;$new$;
BEGIN
 SELECT pg_get_functiondef('gr_mfg_private.create_workorders(text,uuid)'::regprocedure) INTO src;
 IF position(oldtext in src)=0 THEN
  IF position('Work Order vendor % for % is not mapped' in src)>0 THEN
    RAISE NOTICE 'MO vendor-route validation is already installed';
    RETURN;
  END IF;
  RAISE EXCEPTION 'Expected Work Order vendor assignment missing; migration not applied';
 END IF;
 EXECUTE replace(src,oldtext,newtext);
END
$ddl$;
COMMIT;