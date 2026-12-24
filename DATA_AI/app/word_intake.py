"""Local Word intake read projection; never a canonical LoanApplication."""
WORD_BANK_CODE = "DEMO-WORD100"
WORD_FORM_VERSION = "WORD-INTAKE-1"
WORD_IMPORT_TYPE = "LOCAL_WORD_INTAKE"

def project_word_intake(payload):
    """Explicit allow-list; never expose raw input or third-party identifying PII."""
    if not isinstance(payload, dict) or payload.get("import_type") != WORD_IMPORT_TYPE:
        return None
    return {
        "source_record_no": payload.get("source_record_no"),
        "source_sha256": payload.get("source_sha256"),
        "product_label": payload.get("product_label"),
        "requested_amount": payload.get("requested_amount"),
        "requested_term_months": payload.get("requested_term_months"),
        "currency": "VND",
        "declared_income_vnd": payload.get("declared_income_vnd"),
        "income_basis": None,
        "spouse_present": payload.get("spouse_present"),
        "spouse_declared_income_vnd": payload.get("spouse_declared_income_vnd"),
        "collateral_details_available": payload.get("collateral_details_available"),
        "consent_status": "UNVERIFIED",
        "scope_status": "OUTSIDE_MVP_REVIEW_REQUIRED",
        "status": "DRAFT_UNVERIFIED",
        "scope_reasons": payload.get("scope_reasons", []),
    }

def read_word_intakes(db, case_ids):
    from app.models import ApplicantSubmission
    if not case_ids:
        return {}
    records = (db.query(ApplicantSubmission).filter(ApplicantSubmission.case_id.in_(case_ids),
                    ApplicantSubmission.form_version == WORD_FORM_VERSION).all())
    return {str(r.case_id): project_word_intake(r.form_data) for r in records}
