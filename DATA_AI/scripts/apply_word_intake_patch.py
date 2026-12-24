"""Apply the small V28.1 local Word-intake patch without replacing full project files.
Existing unrelated edits remain untouched; conflicting context fails before any writes.
"""
from pathlib import Path
from datetime import datetime
import shutil

PATCHES = {'app/main.py': [('        q = q.filter(models.Case.bank_id == bank)\n'
                  '    total = q.count()\n'
                  '    rows = q.order_by(models.Case.created_at.desc(), '
                  'models.Case.id).offset(offset).limit(limit).all()\n'
                  '    return {"total": total, "limit": limit, "offset": offset,\n'
                  '            "items": [_staff_case_summary(*row) for row in rows]}\n'
                  '\n'
                  '\n'
                  'def _staff_document_out(doc):\n',
                  '        q = q.filter(models.Case.bank_id == bank)\n'
                  '    total = q.count()\n'
                  '    rows = q.order_by(models.Case.created_at.desc(), '
                  'models.Case.id).offset(offset).limit(limit).all()\n'
                  '    from app.word_intake import WORD_BANK_CODE, read_word_intakes\n'
                  '    previews = read_word_intakes(db, [c.id for c, _, _ in rows if c.bank_id == WORD_BANK_CODE])\n'
                  '    items = []\n'
                  '    for c, customer, application in rows:\n'
                  '        item = _staff_case_summary(c, customer, application)\n'
                  '        if c.bank_id == WORD_BANK_CODE:\n'
                  '            item["local_word_import"] = True\n'
                  '            item["intake_preview"] = previews.get(str(c.id))\n'
                  '        items.append(item)\n'
                  '    return {"total": total, "limit": limit, "offset": offset, "items": items}\n'
                  '\n'
                  '\n'
                  'def _staff_document_out(doc):\n'),
                 ('    docs = repository.list_case_documents(db, case_id)\n'
                  '    ledger = '
                  'db.query(models.IncomeLedgerMonth).filter_by(case_id=case_id).order_by(models.IncomeLedgerMonth.period_month).all()\n'
                  '    payroll = '
                  'db.query(models.PayrollEvidence).filter_by(case_id=case_id).order_by(models.PayrollEvidence.pay_period_start).all()\n'
                  '    return {\n'
                  '        "case": _staff_case_summary(case, customer, application),\n'
                  '        "customer": customer_out,\n'
                  '        "application": ({"id": str(application.id), "case_id": str(case_id), "customer_id": '
                  'str(application.customer_id),\n'
                  '                         "product_code": application.product_code, "requested_amount": '
                  '_money_string(application.requested_amount),\n',
                  '    docs = repository.list_case_documents(db, case_id)\n'
                  '    ledger = '
                  'db.query(models.IncomeLedgerMonth).filter_by(case_id=case_id).order_by(models.IncomeLedgerMonth.period_month).all()\n'
                  '    payroll = '
                  'db.query(models.PayrollEvidence).filter_by(case_id=case_id).order_by(models.PayrollEvidence.pay_period_start).all()\n'
                  '    from app.word_intake import WORD_BANK_CODE, read_word_intakes\n'
                  '    case_summary = _staff_case_summary(case, customer, application)\n'
                  '    word_preview = read_word_intakes(db, [case_id]).get(str(case_id)) if case.bank_id == '
                  'WORD_BANK_CODE else None\n'
                  '    if case.bank_id == WORD_BANK_CODE:\n'
                  '        case_summary.update(local_word_import=True, intake_preview=word_preview)\n'
                  '    return {\n'
                  '        "case": case_summary,\n'
                  '        "local_word_import": case.bank_id == WORD_BANK_CODE,\n'
                  '        "intake_preview": word_preview,\n'
                  '        "customer": customer_out,\n'
                  '        "application": ({"id": str(application.id), "case_id": str(case_id), "customer_id": '
                  'str(application.customer_id),\n'
                  '                         "product_code": application.product_code, "requested_amount": '
                  '_money_string(application.requested_amount),\n')],
 'app/data_handoff.py': [('    warnings: list[dict] = []\n'
                          '    if getattr(case, "bank_id", None) == "DEMO-LOCAL100":\n'
                          '        blockers.append({"code": "LOCAL_SYNTHETIC_PREVIEW_NOT_ELIGIBLE_FOR_HANDOFF"})\n'
                          '    attestation = latest_attestation(db, case.id)\n'
                          '    if attestation is None:\n'
                          '        blockers.append({"code": "SCOPE_CONSENT_ATTESTATION_MISSING"})\n',
                          '    warnings: list[dict] = []\n'
                          '    if getattr(case, "bank_id", None) == "DEMO-LOCAL100":\n'
                          '        blockers.append({"code": "LOCAL_SYNTHETIC_PREVIEW_NOT_ELIGIBLE_FOR_HANDOFF"})\n'
                          '    if getattr(case, "bank_id", None) == "DEMO-WORD100":\n'
                          '        blockers.append({"code": "LOCAL_WORD_INTAKE_NOT_ELIGIBLE_FOR_HANDOFF"})\n'
                          '    attestation = latest_attestation(db, case.id)\n'
                          '    if attestation is None:\n'
                          '        blockers.append({"code": "SCOPE_CONSENT_ATTESTATION_MISSING"})\n')],
 'examples/frontend/dataAiClient.ts': [('\n'
                                        '// Browser -> authorized Spring Boot controller; signed service credentials '
                                        'stay server-side.\n'
                                        'export type MoneyVnd = string; // decimal string, not JS floating point\n'
                                        'export type CaseSummary = {\n'
                                        '  id: string; external_case_id: string; bank_id: string; customer_id: string '
                                        '| null;\n'
                                        '  customer_name: string | null; customer_code: string | null; application_id: '
                                        'string | null;\n'
                                        '  status: string; analysis_date: string | null; requested_amount: MoneyVnd | '
                                        'null;\n'
                                        '  requested_term_months: number | null; currency: "VND"; synthetic_demo: '
                                        'boolean;\n'
                                        '};\n'
                                        'export type CaseDetail = {\n'
                                        '  case: CaseSummary;\n'
                                        '  customer: {id: string; full_name: string; phone: string; email: string | '
                                        'null;\n'
                                        '    date_of_birth: string | null; address: Record<string, unknown> | null;\n',
                                        '\n'
                                        '// Browser -> authorized Spring Boot controller; signed service credentials '
                                        'stay server-side.\n'
                                        'export type MoneyVnd = string; // decimal string, not JS floating point\n'
                                        'export type WordIntakePreview = {\n'
                                        '  source_record_no: number; source_sha256: string; product_label: string;\n'
                                        '  requested_amount: MoneyVnd; requested_term_months: number; currency: '
                                        '"VND";\n'
                                        '  declared_income_vnd: Record<string, MoneyVnd>; spouse_present: boolean;\n'
                                        '  spouse_declared_income_vnd: Record<string, MoneyVnd> | null;\n'
                                        '  income_basis: null; collateral_details_available: boolean;\n'
                                        '  consent_status: "UNVERIFIED"; scope_status: "OUTSIDE_MVP_REVIEW_REQUIRED";\n'
                                        '  status: "DRAFT_UNVERIFIED"; scope_reasons: string[];\n'
                                        '};\n'
                                        'export type CaseSummary = {\n'
                                        '  local_word_import?: boolean; intake_preview?: WordIntakePreview | null;\n'
                                        '  id: string; external_case_id: string; bank_id: string; customer_id: string '
                                        '| null;\n'
                                        '  customer_name: string | null; customer_code: string | null; application_id: '
                                        'string | null;\n'
                                        '  status: string; analysis_date: string | null; requested_amount: MoneyVnd | '
                                        'null;\n'
                                        '  requested_term_months: number | null; currency: "VND"; synthetic_demo: '
                                        'boolean;\n'
                                        '};\n'
                                        'export type CaseDetail = {\n'
                                        '  local_word_import?: boolean; intake_preview?: WordIntakePreview | null;\n'
                                        '  case: CaseSummary;\n'
                                        '  customer: {id: string; full_name: string; phone: string; email: string | '
                                        'null;\n'
                                        '    date_of_birth: string | null; address: Record<string, unknown> | '
                                        'null;\n')]}

def main():
    if not Path("scripts/seed_local_demo.py").is_file():
        raise RuntimeError("Run from the existing V28.1 DATA_AI project root")
    output={}
    for name,pairs in PATCHES.items():
        p=Path(name)
        if not p.is_file():
            if name.startswith("examples/"):
                print("Example missing, skipping optional TypeScript patch:",name)
                continue
            raise RuntimeError(f"Missing expected source file: {name}")
        original=p.read_text(encoding="utf-8-sig")
        s=original
        for old,new in pairs:
            if new in s:
                continue
            if s.count(old)!=1:
                raise RuntimeError(f"Source context mismatch: {name}. No files changed. Ask for a compatible patch.")
            s=s.replace(old,new,1)
        if s!=original:
            if p.suffix==".py":
                compile(s,name,"exec")
            output[p]=s
    if not output:
        print("Word intake patch already applied")
        return
    backup=Path("../DATA_AI_word_patch_backups")/datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    for p in output:
        target=backup/p
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(p,target)
    try:
        for p,s in output.items():
            p.write_text(s,encoding="utf-8")
    except Exception:
        for p in output:shutil.copy2(backup/p,p)
        raise
    print("Patched:",", ".join(str(x) for x in output))
    print("Original source backup:",backup.resolve())
    print("Flyway schema remains V28. No database mutations performed.")
if __name__=="__main__":
    main()
