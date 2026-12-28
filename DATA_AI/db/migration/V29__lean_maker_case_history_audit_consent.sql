-- V29: transactional consolidation. Stop API/Backend writers and back up first.
-- Never edit V1-V28. No CASCADE drops. Legacy names become compatibility views
-- (no duplicate physical storage). The PostgreSQL owner should run Flyway.
SET search_path TO data_ai, pg_catalog;

-- All participating tables are locked during copy, preventing lost concurrent writes.
LOCK TABLE applicant_submissions, audit_events, customer_declaration_revisions,
  management_audit_logs, case_audit_entries, staff_role_assignment_history,
  consent_events, case_scope_consent_attestations, customer_household_profiles,
  customer_expense_declarations, customer_liability_declarations, customer_salary_accounts,
  staff_users, staff_user_roles, access_roles, role_permissions, bank_branches,
  cases, customer_profiles, loan_applications IN ACCESS EXCLUSIVE MODE;

-- Snapshotting must not preserve legacy plaintext customer names in new history.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM customer_profiles WHERE full_name NOT LIKE 'enc:v1:%')
    OR EXISTS(SELECT 1 FROM customer_salary_accounts WHERE account_holder_name IS NOT NULL
              AND account_holder_name NOT LIKE 'enc:v1:%') THEN
    RAISE EXCEPTION 'Run scripts.encrypt_customer_names against V28 before V29';
  END IF;
END $$;

-- Form schema version (1.1) is not a data revision. Preserve all old form
-- payloads, assign per-case revision numbers, then let physical history
-- allocate the next number under a case row lock.
ALTER TABLE applicant_submissions ADD COLUMN submission_version_no integer;
DO $$ DECLARE was_valid boolean; BEGIN
  SELECT convalidated INTO STRICT was_valid FROM pg_constraint
  WHERE conrelid='data_ai.applicant_submissions'::regclass AND conname='ck_submission_name_ciphertext_v28';
  -- Legacy unvalidated names stay byte-for-byte unchanged. Only version metadata changes.
  ALTER TABLE applicant_submissions DROP CONSTRAINT ck_submission_name_ciphertext_v28;
  ALTER TABLE applicant_submissions DISABLE TRIGGER USER;
  UPDATE applicant_submissions a SET submission_version_no=v.n FROM (
    SELECT id,row_number() OVER(PARTITION BY case_id,applicant_ref ORDER BY submitted_at,id)::integer AS n
    FROM applicant_submissions
  ) v WHERE a.id=v.id;
  ALTER TABLE applicant_submissions ENABLE TRIGGER USER;
  ALTER TABLE applicant_submissions ADD CONSTRAINT ck_submission_name_ciphertext_v28
    CHECK (NOT (form_data ? 'full_name') OR form_data->>'full_name' IS NULL
           OR form_data->>'full_name' LIKE 'enc:v1:%') NOT VALID;
  IF was_valid THEN ALTER TABLE applicant_submissions VALIDATE CONSTRAINT ck_submission_name_ciphertext_v28; END IF;
END $$;
ALTER TABLE applicant_submissions ALTER COLUMN submission_version_no SET NOT NULL;
ALTER TABLE applicant_submissions DROP CONSTRAINT uq_applicant_submission_version;
ALTER TABLE applicant_submissions ADD CONSTRAINT uq_v29_submission_revision
  UNIQUE(case_id,applicant_ref,submission_version_no);
ALTER TABLE applicant_submissions ADD CHECK(submission_version_no>0);

-- Preserve role labels at the time of the event, even after deleting obsolete
-- catalogue rows. Never grant a different role automatically to existing users.
ALTER TABLE staff_role_assignment_history ADD COLUMN historical_role_code VARCHAR(60);
ALTER TABLE staff_role_assignment_history DISABLE TRIGGER trg_role_history_no_mutation;
UPDATE staff_role_assignment_history h SET historical_role_code=r.role_code
FROM access_roles r WHERE r.id=h.role_id;
ALTER TABLE staff_role_assignment_history ENABLE TRIGGER trg_role_history_no_mutation;
ALTER TABLE staff_role_assignment_history ALTER COLUMN historical_role_code SET NOT NULL;
ALTER TABLE staff_role_assignment_history DROP CONSTRAINT staff_role_assignment_history_role_id_fkey;

-- Any old non-kept human/service role assignment is revoked, not upgraded.
INSERT INTO staff_role_assignment_history(id,staff_user_id,role_id,action,
    changed_by_external_id,reason,historical_role_code)
SELECT gen_random_uuid(),l.staff_user_id,r.id,'REVOKED','flyway-v29',
    'Retired role catalogue entry; reassign explicitly if needed',r.role_code
FROM staff_user_roles l JOIN access_roles r ON r.id=l.role_id
WHERE r.role_code NOT IN ('BANK','SYSTEM_ADMIN','MAKER','CHECKER');
DELETE FROM staff_user_roles l USING access_roles r
WHERE l.role_id=r.id AND r.role_code NOT IN ('BANK','SYSTEM_ADMIN','MAKER','CHECKER');
DELETE FROM role_permissions p USING access_roles r
WHERE p.role_id=r.id AND r.role_code NOT IN ('BANK','SYSTEM_ADMIN','MAKER','CHECKER');
DELETE FROM access_roles WHERE role_code NOT IN ('BANK','SYSTEM_ADMIN','MAKER','CHECKER');
INSERT INTO access_roles(id,role_code,role_name,description) VALUES
  ('a0000000-0000-4000-8000-000000000029','BANK','Bank reviewer','Read bank-scoped applications; decision belongs to Backend')
ON CONFLICT(role_code) DO NOTHING;
DELETE FROM role_permissions p USING access_roles r WHERE p.role_id=r.id AND r.role_code='BANK';
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM access_roles r CROSS JOIN permissions p
WHERE (r.role_code='BANK' AND p.permission_code IN ('CUSTOMER_VIEW','APPLICATION_VIEW'))
   OR (r.role_code='MAKER' AND p.permission_code IN ('CUSTOMER_UPDATE','DOCUMENT_UPLOAD','APPLICATION_VIEW','CUSTOMER_VIEW'))
ON CONFLICT DO NOTHING;
-- Retire conflicting retained human assignments; administrator explicitly
-- assigns one role after migration. Never choose a winning permission for them.
INSERT INTO staff_role_assignment_history(id,staff_user_id,role_id,action,changed_by_external_id,reason,historical_role_code)
SELECT gen_random_uuid(),l.staff_user_id,l.role_id,'REVOKED','flyway-v29',
       'Conflicting human role assignments require explicit reassignment',r.role_code
FROM staff_user_roles l JOIN access_roles r ON r.id=l.role_id
WHERE l.staff_user_id IN (SELECT staff_user_id FROM staff_user_roles GROUP BY staff_user_id HAVING count(*)>1);
DELETE FROM staff_user_roles WHERE staff_user_id IN
  (SELECT staff_user_id FROM staff_user_roles GROUP BY staff_user_id HAVING count(*)>1);
CREATE UNIQUE INDEX uq_v29_one_human_role ON staff_user_roles(staff_user_id);
ALTER TABLE access_roles ADD CONSTRAINT ck_v29_human_role
CHECK (role_code IN ('BANK','SYSTEM_ADMIN','MAKER','CHECKER'));

ALTER TABLE management_audit_logs ADD COLUMN actor_role VARCHAR(40);
ALTER TABLE form_definitions ALTER COLUMN audience SET DEFAULT 'MAKER';
UPDATE form_definitions SET audience='MAKER' WHERE is_active AND form_code='CUSTOMER_LOAN_APPLICATION';

-- Drop the branch model completely. Keep bank organization for tenant isolation.
-- Retain old branch assignments as a minimal historical audit event.
INSERT INTO management_audit_logs(id,bank_id,actor_external_id,action,target_type,target_id,before_data)
SELECT gen_random_uuid(),s.bank_id,'flyway-v29','BRANCH_ASSIGNMENT_RETIRED','staff_user',s.id::text,
       jsonb_build_object('branch_id',s.branch_id,'branch_code',b.branch_code)
FROM staff_users s JOIN bank_branches b ON b.id=s.branch_id;
-- staff_type duplicated role classification; preserve it as historical context.
INSERT INTO management_audit_logs(id,bank_id,actor_external_id,action,target_type,target_id,before_data)
SELECT gen_random_uuid(),s.bank_id,'flyway-v29','STAFF_TYPE_RETIRED','staff_user',s.id::text,
       jsonb_build_object('staff_type',s.staff_type) FROM staff_users s;
ALTER TABLE staff_users DROP COLUMN branch_id, DROP COLUMN staff_type;
DROP TABLE bank_branches;

-- Consolidator: construct a typed superset with an explicit record_type.
-- Same-name, same-type columns are shared; incompatible names receive an
-- origin prefix. Original IDs, rows, checks, foreign keys, unique indexes and
-- defaults are retained. Source views project only their own record type.
-- The helper is dropped at end. No physical legacy tables remain.
CREATE TEMP TABLE v29_columns(
  source_name text, ordinal int, source_column text, target_column text,
  sql_type text, is_required boolean, default_sql text, PRIMARY KEY(source_name,source_column)
) ON COMMIT DROP;

CREATE TEMP TABLE v29_acl(
  source_name text, grantee text, privilege text, grantable boolean
) ON COMMIT DROP;
CREATE FUNCTION v29_map_expression(p_source text,p_expr text) RETURNS text
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai,pg_temp AS $$
DECLARE m record;
BEGIN
  FOR m IN SELECT * FROM pg_temp.v29_columns
    WHERE source_name=p_source AND source_column<>target_column
  LOOP
    p_expr:=regexp_replace(p_expr,'\m'||m.source_column||'\M',m.target_column,'g');
  END LOOP;
  RETURN p_expr;
END $$;

CREATE FUNCTION v29_merge(p_target text,p_sources text[],p_append boolean)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,data_ai,pg_temp AS $$
DECLARE
  s text; c record; k record; ix record; col text; typ text; mapped text;
  source_cols text; target_cols text; projection text; new_values text; expr text;
  keys text; predicate text; n bigint; copied bigint; expected bigint:=0;
  view_name text; fn text; body_sql text; check_name text; fk_target text;
  nullable_cols text;
BEGIN
  TRUNCATE pg_temp.v29_columns,pg_temp.v29_acl;
  EXECUTE format('CREATE TABLE data_ai.%I (id uuid PRIMARY KEY, record_type text NOT NULL CONSTRAINT ck_v29_record_type CHECK(record_type IN (%s)))',
    p_target, (SELECT string_agg(quote_literal(x),',') FROM unnest(p_sources) x));
  FOR s IN SELECT unnest(p_sources) LOOP
    IF EXISTS(SELECT 1 FROM pg_class WHERE oid=format('data_ai.%I',s)::regclass
        AND (relrowsecurity OR relforcerowsecurity))
       OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=format('data_ai.%I',s)::regclass AND attacl IS NOT NULL) THEN
      RAISE EXCEPTION 'Custom RLS or column grants on %. Review permissions before consolidation.',s;
    END IF;
    INSERT INTO pg_temp.v29_acl
      SELECT s,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END,
             a.privilege_type,a.is_grantable
      FROM pg_class r CROSS JOIN LATERAL aclexplode(COALESCE(r.relacl,acldefault('r',r.relowner))) a
      WHERE r.oid=format('data_ai.%I',s)::regclass AND a.grantee<>(SELECT oid FROM pg_roles WHERE rolname=current_user)
        AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE');
    FOR c IN
      SELECT a.attnum,a.attname,format_type(a.atttypid,a.atttypmod) AS sql_type,a.attnotnull,
             pg_get_expr(d.adbin,d.adrelid) AS default_sql
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON (d.adrelid,d.adnum)=(a.attrelid,a.attnum)
      WHERE a.attrelid=format('data_ai.%I',s)::regclass AND a.attnum>0 AND NOT a.attisdropped
      ORDER BY a.attnum
    LOOP
      col:=c.attname; typ:=c.sql_type;
      IF col='record_type' THEN RAISE EXCEPTION 'Reserved column on %',s; END IF;
      mapped:=col;
      IF EXISTS (SELECT 1 FROM pg_temp.v29_columns WHERE target_column=col AND sql_type<>typ) THEN
        mapped:=s||'_'||col;
      END IF;
      IF mapped<>'id' AND NOT EXISTS(SELECT 1 FROM pg_temp.v29_columns WHERE target_column=mapped) THEN
        EXECUTE format('ALTER TABLE data_ai.%I ADD COLUMN %I %s',p_target,mapped,typ);
      END IF;
      INSERT INTO pg_temp.v29_columns VALUES(s,c.attnum,col,mapped,typ,c.attnotnull,c.default_sql);
    END LOOP;
    SELECT string_agg(quote_ident(source_column),',' ORDER BY ordinal),
           string_agg(quote_ident(target_column),',' ORDER BY ordinal)
    INTO source_cols,target_cols FROM pg_temp.v29_columns WHERE source_name=s;
    EXECUTE format('SELECT count(*) FROM data_ai.%I',s) INTO n;
    EXECUTE format('INSERT INTO data_ai.%I(record_type,%s) SELECT %L,%s FROM data_ai.%I',
      p_target,target_cols,s,source_cols,s);
    GET DIAGNOSTICS copied=ROW_COUNT;
    IF copied<>n THEN RAISE EXCEPTION 'copy row count mismatch for %',s; END IF;
    expected:=expected+n;
  END LOOP;

  -- Validate all copied records against the old columns before replacing sources.
  FOR s IN SELECT unnest(p_sources) LOOP
    SELECT string_agg(quote_ident(source_column),',' ORDER BY ordinal),
           string_agg(format('%I AS %I',target_column,source_column),',' ORDER BY ordinal)
      INTO source_cols,projection FROM pg_temp.v29_columns WHERE source_name=s;
    EXECUTE format('SELECT count(*) FROM ((SELECT %s FROM data_ai.%I EXCEPT ALL SELECT %s FROM data_ai.%I WHERE record_type=%L) UNION ALL (SELECT %s FROM data_ai.%I WHERE record_type=%L EXCEPT ALL SELECT %s FROM data_ai.%I)) q',
      source_cols,s,projection,p_target,s,projection,p_target,s,source_cols,s) INTO n;
    IF n<>0 THEN RAISE EXCEPTION 'loss/change during consolidation of %',s; END IF;

    -- Conditional NOT NULL requirements preserve each source row's schema.
    SELECT string_agg(format('%I IS NOT NULL',target_column),' AND ' ORDER BY ordinal)
      INTO nullable_cols FROM pg_temp.v29_columns WHERE source_name=s AND is_required AND source_column<>'id';
    IF nullable_cols IS NOT NULL THEN
      EXECUTE format('ALTER TABLE data_ai.%I ADD CHECK(record_type<>%L OR (%s))',p_target,s,nullable_cols);
    END IF;
    SELECT string_agg(format('%I IS NULL',q.target_column),' AND ' ORDER BY q.target_column)
      INTO nullable_cols FROM (
        SELECT DISTINCT target_column FROM pg_temp.v29_columns WHERE target_column NOT IN
        (SELECT target_column FROM pg_temp.v29_columns WHERE source_name=s)
      ) q;
    IF nullable_cols IS NOT NULL THEN
      EXECUTE format('ALTER TABLE data_ai.%I ADD CHECK(record_type<>%L OR (%s))',p_target,s,nullable_cols);
    END IF;
    FOR k IN SELECT * FROM pg_constraint WHERE conrelid=format('data_ai.%I',s)::regclass ORDER BY oid LOOP
      check_name:=k.conname;
      -- Keep name for V28's documented encryption validation script.
      IF k.contype='c' THEN
        expr:=v29_map_expression(s,pg_get_expr(k.conbin,k.conrelid));
        EXECUTE format('ALTER TABLE data_ai.%I ADD CONSTRAINT %I CHECK(record_type<>%L OR (%s))%s',
          p_target,check_name,s,expr,CASE WHEN k.convalidated THEN '' ELSE ' NOT VALID' END);
      ELSIF k.contype='f' THEN
        -- All FK columns are nullable outside their own row type. Shared
        -- columns have matching meaning (e.g. case_id); duplicate FKs are safe.
        SELECT string_agg(quote_ident(m.target_column),',' ORDER BY u.ord)
          INTO keys FROM unnest(k.conkey) WITH ORDINALITY u(attnum,ord)
          JOIN pg_temp.v29_columns m ON m.source_name=s AND m.ordinal=u.attnum;
        SELECT c.relname INTO fk_target FROM pg_class c WHERE c.oid=k.confrelid;
        expr:=substring(pg_get_constraintdef(k.oid) FROM 'REFERENCES.*');
        IF fk_target=s THEN
          -- Legacy revision parent remains same physical history. Restrict
          -- deletion through append-only policy; cross-type parent reject below.
          expr:=regexp_replace(expr,'REFERENCES ([a-z_]+\.)?'||s||'\s*\(','REFERENCES data_ai.'||p_target||'(');
        ELSIF fk_target=ANY(p_sources) THEN
          RAISE EXCEPTION 'Unexpected inter-source FK %; explicit design required',k.conname;
        END IF;
        EXECUTE format('ALTER TABLE data_ai.%I ADD CONSTRAINT %I FOREIGN KEY(%s) %s',
          p_target,check_name,keys,expr);
      ELSIF k.contype NOT IN ('p','u') THEN
        RAISE EXCEPTION 'Unsupported constraint % on %',k.conname,s;
      END IF;
    END LOOP;

    -- Preserve unique and search indexes, scoped by original record type.
    FOR ix IN SELECT i.*,cl.relname AS index_label FROM pg_index i JOIN pg_class cl ON cl.oid=i.indexrelid
      WHERE i.indrelid=format('data_ai.%I',s)::regclass AND NOT i.indisprimary AND i.indisvalid
    LOOP
      SELECT string_agg(v29_map_expression(s,pg_get_indexdef(ix.indexrelid,g,true)),',' ORDER BY g)
        INTO keys FROM generate_series(1,ix.indnkeyatts) g;
      predicate:=pg_get_expr(ix.indpred,ix.indrelid);
      EXECUTE format('CREATE %s INDEX %I ON data_ai.%I (%s) WHERE record_type=%L%s',
        CASE WHEN ix.indisunique THEN 'UNIQUE' ELSE '' END,
        'v29_'||substr(md5(s||ix.index_label),1,24),p_target,keys,s,
        CASE WHEN predicate IS NULL THEN '' ELSE ' AND ('||v29_map_expression(s,predicate)||')' END);
    END LOOP;
  END LOOP;

  -- All checks passed; DROP without CASCADE intentionally stops on any
  -- unreviewed external dependency.
  FOR s IN SELECT unnest(p_sources) LOOP
    EXECUTE format('DROP TABLE data_ai.%I',s);
  END LOOP;
  FOR s IN SELECT unnest(p_sources) LOOP
    SELECT string_agg(format('%I AS %I',target_column,source_column),',' ORDER BY ordinal),
           string_agg(quote_ident(target_column),',' ORDER BY ordinal),
           string_agg(format('NEW.%I',source_column),',' ORDER BY ordinal)
      INTO projection,target_cols,new_values FROM pg_temp.v29_columns WHERE source_name=s;
    view_name:=CASE WHEN s='case_audit_chain_v29' THEN 'case_audit_chain' ELSE s END;
    EXECUTE format('CREATE VIEW data_ai.%I AS SELECT %s FROM data_ai.%I WHERE record_type=%L',
      view_name,projection,p_target,s);
    FOR c IN SELECT * FROM pg_temp.v29_columns WHERE source_name=s AND default_sql IS NOT NULL LOOP
      EXECUTE format('ALTER VIEW data_ai.%I ALTER COLUMN %I SET DEFAULT %s',view_name,c.source_column,c.default_sql);
    END LOOP;
    fn:='v29_insert_'||view_name;
    -- Source views need type-specific inserts; UPDATE/DELETE remain automatically
    -- updatable and are restricted by the target's append-only/freeze guards.
    body_sql:=CASE WHEN s='applicant_submissions' THEN ' RETURNING submission_version_no INTO NEW.submission_version_no' ELSE '' END;
    EXECUTE format('CREATE FUNCTION data_ai.%I() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,data_ai AS $fn$ BEGIN INSERT INTO data_ai.%I(record_type,%s) VALUES(%L,%s)%s; RETURN NEW; END; $fn$',
      fn,p_target,target_cols,s,new_values,body_sql);
    EXECUTE format('CREATE TRIGGER v29_insert INSTEAD OF INSERT ON data_ai.%I FOR EACH ROW EXECUTE FUNCTION data_ai.%I()',view_name,fn);
    EXECUTE format('REVOKE ALL ON FUNCTION data_ai.%I() FROM PUBLIC',fn);
    FOR c IN SELECT * FROM pg_temp.v29_acl WHERE source_name=s LOOP
      EXECUTE format('GRANT %s ON data_ai.%I TO %s%s',c.privilege,view_name,c.grantee,
        CASE WHEN c.grantable AND c.grantee<>'PUBLIC' THEN ' WITH GRANT OPTION' ELSE '' END);
    END LOOP;
  END LOOP;
  EXECUTE format('SELECT count(*) FROM data_ai.%I',p_target) INTO n;
  IF n<>expected THEN RAISE EXCEPTION 'target row count mismatch: %',p_target; END IF;
  EXECUTE format('CREATE INDEX ON data_ai.%I(record_type)',p_target);
  IF p_append THEN
    EXECUTE format('CREATE TRIGGER v29_append_only BEFORE UPDATE OR DELETE ON data_ai.%I FOR EACH ROW EXECUTE FUNCTION data_ai.reject_append_only_mutation()',p_target);
    EXECUTE format('CREATE TRIGGER v29_no_truncate BEFORE TRUNCATE ON data_ai.%I FOR EACH STATEMENT EXECUTE FUNCTION data_ai.reject_append_only_mutation()',p_target);
  END IF;
END $$;

-- Rename old chain so its physical storage can be re-created as the unified ledger.
ALTER TABLE case_audit_entries RENAME TO case_audit_chain_v29;
SELECT v29_merge('case_audit_entries',ARRAY['case_audit_chain_v29','management_audit_logs','staff_role_assignment_history'],true);
ALTER TABLE case_audit_entries ALTER COLUMN record_type SET DEFAULT 'case_audit_chain_v29';
SELECT v29_merge('case_history',ARRAY['applicant_submissions','audit_events','customer_declaration_revisions'],true);
SELECT v29_merge('customer_consents',ARRAY['consent_events','case_scope_consent_attestations'],true);
SELECT v29_merge('customer_declarations',ARRAY['customer_household_profiles','customer_expense_declarations','customer_liability_declarations','customer_salary_accounts'],false);

-- Restore per-case chain semantics. Management and role events are independent
-- append-only rows; they need no fabricated case ID or hash-chain sequence.
CREATE OR REPLACE FUNCTION enforce_case_audit_append() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
DECLARE v_bank_id varchar(100); v_latest_sequence bigint; v_latest_hash varchar(64);
BEGIN
  SELECT bank_id INTO v_bank_id FROM cases WHERE id=NEW.case_id FOR UPDATE;
  IF NOT FOUND OR NEW.bank_id IS DISTINCT FROM v_bank_id THEN
    RAISE EXCEPTION 'audit bank scope must match case' USING ERRCODE='23514';
  END IF;
  SELECT sequence_no,entry_sha256 INTO v_latest_sequence,v_latest_hash
  FROM case_audit_entries WHERE record_type='case_audit_chain_v29' AND case_id=NEW.case_id
  ORDER BY sequence_no DESC LIMIT 1;
  IF NEW.sequence_no<>COALESCE(v_latest_sequence,0)+1 OR
     NEW.previous_entry_sha256 IS DISTINCT FROM COALESCE(v_latest_hash,repeat('0',64)) THEN
    RAISE EXCEPTION 'audit sequence/hash does not reference current chain head' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION v29_role_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM access_roles r WHERE r.id=NEW.role_id AND r.role_code=NEW.historical_role_code) THEN
    RAISE EXCEPTION 'role history must reference matching active role code' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER v29_role_event_check BEFORE INSERT ON case_audit_entries
FOR EACH ROW WHEN (NEW.record_type='staff_role_assignment_history') EXECUTE FUNCTION v29_role_event_guard();
CREATE TRIGGER v29_chain_guard BEFORE INSERT ON case_audit_entries FOR EACH ROW
WHEN (NEW.record_type='case_audit_chain_v29') EXECUTE FUNCTION enforce_case_audit_append();

-- Original freeze and bank-scope guards must still apply to the merged data.
CREATE TRIGGER v29_history_frozen BEFORE INSERT ON case_history FOR EACH ROW
WHEN (NEW.record_type IN ('applicant_submissions','customer_declaration_revisions'))
EXECUTE FUNCTION guard_case_data_when_frozen();
CREATE TRIGGER v29_consents_frozen BEFORE INSERT ON customer_consents FOR EACH ROW
EXECUTE FUNCTION guard_case_data_when_frozen();
CREATE TRIGGER v29_attestation_bank BEFORE INSERT ON customer_consents FOR EACH ROW
WHEN (NEW.record_type='case_scope_consent_attestations') EXECUTE FUNCTION validate_case_scope_attestation_bank_v18();
CREATE TRIGGER v29_declarations_frozen BEFORE INSERT OR UPDATE OR DELETE ON customer_declarations
FOR EACH ROW EXECUTE FUNCTION guard_case_data_when_frozen();
CREATE TRIGGER v29_salary_limit BEFORE INSERT OR UPDATE OF case_id ON customer_declarations
FOR EACH ROW WHEN (NEW.record_type='customer_salary_accounts') EXECUTE FUNCTION enforce_max_three_salary_accounts();
CREATE FUNCTION v29_protect_record_type() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
BEGIN
  IF OLD.record_type IS DISTINCT FROM NEW.record_type THEN
    RAISE EXCEPTION 'record_type is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER v29_declarations_kind BEFORE UPDATE ON customer_declarations
FOR EACH ROW EXECUTE FUNCTION v29_protect_record_type();

CREATE FUNCTION v29_allocate_submission_version() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
DECLARE v integer;
BEGIN
  PERFORM 1 FROM cases WHERE id=NEW.case_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'case missing' USING ERRCODE='23503'; END IF;
  SELECT COALESCE(MAX(submission_version_no),0)+1 INTO v FROM case_history
    WHERE record_type='applicant_submissions' AND case_id=NEW.case_id AND applicant_ref=NEW.applicant_ref;
  IF NEW.submission_version_no IS NOT NULL AND NEW.submission_version_no<>v THEN
    RAISE EXCEPTION 'submission version must increment by one' USING ERRCODE='23514';
  END IF;
  NEW.submission_version_no:=v;
  RETURN NEW;
END $$;
CREATE TRIGGER v29_allocate_submission BEFORE INSERT ON case_history FOR EACH ROW
WHEN (NEW.record_type='applicant_submissions') EXECUTE FUNCTION v29_allocate_submission_version();
CREATE FUNCTION v29_legacy_revision_read_only() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
BEGIN
  RAISE EXCEPTION 'legacy declaration revisions are read-only; use Maker case-input revision flow'
    USING ERRCODE='55000';
END $$;
CREATE TRIGGER v29_legacy_revision_retired BEFORE INSERT ON case_history FOR EACH ROW
WHEN (NEW.record_type='customer_declaration_revisions') EXECUTE FUNCTION v29_legacy_revision_read_only();

-- Protect the old revision parent from referencing another row type/case.
CREATE FUNCTION v29_revision_parent() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
BEGIN
  IF NEW.supersedes_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM case_history h WHERE h.id=NEW.supersedes_id AND h.case_id=NEW.case_id
      AND h.record_type='customer_declaration_revisions' AND h.section_code=NEW.section_code
      AND h.revision_no<NEW.revision_no
  ) THEN RAISE EXCEPTION 'invalid declaration predecessor' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER v29_revision_parent_guard BEFORE INSERT ON case_history FOR EACH ROW
WHEN (NEW.record_type='customer_declaration_revisions') EXECUTE FUNCTION v29_revision_parent();

-- History versions for original customer/case/application and every subsequent
-- write. JSON snapshots use the stored ciphertext, NOT decrypted customer names.
-- Initial snapshots for pre-V29 data are honestly marked MIGRATION_BASELINE.
ALTER TABLE case_history
  ADD COLUMN subject_type text,
  ADD COLUMN subject_id uuid,
  ADD COLUMN version_no integer,
  ADD COLUMN change_kind text,
  ADD COLUMN before_data jsonb,
  ADD COLUMN after_data jsonb,
  ADD COLUMN recorded_by text,
  ADD COLUMN recorded_at timestamptz;
ALTER TABLE case_history DROP CONSTRAINT ck_v29_record_type;
ALTER TABLE case_history ADD CONSTRAINT ck_v29_history_kind CHECK(record_type IN
 ('applicant_submissions','audit_events','customer_declaration_revisions','ENTITY_VERSION'));
ALTER TABLE case_history ADD CONSTRAINT ck_v29_entity_version CHECK(record_type<>'ENTITY_VERSION' OR
  (subject_type IS NOT NULL AND subject_id IS NOT NULL AND version_no IS NOT NULL AND version_no>0 AND
   change_kind IS NOT NULL AND
   change_kind IN ('INITIAL','UPDATE','DELETE','MIGRATION_BASELINE') AND
   recorded_by IS NOT NULL AND recorded_at IS NOT NULL AND
   (before_data IS NOT NULL OR after_data IS NOT NULL)));
ALTER TABLE case_history ADD CONSTRAINT ck_v29_version_fields_only CHECK(record_type='ENTITY_VERSION' OR
  (subject_type IS NULL AND subject_id IS NULL AND version_no IS NULL AND change_kind IS NULL
   AND before_data IS NULL AND after_data IS NULL AND recorded_by IS NULL AND recorded_at IS NULL));
CREATE UNIQUE INDEX uq_v29_subject_version ON case_history(subject_type,subject_id,version_no)
WHERE record_type='ENTITY_VERSION';
CREATE INDEX ix_v29_entity_history_case ON case_history(case_id,recorded_at DESC)
WHERE record_type='ENTITY_VERSION';

-- Snapshot capture for Backend direct writes as well as API writes.
CREATE FUNCTION v29_capture_version() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,data_ai AS $$
DECLARE b jsonb; a jsonb; ref uuid; cid uuid; v integer; who text; prior jsonb;
BEGIN
  IF TG_OP<>'INSERT' THEN b:=to_jsonb(OLD); END IF;
  IF TG_OP<>'DELETE' THEN a:=to_jsonb(NEW); END IF;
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
-- No synthetic original data: copy existing database state at migration time.
INSERT INTO case_history(id,record_type,case_id,subject_type,subject_id,version_no,change_kind,after_data,recorded_by,recorded_at)
SELECT gen_random_uuid(),'ENTITY_VERSION',id,'cases',id,1,'MIGRATION_BASELINE',to_jsonb(c),'flyway-v29',clock_timestamp() FROM cases c
UNION ALL SELECT gen_random_uuid(),'ENTITY_VERSION',NULL,'customer_profiles',id,1,'MIGRATION_BASELINE',to_jsonb(c),'flyway-v29',clock_timestamp() FROM customer_profiles c
UNION ALL SELECT gen_random_uuid(),'ENTITY_VERSION',case_id,'loan_applications',id,1,'MIGRATION_BASELINE',to_jsonb(a),'flyway-v29',clock_timestamp() FROM loan_applications a;
CREATE TRIGGER v29_case_history AFTER INSERT OR UPDATE ON cases FOR EACH ROW EXECUTE FUNCTION v29_capture_version();
CREATE TRIGGER v29_customer_history AFTER INSERT OR UPDATE ON customer_profiles FOR EACH ROW EXECUTE FUNCTION v29_capture_version();
CREATE TRIGGER v29_application_history AFTER INSERT OR UPDATE ON loan_applications FOR EACH ROW EXECUTE FUNCTION v29_capture_version();
CREATE TRIGGER v29_declaration_history AFTER INSERT OR UPDATE OR DELETE ON customer_declarations FOR EACH ROW EXECUTE FUNCTION v29_capture_version();
INSERT INTO case_history(id,record_type,case_id,subject_type,subject_id,version_no,change_kind,after_data,recorded_by,recorded_at)
SELECT gen_random_uuid(),'ENTITY_VERSION',case_id,'customer_declarations',id,1,'MIGRATION_BASELINE',to_jsonb(d),'flyway-v29',clock_timestamp() FROM customer_declarations d;
CREATE TRIGGER v29_address_history AFTER INSERT OR UPDATE OR DELETE ON customer_addresses FOR EACH ROW EXECUTE FUNCTION v29_capture_version();
CREATE TRIGGER v29_employment_history AFTER INSERT OR UPDATE OR DELETE ON customer_employments FOR EACH ROW EXECUTE FUNCTION v29_capture_version();
INSERT INTO case_history(id,record_type,subject_type,subject_id,version_no,change_kind,after_data,recorded_by,recorded_at)
SELECT gen_random_uuid(),'ENTITY_VERSION','customer_addresses',id,1,'MIGRATION_BASELINE',to_jsonb(a),'flyway-v29',clock_timestamp() FROM customer_addresses a
UNION ALL SELECT gen_random_uuid(),'ENTITY_VERSION','customer_employments',id,1,'MIGRATION_BASELINE',to_jsonb(e),'flyway-v29',clock_timestamp() FROM customer_employments e;

-- No duplicate storage remains. Typed compatibility views are not counted
-- as business tables and should not be used for schema creation by ORM.
DROP FUNCTION v29_merge(text,text[],boolean);
DROP FUNCTION v29_map_expression(text,text);
