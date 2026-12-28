-- V30: radical consolidation of related domains, single-tenant (no bank catalog).
-- Requires PostgreSQL 15+ (typed FK SET NULL column-list support).
-- V1-V29 remain immutable. Stop all writers; test on restored DB before use.
SET search_path TO data_ai,pg_catalog;
DO $$ BEGIN
    IF current_setting('server_version_num')::int < 150000 THEN
        RAISE EXCEPTION 'V30 requires PostgreSQL 15 or newer';
    END IF;
END $$;

-- Locks include every physical table because typed references may cross domains.
DO $$ DECLARE x record; BEGIN
 FOR x IN SELECT tablename FROM pg_tables WHERE schemaname='data_ai' AND tablename<>'flyway_schema_history' ORDER BY tablename LOOP
   EXECUTE format('LOCK TABLE data_ai.%I IN ACCESS EXCLUSIVE MODE',x.tablename);
 END LOOP;
END $$;

-- Retire BANK as a human role, not the legacy scope bytes used in signed
-- integration contracts or persisted hash-chain snapshots.
INSERT INTO staff_role_assignment_history(id,staff_user_id,role_id,action,
    changed_by_external_id,reason,historical_role_code)
SELECT gen_random_uuid(),l.staff_user_id,r.id,'REVOKED','flyway-v30',
    'Bank role retired; admin must assign an explicit remaining human role','BANK'
FROM staff_user_roles l JOIN access_roles r ON r.id=l.role_id WHERE r.role_code='BANK';
DELETE FROM staff_user_roles l USING access_roles r WHERE l.role_id=r.id AND r.role_code='BANK';
DELETE FROM role_permissions p USING access_roles r WHERE p.role_id=r.id AND r.role_code='BANK';
DELETE FROM access_roles WHERE role_code='BANK';
ALTER TABLE access_roles DROP CONSTRAINT ck_v29_human_role;
ALTER TABLE access_roles ADD CONSTRAINT ck_v30_human_role CHECK(role_code IN ('SYSTEM_ADMIN','MAKER','CHECKER'));

-- Preserve old bank catalogue and assignment references as audit history,
-- then remove the active entity/table/UUID foreign keys. Never rewrite old hashes.
INSERT INTO management_audit_logs(id,bank_id,actor_external_id,action,target_type,target_id,before_data)
SELECT gen_random_uuid(),b.id,'flyway-v30','BANK_CATALOG_RETIRED','bank',b.id::text,to_jsonb(b)
FROM bank_organizations b;
INSERT INTO management_audit_logs(id,bank_id,actor_external_id,action,target_type,target_id,before_data)
SELECT gen_random_uuid(),bank_organization_id,'flyway-v30','BANK_SCOPE_RETIRED','case',id::text,
       jsonb_build_object('bank_organization_id',bank_organization_id,'legacy_scope',bank_id)
FROM cases WHERE bank_organization_id IS NOT NULL;
INSERT INTO management_audit_logs(id,bank_id,actor_external_id,action,target_type,target_id,before_data)
SELECT gen_random_uuid(),bank_id,'flyway-v30','BANK_SCOPE_RETIRED','customer',id::text,
       jsonb_build_object('bank_id',bank_id) FROM customer_profiles WHERE bank_id IS NOT NULL;
INSERT INTO management_audit_logs(id,bank_id,actor_external_id,action,target_type,target_id,before_data)
SELECT gen_random_uuid(),bank_id,'flyway-v30','BANK_SCOPE_RETIRED','staff_user',id::text,
       jsonb_build_object('bank_id',bank_id) FROM staff_users WHERE bank_id IS NOT NULL;
DROP TRIGGER trg_linked_case_bank_v28 ON cases;
DROP FUNCTION enforce_linked_case_bank_v28();
ALTER TABLE cases DROP COLUMN bank_organization_id;
ALTER TABLE customer_profiles DROP COLUMN bank_id;
ALTER TABLE staff_users DROP COLUMN bank_id;
-- Remaining references to the retired table are historical audit UUIDs.
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT c.conname,cl.relname FROM pg_constraint c JOIN pg_class cl ON cl.oid=c.conrelid
 WHERE c.contype='f' AND c.confrelid='data_ai.bank_organizations'::regclass
 LOOP
   IF f.relname <> 'case_audit_entries' THEN
     RAISE EXCEPTION 'Unreviewed reference to retired bank catalogue: %.%',f.relname,f.conname;
   END IF;
   EXECUTE format('ALTER TABLE data_ai.%I DROP CONSTRAINT %I',f.relname,f.conname);
 END LOOP;
END $$;
DROP TABLE bank_organizations;
ALTER TABLE cases ALTER COLUMN bank_id SET DEFAULT 'UNIT';
COMMENT ON COLUMN cases.bank_id IS 'Legacy external integration scope tag, not a bank record or tenant foreign key. New cases use UNIT. Historical values are retained for immutable hashes.';

-- Registry of the 42 source tables and their seven compact physical domains.
CREATE TEMP TABLE v30_sources(source_name text PRIMARY KEY,target_name text NOT NULL) ON COMMIT DROP;
INSERT INTO v30_sources VALUES
 ('customer_profiles','customer_records'),('customer_addresses','customer_records'),('customer_employments','customer_records'),
 ('form_definitions','configuration_records'),('form_field_definitions','configuration_records'),
 ('source_inventory','configuration_records'),('field_mapping_registry','configuration_records'),('permissions','configuration_records'),
 ('processing_results','processing_records'),('pipeline_runs','processing_records'),('data_quality_issues','processing_records'),
 ('ocr_field_corrections','processing_records'),('document_security_events','processing_records'),
 ('document_replacements','processing_records'),('export_jobs','processing_records'),
 ('payroll_evidence','evidence_records'),('income_ledger_months','evidence_records'),('earning_match_candidates','evidence_records'),
 ('evidence_manifest_entries','evidence_records'),('transaction_duplicate_candidates','evidence_records'),
 ('evidence_reconciliation_runs','evidence_records'),('evidence_review_decisions','evidence_records'),
 ('case_analysis_versions','governance_records'),('case_governance_events','governance_records'),
 ('case_override_requests','governance_records'),('case_override_events','governance_records'),('case_override_application_receipts','governance_records'),
 ('loan_applications','workflow_records'),('case_workflow_bindings','workflow_records'),
 ('workflow_outbox_events','workflow_records'),('workflow_inbox_events','workflow_records'),
 ('case_evidence_requests','workflow_records'),('case_resubmissions','workflow_records'),
 ('case_workflow_reopens','workflow_records'),('case_workflow_release_gates','workflow_records'),
 ('case_workflow_export_packages','workflow_records'),
 ('case_input_declaration_revisions','ai_handoff_records'),('case_input_declaration_evidence_links','ai_handoff_records'),
 ('case_input_review_decisions','ai_handoff_records'),('case_financial_input_bundles','ai_handoff_records'),
 ('case_proposed_schedule_references','ai_handoff_records'),('case_business_engine_receipts','ai_handoff_records');

CREATE TEMP TABLE v30_cols(
 source_name text, target_name text, n int, original text, mapped text,
 typ text, required boolean, default_sql text,
 PRIMARY KEY(source_name,original)
) ON COMMIT DROP;
CREATE TEMP TABLE v30_acl(
 source_name text,grantee text,privilege text,grantable boolean
) ON COMMIT DROP;
CREATE TEMP TABLE v30_fks(
 child text,parent text,cname text,child_cols text[],parent_cols text[],
 deltype "char",updtype "char",matchtype "char",validated boolean,
 deferrable_flag boolean,deferred_flag boolean
) ON COMMIT DROP;
CREATE TEMP TABLE v30_triggers(
 source_name text,target_name text,tname text,tgtype int,enabled "char",
 is_constraint boolean,deferrable_flag boolean,deferred_flag boolean,
 update_cols text[],function_body text
) ON COMMIT DROP;
CREATE TEMP TABLE v30_checks(target_name text,check_name text,expression_sql text,validated boolean) ON COMMIT DROP;
CREATE TEMP TABLE v30_markers(target_name text,marker text,source_name text,expected text,
 PRIMARY KEY(target_name,marker)) ON COMMIT DROP;

-- Snapshot all affected FK edges, including incoming references from retained
-- tables (V29 history/audit, cases, transactions, staff role permissions).
DO $$ DECLARE x record; BEGIN
 IF EXISTS (
  SELECT 1 FROM pg_constraint c JOIN pg_class a ON a.oid=c.conrelid
   JOIN pg_class b ON b.oid=c.confrelid
   WHERE c.contype='f' AND (a.relname IN (SELECT source_name FROM v30_sources)
     OR b.relname IN (SELECT source_name FROM v30_sources))
   AND (a.relnamespace<>'data_ai'::regnamespace OR b.relnamespace<>'data_ai'::regnamespace)
 ) THEN RAISE EXCEPTION 'Unreviewed external-schema FK; coordinate Backend migration first'; END IF;
 INSERT INTO v30_fks
 SELECT a.relname,b.relname,c.conname,
   ARRAY(SELECT p.attname::text FROM unnest(c.conkey) WITH ORDINALITY u(n,i)
           JOIN pg_attribute p ON p.attrelid=a.oid AND p.attnum=u.n ORDER BY u.i),
   ARRAY(SELECT p.attname::text FROM unnest(c.confkey) WITH ORDINALITY u(n,i)
           JOIN pg_attribute p ON p.attrelid=b.oid AND p.attnum=u.n ORDER BY u.i),
   c.confdeltype,c.confupdtype,c.confmatchtype,c.convalidated,c.condeferrable,c.condeferred
 FROM pg_constraint c JOIN pg_class a ON a.oid=c.conrelid JOIN pg_class b ON b.oid=c.confrelid
 WHERE c.contype='f' AND a.relnamespace='data_ai'::regnamespace AND b.relnamespace='data_ai'::regnamespace
 AND (a.relname IN (SELECT source_name FROM v30_sources) OR b.relname IN (SELECT source_name FROM v30_sources));
 IF EXISTS(SELECT 1 FROM v30_fks WHERE matchtype<>'s' OR updtype NOT IN ('a','r') OR deltype NOT IN ('a','r','c','n','d')) THEN
   RAISE EXCEPTION 'Unsupported custom FK action/match in V30; review before proceeding';
 END IF;
 -- Capture rather than discard guards. Original SQL bodies read old names,
 -- which are reconstructed as typed projections after copy.
 IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class cl ON cl.oid=t.tgrelid
     JOIN v30_sources s ON s.source_name=cl.relname WHERE cl.relnamespace='data_ai'::regnamespace
     AND NOT t.tgisinternal AND ((t.tgtype&1)=0 OR t.tgqual IS NOT NULL OR t.tgnargs<>0
          OR (t.tgtype&64)<>0 OR (t.tgtype&32)<>0)) THEN
   RAISE EXCEPTION 'Unreviewed custom non-row/conditional/argument trigger on source table';
 END IF;
 INSERT INTO v30_triggers
 SELECT s.source_name,s.target_name,t.tgname,t.tgtype,t.tgenabled,t.tgconstraint<>0,
        t.tgdeferrable,t.tginitdeferred,
        ARRAY(SELECT a.attname::text FROM unnest(t.tgattr::smallint[]) u(n)
            JOIN pg_attribute a ON a.attrelid=t.tgrelid AND a.attnum=u.n),
        p.prosrc
 FROM pg_trigger t JOIN pg_class cl ON cl.oid=t.tgrelid
 JOIN v30_sources s ON s.source_name=cl.relname JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE cl.relnamespace='data_ai'::regnamespace AND NOT t.tgisinternal;
 IF EXISTS(SELECT 1 FROM v30_triggers WHERE function_body ~* '\mTG_RELID\M|\mTG_ARGV\M|\mTG_NARGS\M') THEN
   RAISE EXCEPTION 'Trigger requires physical relation/arguments: explicit review required';
 END IF;
 FOR x IN SELECT * FROM v30_fks LOOP
   EXECUTE format('ALTER TABLE data_ai.%I DROP CONSTRAINT %I',x.child,x.cname);
 END LOOP;
END $$;

-- Mapped expression only replaces identifiers whose SQL types conflict.
-- The original qualified queries inside trigger bodies remain untouched.
CREATE FUNCTION v30_map_expr(src text,expr text) RETURNS text
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai,pg_temp AS $$
DECLARE m record;
BEGIN
 FOR m IN SELECT * FROM pg_temp.v30_cols WHERE source_name=src AND original<>mapped LOOP
   expr:=regexp_replace(expr,'\m'||m.original||'\M',m.mapped,'g');
 END LOOP;
 RETURN expr;
END $$;

-- Build each group. Same-name/same-type columns share storage; conflicting
-- fields receive a deterministic suffix (e.g. differently typed statuses).
DO $make$
DECLARE g record; s record; c record; k record; ix record; m text; cols text; dst text;
        projection text; req text; unused text; keys text; pred text; name text;
        n bigint; copied bigint; expected bigint; actual bigint;
BEGIN
 FOR g IN SELECT target_name,string_agg(quote_literal(source_name),',' ORDER BY source_name) AS kinds
          FROM v30_sources GROUP BY target_name ORDER BY target_name LOOP
  EXECUTE format('CREATE TABLE data_ai.%I(id uuid PRIMARY KEY,record_type text NOT NULL CHECK(record_type IN (%s)))',g.target_name,g.kinds);
  expected:=0;
  FOR s IN SELECT source_name FROM v30_sources WHERE target_name=g.target_name ORDER BY source_name LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=format('data_ai.%I',s.source_name)::regclass AND relkind='r')
       OR EXISTS(SELECT 1 FROM pg_class WHERE oid=format('data_ai.%I',s.source_name)::regclass AND (relrowsecurity OR relforcerowsecurity))
       OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=format('data_ai.%I',s.source_name)::regclass AND (attacl IS NOT NULL OR attgenerated<>'' OR attidentity<>''))
       THEN RAISE EXCEPTION 'Unsupported custom relation, RLS, column ACL or generated field on %',s.source_name; END IF;
    IF NOT EXISTS(SELECT 1 FROM pg_constraint q JOIN pg_attribute a ON a.attrelid=q.conrelid AND a.attnum=q.conkey[1]
        WHERE q.conrelid=format('data_ai.%I',s.source_name)::regclass AND q.contype='p'
        AND cardinality(q.conkey)=1 AND a.attname='id' AND a.atttypid='uuid'::regtype)
       THEN RAISE EXCEPTION 'V30 expected UUID id primary key: %',s.source_name; END IF;
    INSERT INTO v30_acl SELECT s.source_name,
        CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END,
        a.privilege_type,a.is_grantable
      FROM pg_class r CROSS JOIN LATERAL aclexplode(COALESCE(r.relacl,acldefault('r',r.relowner))) a
      WHERE r.oid=format('data_ai.%I',s.source_name)::regclass
      AND a.grantee<>(SELECT oid FROM pg_roles WHERE rolname=current_user)
      AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE');
    FOR c IN SELECT a.attnum,a.attname::text AS col,format_type(a.atttypid,a.atttypmod) AS typ,
            a.attnotnull,pg_get_expr(d.adbin,d.adrelid) AS def
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON (d.adrelid,d.adnum)=(a.attrelid,a.attnum)
        WHERE a.attrelid=format('data_ai.%I',s.source_name)::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum LOOP
      IF c.col='record_type' OR c.col LIKE 'v30\_%' ESCAPE '\' THEN RAISE EXCEPTION 'Reserved column %.%',s.source_name,c.col; END IF;
      m:=c.col;
      IF EXISTS(SELECT 1 FROM v30_cols v WHERE v.target_name=g.target_name AND v.mapped=m AND v.typ<>c.typ) THEN
        m:=left(c.col,40)||'_'||substr(md5(s.source_name),1,10);
      END IF;
      IF m<>'id' AND NOT EXISTS(SELECT 1 FROM v30_cols v WHERE v.target_name=g.target_name AND v.mapped=m) THEN
        EXECUTE format('ALTER TABLE data_ai.%I ADD COLUMN %I %s',g.target_name,m,c.typ);
      END IF;
      INSERT INTO v30_cols VALUES(s.source_name,g.target_name,c.attnum,c.col,m,c.typ,c.attnotnull,c.def);
    END LOOP;
    SELECT string_agg(quote_ident(original),',' ORDER BY v.n),string_agg(quote_ident(mapped),',' ORDER BY v.n)
      INTO cols,dst FROM v30_cols v WHERE v.source_name=s.source_name;
    EXECUTE format('SELECT count(*) FROM data_ai.%I',s.source_name) INTO n;
    EXECUTE format('INSERT INTO data_ai.%I(record_type,%s) SELECT %L,%s FROM data_ai.%I',g.target_name,dst,s.source_name,cols,s.source_name);
    GET DIAGNOSTICS copied=ROW_COUNT;
    IF copied<>n THEN RAISE EXCEPTION 'V30 copy count mismatch: %',s.source_name; END IF;
    expected:=expected+n;
  END LOOP;

  FOR s IN SELECT source_name FROM v30_sources WHERE target_name=g.target_name ORDER BY source_name LOOP
    SELECT string_agg(quote_ident(original),',' ORDER BY v.n),
      string_agg(format('%I AS %I',mapped,original),',' ORDER BY v.n)
      INTO cols,projection FROM v30_cols v WHERE v.source_name=s.source_name;
    EXECUTE format('SELECT count(*) FROM ((SELECT %s FROM data_ai.%I EXCEPT ALL SELECT %s FROM data_ai.%I WHERE record_type=%L) UNION ALL (SELECT %s FROM data_ai.%I WHERE record_type=%L EXCEPT ALL SELECT %s FROM data_ai.%I)) q',
      cols,s.source_name,projection,g.target_name,s.source_name,projection,g.target_name,s.source_name,cols,s.source_name) INTO actual;
    IF actual<>0 THEN RAISE EXCEPTION 'V30 copy changed existing rows: %',s.source_name; END IF;
    SELECT string_agg(format('%I IS NOT NULL',mapped),' AND ' ORDER BY v.n) INTO req FROM v30_cols v
      WHERE v.source_name=s.source_name AND required AND original<>'id';
    IF req IS NOT NULL THEN EXECUTE format('ALTER TABLE data_ai.%I ADD CHECK(record_type<>%L OR (%s))',g.target_name,s.source_name,req); END IF;
    SELECT string_agg(format('%I IS NULL',q.mapped),' AND ' ORDER BY q.mapped) INTO unused FROM (
      SELECT DISTINCT v.mapped FROM v30_cols v WHERE v.target_name=g.target_name AND v.mapped NOT IN
      (SELECT z.mapped FROM v30_cols z WHERE z.source_name=s.source_name)) q;
    IF unused IS NOT NULL THEN EXECUTE format('ALTER TABLE data_ai.%I ADD CHECK(record_type<>%L OR (%s))',g.target_name,s.source_name,unused); END IF;

    FOR k IN SELECT q.* FROM pg_constraint q WHERE q.conrelid=format('data_ai.%I',s.source_name)::regclass ORDER BY q.oid LOOP
      IF k.contype='c' THEN
        name:='v30_ck_'||substr(md5(s.source_name||k.conname),1,24);
        INSERT INTO v30_checks VALUES (g.target_name,name,
            format('record_type<>%L OR (%s)',s.source_name,v30_map_expr(s.source_name,pg_get_expr(k.conbin,k.conrelid))),
            k.convalidated);
      ELSIF k.contype NOT IN ('p','u','n') THEN
        RAISE EXCEPTION 'Unsupported constraint % on %',k.conname,s.source_name;
      END IF;
    END LOOP;

    FOR ix IN SELECT i.*,cl.relname AS label,am.amname FROM pg_index i JOIN pg_class cl ON cl.oid=i.indexrelid
      JOIN pg_am am ON am.oid=cl.relam WHERE i.indrelid=format('data_ai.%I',s.source_name)::regclass AND NOT i.indisprimary AND i.indisvalid LOOP
      IF ix.amname<>'btree' OR ix.indnatts<>ix.indnkeyatts THEN RAISE EXCEPTION 'Unreviewed non-btree/include index %',ix.label; END IF;
      SELECT string_agg(v30_map_expr(s.source_name,pg_get_indexdef(ix.indexrelid,i,true)),',' ORDER BY i)
        INTO keys FROM generate_series(1,ix.indnkeyatts) i;
      pred:=pg_get_expr(ix.indpred,ix.indrelid);
      EXECUTE format('CREATE %s INDEX %I ON data_ai.%I (%s)%s WHERE record_type=%L%s',
        CASE WHEN ix.indisunique THEN 'UNIQUE' ELSE '' END,
        'v30_ix_'||substr(md5(s.source_name||ix.label),1,24),g.target_name,keys,
        CASE WHEN ix.indnullsnotdistinct THEN ' NULLS NOT DISTINCT' ELSE '' END,s.source_name,
        CASE WHEN pred IS NULL THEN '' ELSE ' AND ('||v30_map_expr(s.source_name,pred)||')' END);
    END LOOP;
  END LOOP;
  EXECUTE format('SELECT count(*) FROM data_ai.%I',g.target_name) INTO actual;
  IF actual<>expected THEN RAISE EXCEPTION 'V30 target row count mismatch: %',g.target_name; END IF;
  EXECUTE format('CREATE INDEX ON data_ai.%I(record_type)',g.target_name);
 END LOOP;
END $make$;

-- Recreate every affected FK natively, including type discriminator so a
-- reference to an evidence revision cannot accidentally point to another
-- record kind in the same physical table. External tables have a constant
-- reference-kind column; source-kind markers are maintained by a BEFORE guard.
DO $refs$
DECLARE f record; child_target text; parent_target text; child_group boolean; parent_group boolean;
        col text; target_col text; lc text; rc text; marker text; pmarker text; x int;
        keyname text; fkname text; del text; upd text; deferr text; clause text;
BEGIN
 FOR f IN SELECT * FROM v30_fks ORDER BY child,cname LOOP
  SELECT target_name INTO child_target FROM v30_sources WHERE source_name=f.child;
  child_group:=FOUND; IF NOT child_group THEN child_target:=f.child; END IF;
  SELECT target_name INTO parent_target FROM v30_sources WHERE source_name=f.parent;
  parent_group:=FOUND; IF NOT parent_group THEN parent_target:=f.parent; END IF;
  lc:=''; rc:='';
  FOR x IN 1..cardinality(f.child_cols) LOOP
    col:=f.child_cols[x]; target_col:=col;
    IF child_group THEN SELECT mapped INTO STRICT target_col FROM v30_cols WHERE source_name=f.child AND original=col; END IF;
    lc:=lc||CASE WHEN x=1 THEN '' ELSE ',' END||quote_ident(target_col);
    col:=f.parent_cols[x]; target_col:=col;
    IF parent_group THEN SELECT mapped INTO STRICT target_col FROM v30_cols WHERE source_name=f.parent AND original=col; END IF;
    rc:=rc||CASE WHEN x=1 THEN '' ELSE ',' END||quote_ident(target_col);
  END LOOP;
  IF parent_group THEN
    -- A unique referenced key from one source must NOT be imposed on other
    -- record kinds sharing its fields (e.g. several workflow events per case).
    pmarker:='v30_ref_'||substr(md5(f.parent),1,20);
    IF NOT EXISTS(SELECT 1 FROM v30_markers WHERE v30_markers.target_name=parent_target AND v30_markers.marker=pmarker) THEN
      EXECUTE format('ALTER TABLE data_ai.%I ADD COLUMN %I text',parent_target,pmarker);
      EXECUTE format('UPDATE data_ai.%I SET %I=%L WHERE record_type=%L',parent_target,pmarker,f.parent,f.parent);
      EXECUTE format('ALTER TABLE data_ai.%I ADD CHECK(CASE WHEN record_type=%L THEN %I IS NOT DISTINCT FROM %L ELSE %I IS NULL END)',
         parent_target,f.parent,pmarker,f.parent,pmarker);
      INSERT INTO v30_markers VALUES(parent_target,pmarker,f.parent,f.parent);
    END IF;
  ELSE
    pmarker:='v30_ref_kind';
    -- Retained root: all rows belong to the same source kind.
    IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=format('data_ai.%I',parent_target)::regclass AND attname=pmarker AND NOT attisdropped) THEN
      EXECUTE format('ALTER TABLE data_ai.%I ADD COLUMN %I text NOT NULL DEFAULT %L CHECK(%I=%L)',parent_target,pmarker,f.parent,pmarker,f.parent);
    END IF;
  END IF;
  keyname:='v30_ref_'||substr(md5(parent_target||pmarker||rc),1,24);
  EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS %I ON data_ai.%I(%I,%s)',keyname,parent_target,pmarker,rc);

  marker:='v30_fk_'||substr(md5(f.child||':'||f.cname||':'||f.parent),1,20);
  IF child_group THEN
    EXECUTE format('ALTER TABLE data_ai.%I ADD COLUMN %I text',child_target,marker);
    EXECUTE format('UPDATE data_ai.%I SET %I=%L WHERE record_type=%L',child_target,marker,f.parent,f.child);
    EXECUTE format('ALTER TABLE data_ai.%I ADD CHECK(CASE WHEN record_type=%L THEN %I IS NOT DISTINCT FROM %L ELSE %I IS NULL END)',
        child_target,f.child,marker,f.parent,marker);
    INSERT INTO v30_markers VALUES(child_target,marker,f.child,f.parent);
  ELSE
    EXECUTE format('ALTER TABLE data_ai.%I ADD COLUMN %I text NOT NULL DEFAULT %L CHECK(%I=%L)',child_target,marker,f.parent,marker,f.parent);
  END IF;
  del:=CASE f.deltype WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT' WHEN 'c' THEN 'CASCADE'
       WHEN 'n' THEN 'SET NULL ('||lc||')' WHEN 'd' THEN 'SET DEFAULT ('||lc||')' END;
  upd:=CASE f.updtype WHEN 'a' THEN 'NO ACTION' ELSE 'RESTRICT' END;
  deferr:=CASE WHEN f.deferrable_flag THEN ' DEFERRABLE INITIALLY '||CASE WHEN f.deferred_flag THEN 'DEFERRED' ELSE 'IMMEDIATE' END ELSE '' END;
  fkname:='v30_fk_'||substr(md5(f.child||':'||f.cname||':'||f.parent),1,24);
  EXECUTE format('ALTER TABLE data_ai.%I ADD CONSTRAINT %I FOREIGN KEY(%I,%s) REFERENCES data_ai.%I(%I,%s) ON DELETE %s ON UPDATE %s%s%s',
    child_target,fkname,marker,lc,parent_target,pmarker,rc,del,upd,deferr,
    CASE WHEN f.validated THEN '' ELSE ' NOT VALID' END);
 END LOOP;
END $refs$;

-- Add original checks after discriminator-marker backfills; preserve NOT VALID
-- legacy states without revalidating unchanged historical source rows.
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT * FROM v30_checks LOOP
   EXECUTE format('ALTER TABLE data_ai.%I ADD CONSTRAINT %I CHECK(%s)%s',
       c.target_name,c.check_name,c.expression_sql,CASE WHEN c.validated THEN '' ELSE ' NOT VALID' END);
 END LOOP;
END $$;

-- All copied rows and references were validated. Remove original physical
-- sources without CASCADE and reconstruct the exact logical columns as views.
DO $views$
DECLARE s record; c record; g record; projection text; dst text; vals text; fn text; body text;
BEGIN
 FOR s IN SELECT * FROM v30_sources ORDER BY source_name LOOP
   EXECUTE format('DROP TABLE data_ai.%I',s.source_name);
 END LOOP;
 FOR s IN SELECT * FROM v30_sources ORDER BY source_name LOOP
   SELECT string_agg(format('%I AS %I',mapped,original),',' ORDER BY n),
        string_agg(quote_ident(mapped),',' ORDER BY n),string_agg(format('NEW.%I',original),',' ORDER BY n)
   INTO projection,dst,vals FROM v30_cols WHERE source_name=s.source_name;
   EXECUTE format('CREATE VIEW data_ai.%I AS SELECT %s FROM data_ai.%I WHERE record_type=%L',s.source_name,projection,s.target_name,s.source_name);
   FOR c IN SELECT * FROM v30_cols WHERE source_name=s.source_name AND default_sql IS NOT NULL LOOP
     EXECUTE format('ALTER VIEW data_ai.%I ALTER COLUMN %I SET DEFAULT %s',s.source_name,c.original,c.default_sql);
   END LOOP;
   fn:='v30_insert_'||s.source_name;
   -- Simple projections are automatically updatable for UPDATE/DELETE.
   -- Explicit INSERT routing supplies the discriminator, preserves defaults.
   EXECUTE format('CREATE FUNCTION data_ai.%I() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,data_ai AS $body$ BEGIN INSERT INTO data_ai.%I(record_type,%s) VALUES(%L,%s) RETURNING %s INTO %s; RETURN NEW; END; $body$',
        fn,s.target_name,dst,s.source_name,vals,dst,vals);
   EXECUTE format('CREATE TRIGGER v30_insert INSTEAD OF INSERT ON data_ai.%I FOR EACH ROW EXECUTE FUNCTION data_ai.%I()',s.source_name,fn);
   EXECUTE format('REVOKE ALL ON FUNCTION data_ai.%I() FROM PUBLIC',fn);
   FOR c IN SELECT * FROM v30_acl WHERE source_name=s.source_name LOOP
     EXECUTE format('GRANT %s ON data_ai.%I TO %s%s',c.privilege,s.source_name,c.grantee,
       CASE WHEN c.grantable AND c.grantee<>'PUBLIC' THEN ' WITH GRANT OPTION' ELSE '' END);
   END LOOP;
 END LOOP;

 FOR g IN SELECT DISTINCT target_name FROM v30_sources LOOP
   SELECT string_agg(format('NEW.%I:=CASE WHEN NEW.record_type=%L THEN %L ELSE NULL END;',marker,source_name,expected),E'\n' ORDER BY marker)
     INTO body FROM v30_markers WHERE target_name=g.target_name;
   fn:='v30_mark_'||g.target_name;
   EXECUTE format('CREATE FUNCTION data_ai.%I() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $body$ BEGIN IF TG_OP=''UPDATE'' AND OLD.record_type IS DISTINCT FROM NEW.record_type THEN RAISE EXCEPTION ''record kind is immutable'' USING ERRCODE=''23514''; END IF; %s RETURN NEW; END; $body$',
       fn,COALESCE(body,''));
   EXECUTE format('CREATE TRIGGER a00_v30_mark BEFORE INSERT OR UPDATE ON data_ai.%I FOR EACH ROW EXECUTE FUNCTION data_ai.%I()',g.target_name,fn);
   EXECUTE format('CREATE TRIGGER v30_no_truncate BEFORE TRUNCATE ON data_ai.%I FOR EACH STATEMENT EXECUTE FUNCTION data_ai.reject_append_only_mutation()',g.target_name);
 END LOOP;
END $views$;

-- Clone original user triggers per kind. Preserve operation, timing, column
-- filter, deferrability and original execution order. Use the logical row
-- projection for V29's before/after history; table-specific TG_TABLE_NAME
-- guards still see the correct logical source. All FK triggers are native.
DO $guards$
DECLARE t record; c record; f text; body text; nproj text; oproj text; op text; ops text[];
        timing text; condition text; ddl text; update_fields text; trig text; ordinal int; deferr text;
BEGIN
 FOR t IN SELECT * FROM v30_triggers ORDER BY source_name,tname LOOP
   body:=t.function_body;
   -- Replace complete original-row JSON conversions before identifier mapping.
   SELECT string_agg(format('%L,NEW.%I',original,mapped),',' ORDER BY n),
          string_agg(format('%L,OLD.%I',original,mapped),',' ORDER BY n)
     INTO nproj,oproj FROM v30_cols WHERE source_name=t.source_name;
   body:=regexp_replace(body,'to_jsonb\s*\(\s*NEW\s*\)','jsonb_build_object('||nproj||')','gi');
   body:=regexp_replace(body,'to_jsonb\s*\(\s*OLD\s*\)','jsonb_build_object('||oproj||')','gi');
   -- Projected fields above are already mapped; any unchanged names remain safe.
   FOR c IN SELECT * FROM v30_cols WHERE source_name=t.source_name AND original<>mapped LOOP
     body:=regexp_replace(body,'\m(NEW|OLD)\.'||c.original||'\M','\1.'||c.mapped,'gi');
   END LOOP;
   body:=regexp_replace(body,'\mTG_TABLE_NAME\M',quote_literal(t.source_name),'gi');
   f:='v30_guard_'||substr(md5(t.source_name||t.tname),1,26);
   EXECUTE format('CREATE FUNCTION data_ai.%I() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS %L',f,body);
   ops:=ARRAY[]::text[];
   IF (t.tgtype&4)<>0 THEN ops:=array_append(ops,'INSERT'); END IF;
   IF (t.tgtype&16)<>0 THEN ops:=array_append(ops,'UPDATE'); END IF;
   IF (t.tgtype&8)<>0 THEN ops:=array_append(ops,'DELETE'); END IF;
   timing:=CASE WHEN (t.tgtype&2)<>0 THEN 'BEFORE' ELSE 'AFTER' END;
   SELECT count(*) INTO ordinal FROM v30_triggers x WHERE x.source_name=t.source_name AND x.tname<=t.tname;
   FOREACH op IN ARRAY ops LOOP
     condition:=CASE WHEN op='DELETE' THEN format('OLD.record_type=%L',t.source_name) ELSE format('NEW.record_type=%L',t.source_name) END;
     trig:='v30_'||lpad(ordinal::text,3,'0')||'_'||substr(md5(t.source_name||t.tname||op),1,22);
     update_fields:='';
     IF op='UPDATE' AND cardinality(t.update_cols)>0 THEN
       SELECT ' OF '||string_agg(quote_ident(mapped),',' ORDER BY n)
         INTO update_fields FROM v30_cols WHERE source_name=t.source_name AND original=ANY(t.update_cols);
     END IF;
     deferr:=CASE WHEN t.deferrable_flag THEN ' DEFERRABLE INITIALLY '||CASE WHEN t.deferred_flag THEN 'DEFERRED' ELSE 'IMMEDIATE' END ELSE '' END;
     ddl:=format('CREATE %sTRIGGER %I %s %s%s ON data_ai.%I%s FOR EACH ROW WHEN (%s) EXECUTE FUNCTION data_ai.%I()',
       CASE WHEN t.is_constraint THEN 'CONSTRAINT ' ELSE '' END,trig,timing,op,COALESCE(update_fields,''),
       t.target_name,deferr,condition,f);
     EXECUTE ddl;
     IF t.enabled='D' THEN EXECUTE format('ALTER TABLE data_ai.%I DISABLE TRIGGER %I',t.target_name,trig);
     ELSIF t.enabled='A' THEN EXECUTE format('ALTER TABLE data_ai.%I ENABLE ALWAYS TRIGGER %I',t.target_name,trig);
     ELSIF t.enabled='R' THEN EXECUTE format('ALTER TABLE data_ai.%I ENABLE REPLICA TRIGGER %I',t.target_name,trig);
     END IF;
   END LOOP;
 END LOOP;
END $guards$;

CREATE FUNCTION v30_strip_technical(value jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT COALESCE(jsonb_object_agg(key,val),'{}'::jsonb)
 FROM jsonb_each(value) AS e(key,val) WHERE left(key,4)<>'v30_'
$$;
CREATE OR REPLACE FUNCTION v29_capture_version() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
DECLARE b jsonb; a jsonb; ref uuid; cid uuid; v integer; who text; prior jsonb;
BEGIN
  IF TG_OP<>'INSERT' THEN b:=v30_strip_technical(to_jsonb(OLD)); END IF;
  IF TG_OP<>'DELETE' THEN a:=v30_strip_technical(to_jsonb(NEW)); END IF;
  IF b IS NOT DISTINCT FROM a THEN RETURN NEW; END IF;
  ref:=COALESCE(a->>'id',b->>'id')::uuid;
  IF TG_TABLE_NAME='cases' THEN cid:=ref;
  ELSIF TG_TABLE_NAME IN ('loan_applications','customer_declarations') THEN cid:=COALESCE(a->>'case_id',b->>'case_id')::uuid;
  ELSE cid:=NULL; END IF;
  who:=COALESCE(NULLIF(current_setting('data_ai.actor_id',true),''),session_user::text);
  PERFORM pg_advisory_xact_lock(hashtextextended(TG_TABLE_NAME||':'||ref::text,2901));
  SELECT COALESCE(MAX(version_no),0)+1 INTO v FROM case_history
    WHERE record_type='ENTITY_VERSION' AND subject_type=TG_TABLE_NAME AND subject_id=ref;
  INSERT INTO case_history(id,record_type,case_id,subject_type,subject_id,version_no,
    change_kind,before_data,after_data,recorded_by,recorded_at)
    VALUES(gen_random_uuid(),'ENTITY_VERSION',cid,TG_TABLE_NAME,ref,v,
      CASE TG_OP WHEN 'INSERT' THEN 'INITIAL' WHEN 'DELETE' THEN 'DELETE' ELSE 'UPDATE' END,
      b,a,who,clock_timestamp());
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP FUNCTION v30_map_expr(text,text);
-- Expected source schema physical count (excluding only any explicitly external
-- tables in other schemas). Don't silently accept a different model.
DO $$ DECLARE n integer; BEGIN
 SELECT count(*) INTO n FROM information_schema.tables WHERE table_schema='data_ai' AND table_type='BASE TABLE';
 IF n<>22 THEN RAISE EXCEPTION 'V30 expected 22 tables including Flyway, got %',n; END IF;
END $$;
