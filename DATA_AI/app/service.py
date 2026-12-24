import csv, hashlib, shutil, uuid, re, json
import io
import unicodedata
import os
import stat
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path
from sqlalchemy.orm import Session
from app.config import settings
from app.file_safety import is_link_or_reparse, open_regular_readonly, remove_processing_copy
from app import models
from app.ocr import extract_words
from app.classifier import classify_transaction
from app.normalizer import parse_vnd, normalize_date
from app.document_intelligence import (
    classify_document, classify_source_format, extract_labeled_fields, PIPELINE_VERSION,
    FIELD_CATALOG_VERSION, LAYOUT_CATALOG_VERSION, FIELD_CONFIDENCE_THRESHOLD, QUALITY_RULE_REVISION,
)
from app.evidence_reconciliation import (
    calculate_manifest_entry_hash, transaction_fingerprint, duplicate_pair_key, verify_manifest_chain,
)

ALLOWED = {".pdf", ".jpg", ".jpeg", ".png", ".csv"}
MAX_IMAGE_PIXELS = 40_000_000


class EvidenceIntegrityError(ValueError):
    """Stored evidence cannot be proven identical to the scanned bytes."""


def validate_upload_content(filename: str, content: bytes) -> tuple[str, str]:
    """Validate the file signature and return a safe display name + detected MIME.

    Extension/MIME metadata supplied by a browser is never treated as proof of
    file type. Malware scanning remains a separate workflow step.
    """
    normalized = (filename or "upload").replace("\\", "/").split("/")[-1]
    normalized = "".join(ch for ch in normalized if unicodedata.category(ch) not in {"Cc", "Cf"})
    normalized = normalized.strip(" .")[:255]
    if not normalized or normalized in {".", ".."}:
        normalized = "upload"
    suffix = Path(normalized).suffix.lower()
    if suffix not in ALLOWED:
        raise ValueError("Định dạng không được hỗ trợ. Chỉ nhận PDF/JPG/PNG/CSV.")
    if not content:
        raise ValueError("Tệp rỗng.")

    signatures = {
        ".jpg": (b"\xff\xd8\xff", "image/jpeg"),
        ".jpeg": (b"\xff\xd8\xff", "image/jpeg"),
        ".png": (b"\x89PNG\r\n\x1a\n", "image/png"),
    }
    if suffix == ".pdf":
        if b"%PDF-" not in content[:1024]:
            raise ValueError("Nội dung tệp không khớp định dạng PDF.")
        detected = "application/pdf"
    elif suffix in signatures:
        signature, detected = signatures[suffix]
        if not content.startswith(signature):
            raise ValueError("Nội dung tệp không khớp định dạng ảnh khai báo.")
        try:
            import warnings
            from PIL import Image
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                image = Image.open(io.BytesIO(content))
                if image.width <= 0 or image.height <= 0 or image.width * image.height > MAX_IMAGE_PIXELS:
                    raise ValueError("Image dimensions exceed the configured pixel limit")
                image.verify()
        except Exception as exc:
            raise ValueError("Tệp ảnh bị lỗi, vượt giới hạn pixel hoặc không hợp lệ.") from exc
    else:
        if b"\x00" in content:
            raise ValueError("CSV không được chứa byte NUL hoặc nội dung nhị phân.")
        try:
            content.decode("utf-8-sig", errors="strict")
        except UnicodeDecodeError as exc:
            raise ValueError("CSV phải sử dụng UTF-8 hoặc UTF-8 BOM.") from exc
        detected = "text/csv"
    return normalized, detected

def sha256_file(path: Path):
    h = hashlib.sha256()
    with os.fdopen(open_regular_readonly(path), "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def _lock_case_for_write(db: Session, case_id) -> None:
    """Serialize case-scoped writes that depend on counts or source snapshots."""
    db.query(models.Case).filter_by(id=case_id).with_for_update().first()


def append_evidence_manifest_entry(db: Session, case: models.Case, doc: models.Document, received_by: str):
    """Append one case-scoped hash-chain entry while holding the case row lock."""
    stored_path = Path(doc.stored_path)
    if not stored_path.is_file() or sha256_file(stored_path).lower() != doc.sha256.lower():
        raise ValueError("Cannot manifest evidence whose stored bytes are missing or hash-mismatched")
    db.query(models.Case).filter(models.Case.id == case.id).with_for_update().one()
    entries = (db.query(models.EvidenceManifestEntry)
               .filter_by(case_id=case.id)
               .order_by(models.EvidenceManifestEntry.sequence_no.asc()).all())
    chain_status = verify_manifest_chain(entries)
    if not chain_status["valid"]:
        raise ValueError("Cannot append evidence to an invalid manifest hash chain")
    if any(str(entry.document_id) == str(doc.id) for entry in entries):
        raise ValueError("Evidence document already has a manifest entry")
    latest = entries[-1] if entries else None
    sequence_no = (latest.sequence_no + 1) if latest else 1
    previous_hash = latest.entry_hash if latest else None
    received_at = datetime.now(timezone.utc)
    actor = (received_by or "data-ai-service")[:160]
    entry_hash = calculate_manifest_entry_hash(
        case_id=case.id, sequence_no=sequence_no, document_id=doc.id,
        original_filename=doc.original_filename, sha256=doc.sha256,
        mime_type=doc.mime_type, file_size=doc.file_size,
        previous_entry_hash=previous_hash, received_at=received_at, received_by=actor,
    )
    entry = models.EvidenceManifestEntry(
        case_id=case.id, document_id=doc.id, sequence_no=sequence_no,
        original_filename=doc.original_filename, sha256=doc.sha256,
        mime_type=doc.mime_type, file_size=doc.file_size,
        previous_entry_hash=previous_hash, entry_hash=entry_hash,
        hash_version="1", received_by=actor, received_at=received_at,
    )
    db.add(entry)
    db.flush()
    return entry


def save_upload(db: Session, case: models.Case, filename: str, content: bytes, actor_id: str | None = None, *, commit: bool = True):
    filename, detected_mime = validate_upload_content(filename, content)
    suffix = Path(filename).suffix.lower()
    if len(content) > settings.max_file_mb * 1024 * 1024:
        raise ValueError(f"Tệp vượt giới hạn {settings.max_file_mb} MiB.")
    # The case row is the serialization point for per-case upload limits and
    # duplicate checks. Without it, simultaneous requests can both observe
    # the same count and exceed max_files_per_case.
    _lock_case_for_write(db, case.id)
    existing_count = db.query(models.Document).filter_by(case_id=case.id).count()
    if existing_count >= settings.max_files_per_case:
        raise ValueError("Hồ sơ đã đạt giới hạn số tệp.")
    case_dir = settings.storage_dir / str(case.id)
    case_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        case_dir.chmod(0o700)
    except OSError:
        pass
    temp = case_dir / f"{uuid.uuid4()}{suffix}"
    try:
        temp.write_bytes(content)
        try:
            temp.chmod(0o600)
        except OSError:
            pass
        digest = sha256_file(temp)
        duplicate = db.query(models.Document).filter_by(case_id=case.id, sha256=digest).first()
    except Exception:
        temp.unlink(missing_ok=True)
        raise
    if duplicate:
        temp.unlink(missing_ok=True)
        raise ValueError("Tệp trùng SHA-256 trong cùng hồ sơ.")
    # Each upload attempt owns a unique storage object. Concurrent uploads of
    # identical bytes can race on the DB uniqueness constraint; a losing
    # transaction must never delete the winning transaction's evidence file.
    stored = case_dir / f"{digest}-{uuid.uuid4().hex}{suffix}"
    temp.replace(stored)
    try:
        stored.chmod(0o600)
    except OSError:
        pass
    mime = detected_mime
    doc_type = "BANK_STATEMENT" if suffix == ".csv" else "UNKNOWN"
    obj = models.Document(case_id=case.id, original_filename=Path(filename).name[:255],
        stored_path=str(stored), mime_type=mime, file_size=len(content), sha256=digest,
        detected_mime_type=detected_mime,
        document_type=doc_type, evidence_status="RECEIVED", processing_status="PENDING")
    try:
        db.add(obj)
        db.flush()
        append_evidence_manifest_entry(db, case, obj, actor_id or "data-ai-service")
        db.add(models.AuditEvent(case_id=case.id, actor=(actor_id or "data-ai-service")[:100],
            action="DOCUMENT_RECEIVED", entity_type="document", entity_id=digest,
            details={"document_sha256": digest, "manifested": True}))
        if commit:
            db.commit()
    except Exception as commit_error:
        # The filesystem write precedes the DB commit. Compensate on a failed
        # transaction so an unreferenced evidence object is not left behind.
        db.rollback()
        try:
            stored.unlink(missing_ok=True)
        except OSError as cleanup_error:
            raise RuntimeError(
                "Database commit failed and uploaded evidence cleanup also failed; reconcile storage for this case"
            ) from commit_error
        raise
    if commit:
        db.refresh(obj)
    return obj

def _ensure_source_inventory(db: Session, source_code: str, source_name: str, source_type: str, config: dict):
    source = db.query(models.SourceInventory).filter_by(source_code=source_code).first()
    if source is None:
        source = models.SourceInventory(source_code=source_code, source_name=source_name,
            source_type=source_type, schema_version="1.0", approval_status="PENDING_APPROVAL", config=config)
        db.add(source)
    return source


def _quality_issue(db: Session, case_id, document_id, code: str, severity: str,
                   description: str, anchor: dict):
    db.add(models.DataQualityIssue(case_id=case_id, document_id=document_id,
        issue_code=code, severity=severity, description=description,
        source_anchor=anchor, issue_status="OPEN"))


def _verified_processing_copy(doc: models.Document) -> Path:
    """Create a private, hash-verified copy so OCR never follows a mutable path.

    The scanner attests the stored bytes. Processing reads a fresh copy from a
    no-follow file descriptor and verifies that exact copy against the same
    digest before any parser sees it, closing the scan-to-OCR path replacement
    window.
    """
    source = Path(doc.stored_path)
    root = settings.storage_dir.resolve()
    try:
        if is_link_or_reparse(source.lstat()):
            raise EvidenceIntegrityError("Evidence storage path is a symbolic link or reparse point")
        resolved = source.resolve(strict=True)
        resolved.relative_to(root)
    except EvidenceIntegrityError:
        raise
    except (OSError, RuntimeError, ValueError) as exc:
        raise EvidenceIntegrityError("Evidence storage object is missing or outside the protected storage root") from exc
    processing_dir = root / "_processing"
    processing_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    if is_link_or_reparse(processing_dir.lstat()):
        raise EvidenceIntegrityError("Processing temp directory must not be a symbolic link or reparse point")
    processing_dir = processing_dir.resolve(strict=True)
    try:
        processing_dir.relative_to(root)
    except ValueError as exc:
        raise EvidenceIntegrityError("Processing temp directory is outside protected storage") from exc
    try:
        processing_dir.chmod(0o700)
    except OSError:
        pass

    suffix = Path(doc.original_filename or "").suffix.lower()
    if suffix not in ALLOWED:
        raise ValueError("Document extension is not supported for processing")
    try:
        source_fd = open_regular_readonly(resolved)
    except OSError as exc:
        raise EvidenceIntegrityError("Evidence storage object cannot be opened safely") from exc
    temp_fd = -1
    temp_path: Path | None = None
    try:
        source_stat = os.fstat(source_fd)
        if not stat.S_ISREG(source_stat.st_mode):
            raise EvidenceIntegrityError("Evidence storage object is not a regular file")
        if doc.file_size is not None and source_stat.st_size != doc.file_size:
            raise EvidenceIntegrityError("Evidence file size changed after malware scanning")
        temp_fd, temp_name = tempfile.mkstemp(prefix=f"{doc.id}-", suffix=suffix, dir=processing_dir)
        temp_path = Path(temp_name)
        digest = hashlib.sha256()
        copied = 0
        with os.fdopen(source_fd, "rb", closefd=True) as source_file:
            source_fd = -1
            with os.fdopen(temp_fd, "wb", closefd=True) as target_file:
                temp_fd = -1
                while True:
                    chunk = source_file.read(1024 * 1024)
                    if not chunk:
                        break
                    digest.update(chunk)
                    target_file.write(chunk)
                    copied += len(chunk)
                target_file.flush()
                os.fsync(target_file.fileno())
        if copied != source_stat.st_size or digest.hexdigest().lower() != str(doc.sha256).lower():
            raise EvidenceIntegrityError("Evidence bytes changed after the ClamAV scan; OCR is blocked")
        temp_path.chmod(0o400)
        return temp_path
    except Exception:
        # Windows cannot remove a still-open or read-only file.
        if source_fd >= 0:
            os.close(source_fd)
            source_fd = -1
        if temp_fd >= 0:
            os.close(temp_fd)
            temp_fd = -1
        if temp_path is not None:
            remove_processing_copy(temp_path)
        raise
    finally:
        if source_fd >= 0:
            os.close(source_fd)
        if temp_fd >= 0:
            os.close(temp_fd)




def _ocr_output_key(document_id: uuid.UUID, payload: dict) -> str:
    """Stable identity for one OCR output; independent of retry attempt."""
    canonical = json.dumps(
        {"document_id": str(document_id), "pipeline_version": PIPELINE_VERSION, "payload": payload},
        ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

def _normalized_field_date(field: models.ExtractedField | None) -> date | None:
    if field is None or not isinstance(field.normalized_value, dict):
        return None
    raw = field.normalized_value.get("date")
    try:
        return date.fromisoformat(str(raw)) if raw else None
    except (TypeError, ValueError):
        return None


def _payroll_page_output_key(document_id: uuid.UUID, page_number: int) -> str:
    """Stable idempotency key for a single payslip page within a PDF."""
    return hashlib.sha256(
        f"payroll-evidence:v1:{document_id}:{page_number}".encode("utf-8")
    ).hexdigest()


def create_payroll_evidence_candidates(
    db: Session,
    doc: models.Document,
    extracted_fields: list[models.ExtractedField],
) -> list[models.PayrollEvidence]:
    """Create one review-only payroll candidate per source page.

    A PDF with multiple payslip pages can therefore produce multiple pay periods.
    Each candidate retains field IDs and page/line/bounding-box anchors. OCR output
    is never accepted as verified income, and reviewed candidates are immutable.
    """
    from decimal import Decimal, InvalidOperation

    if doc.document_type != "PAYSLIP":
        return []

    allowed_names = {
        "gross_salary", "net_salary", "payment_date", "pay_period_start", "pay_period_end"
    }
    page_fields: dict[int, dict[str, models.ExtractedField]] = {}
    page_field_occurrences: dict[int, dict[str, list[models.ExtractedField]]] = {}
    unanchored_field_names: set[str] = set()
    for field in sorted(
        extracted_fields,
        key=lambda item: (item.page_number if item.page_number is not None else 0,
                          item.source_line or 0, str(item.id)),
    ):
        if field.field_name not in allowed_names:
            continue
        if (not isinstance(field.page_number, int)
                or isinstance(field.page_number, bool) or field.page_number < 1):
            unanchored_field_names.add(field.field_name)
            continue
        page_number = field.page_number
        page_fields.setdefault(page_number, {}).setdefault(field.field_name, field)
        page_field_occurrences.setdefault(page_number, {}).setdefault(field.field_name, []).append(field)

    if unanchored_field_names:
        _quality_issue(
            db, doc.case_id, doc.id, "PAYROLL_SOURCE_PAGE_MISSING", "MEDIUM",
            "Không tạo payroll candidate từ trường OCR thiếu số trang nguồn; cần Maker xác minh.",
            {"document_id": str(doc.id), "field_names": sorted(unanchored_field_names)},
        )
    if not page_fields:
        return []

    # One query per document. This also supports safe promotion of the legacy
    # V19 one-row-per-document candidate on the first V24 reprocessing run.
    existing_rows = (
        db.query(models.PayrollEvidence)
        .filter_by(case_id=doc.case_id, document_id=doc.id)
        .order_by(models.PayrollEvidence.created_at.asc(), models.PayrollEvidence.id.asc())
        .all()
    )
    existing_by_key = {row.output_key: row for row in existing_rows if row.output_key}
    legacy_by_page: dict[int, models.PayrollEvidence] = {}
    legacy_unkeyed: list[models.PayrollEvidence] = []
    for row in existing_rows:
        if row.output_key:
            continue
        anchor = row.source_anchor if isinstance(row.source_anchor, dict) else {}
        page = anchor.get("page_number")
        if page is None:
            for value in anchor.values():
                if isinstance(value, dict) and value.get("page_number") is not None:
                    page = value.get("page_number")
                    break
        if page is None and row.payment_date_field_id:
            field = next((item for item in extracted_fields if item.id == row.payment_date_field_id), None)
            page = field.page_number if field else None
        if page is None:
            legacy_unkeyed.append(row)
        else:
            legacy_by_page.setdefault(int(page), row)

    results: list[models.PayrollEvidence] = []
    changed_any = False
    for page_number, fields_by_name in sorted(page_fields.items()):
        output_key = _payroll_page_output_key(doc.id, page_number)
        field_refs = {name: field for name, field in fields_by_name.items()}

        # A page may contain more than one salary/date value (for example,
        # gross salary and total income may share a provisional label). Never
        # silently pick the first conflicting OCR value for a payroll record.
        ambiguous_fields = []
        for field_name, occurrences in page_field_occurrences.get(page_number, {}).items():
            signatures = {
                json.dumps(
                    field.normalized_value if field.normalized_value is not None else {"raw": field.raw_value},
                    ensure_ascii=False, sort_keys=True, default=str,
                    separators=(",", ":"),
                )
                for field in occurrences
            }
            if len(signatures) > 1:
                ambiguous_fields.append(field_name)
        if ambiguous_fields:
            _quality_issue(
                db, doc.case_id, doc.id, "PAYROLL_FIELD_AMBIGUOUS", "HIGH",
                "Có nhiều giá trị OCR khác nhau cùng ánh xạ vào một trường lương/kỳ lương trên cùng trang; không tạo payroll candidate tự động.",
                {"document_id": str(doc.id), "page_number": page_number,
                 "field_names": sorted(ambiguous_fields),
                 "field_ids": [str(field.id) for name in ambiguous_fields
                               for field in page_field_occurrences[page_number][name]]},
            )
            continue
        amounts: dict[str, Decimal] = {}
        for field_name, column in (("gross_salary", "gross_amount"), ("net_salary", "net_amount")):
            field = field_refs.get(field_name)
            raw_amount = (
                field.normalized_value.get("amount_vnd")
                if field and isinstance(field.normalized_value, dict) else None
            )
            if raw_amount is None:
                continue
            try:
                amount = Decimal(str(raw_amount))
                if amount.is_finite() and amount > 0:
                    amounts[column] = amount
            except (InvalidOperation, ValueError):
                continue
        if not amounts:
            continue

        payment_date = _normalized_field_date(field_refs.get("payment_date"))
        period_start = _normalized_field_date(field_refs.get("pay_period_start"))
        period_end = _normalized_field_date(field_refs.get("pay_period_end"))
        if period_start and period_end and period_end < period_start:
            # Preserve the raw field evidence but do not create a contradictory
            # payroll period candidate.
            _quality_issue(
                db, doc.case_id, doc.id, "PAYROLL_PERIOD_INVALID", "MEDIUM",
                "Kỳ lương có ngày kết thúc trước ngày bắt đầu; cần Maker xác minh.",
                {"document_id": str(doc.id), "page_number": page_number},
            )
            continue

        anchor = {
            "page_number": page_number,
            "document_sha256": doc.sha256,
            "anchor_type": "OCR_PAYSLIP_PAGE",
        }
        for field_name, field in field_refs.items():
            anchor[field_name] = {
                "field_id": str(field.id), "page_number": field.page_number,
                "source_line": field.source_line, "bbox": field.bbox,
                "coordinate_space": field.coordinate_space,
                "extraction_method": field.extraction_method,
                "confidence": float(field.confidence or 0),
                "confidence_basis": field.confidence_basis,
                "extraction_decision": field.extraction_decision,
                "validation_status": field.validation_status,
            }

        existing = existing_by_key.get(output_key) or legacy_by_page.get(page_number)
        if existing is None and len(page_fields) == 1 and len(legacy_unkeyed) == 1:
            existing = legacy_unkeyed.pop(0)
        if existing is not None:
            # Do not overwrite a Maker/Checker decision or any non-candidate row.
            if (existing.evidence_status != "OCR_CANDIDATE"
                    or existing.reviewed_by is not None or existing.reviewed_at is not None):
                results.append(existing)
                continue
            changed = (
                existing.payment_date != payment_date
                or existing.pay_period_start != period_start
                or existing.pay_period_end != period_end
                or existing.gross_amount != amounts.get("gross_amount")
                or existing.net_amount != amounts.get("net_amount")
            )
            existing.output_key = output_key
            existing.payment_date = payment_date
            existing.pay_period_start = period_start
            existing.pay_period_end = period_end
            existing.currency = "VND"
            existing.source_anchor = anchor
            existing.gross_amount = amounts.get("gross_amount")
            existing.net_amount = amounts.get("net_amount")
            existing.gross_amount_field_id = field_refs.get("gross_salary").id if field_refs.get("gross_salary") else None
            existing.net_amount_field_id = field_refs.get("net_salary").id if field_refs.get("net_salary") else None
            existing.payment_date_field_id = field_refs.get("payment_date").id if field_refs.get("payment_date") else None
            existing.pay_period_start_field_id = field_refs.get("pay_period_start").id if field_refs.get("pay_period_start") else None
            existing.pay_period_end_field_id = field_refs.get("pay_period_end").id if field_refs.get("pay_period_end") else None
            existing.extraction_version = PIPELINE_VERSION
            changed_any = changed_any or changed
            results.append(existing)
            continue

        row = models.PayrollEvidence(
            case_id=doc.case_id, document_id=doc.id, output_key=output_key,
            payment_date=payment_date, pay_period_start=period_start, pay_period_end=period_end,
            currency="VND", evidence_status="OCR_CANDIDATE", source_anchor=anchor,
            gross_amount=amounts.get("gross_amount"), net_amount=amounts.get("net_amount"),
            gross_amount_field_id=field_refs.get("gross_salary").id if field_refs.get("gross_salary") else None,
            net_amount_field_id=field_refs.get("net_salary").id if field_refs.get("net_salary") else None,
            payment_date_field_id=field_refs.get("payment_date").id if field_refs.get("payment_date") else None,
            pay_period_start_field_id=field_refs.get("pay_period_start").id if field_refs.get("pay_period_start") else None,
            pay_period_end_field_id=field_refs.get("pay_period_end").id if field_refs.get("pay_period_end") else None,
            extraction_version=PIPELINE_VERSION,
        )
        db.add(row)
        results.append(row)

    db.flush()

    # Refresh only generated suggestions for changed candidates; do not touch any
    # human-reviewed match. The query is batched instead of one SELECT per match.
    if changed_any:
        candidate_ids = [row.id for row in results if row.id is not None]
        suggestions = (
            db.query(models.EarningMatchCandidate)
            .filter(models.EarningMatchCandidate.payroll_evidence_id.in_(candidate_ids),
                    models.EarningMatchCandidate.review_status == "SUGGESTED")
            .all()
        ) if candidate_ids else []
        transaction_ids = {item.transaction_id for item in suggestions}
        transactions_by_id = {
            item.id: item for item in db.query(models.Transaction)
                .filter(models.Transaction.case_id == doc.case_id,
                        models.Transaction.id.in_(transaction_ids)).all()
        } if transaction_ids else {}
        payroll_by_id = {item.id: item for item in results}
        from app.ledger import payroll_transaction_match_score
        for suggestion in suggestions:
            payroll = payroll_by_id.get(suggestion.payroll_evidence_id)
            transaction = transactions_by_id.get(suggestion.transaction_id)
            if payroll is None or transaction is None or transaction.amount_vnd is None or not transaction.transaction_date:
                suggestion.similarity_score = 0
                suggestion.match_reasons = ["PAYROLL_EVIDENCE_REFRESHED", "TRANSACTION_UNAVAILABLE"]
                suggestion.review_status = "STALE"
                continue
            payroll_date = payroll.payment_date
            payroll_amount = payroll.net_amount
            if payroll_date is None or payroll_amount is None:
                suggestion.similarity_score = 0
                suggestion.match_reasons = ["PAYROLL_EVIDENCE_REFRESHED", "PAYROLL_DATE_OR_AMOUNT_MISSING"]
                suggestion.review_status = "STALE"
                continue
            score, reasons = payroll_transaction_match_score(
                Decimal(payroll_amount), payroll_date,
                Decimal(transaction.amount_vnd), transaction.transaction_date,
            )
            suggestion.similarity_score = score
            suggestion.match_reasons = reasons
            suggestion.review_status = "SUGGESTED" if score > 0 else "STALE"

    if results:
        from app.ledger import generate_payroll_match_candidates
        generate_payroll_match_candidates(db, doc.case_id)
    return results


def create_payroll_evidence_candidate(
    db: Session,
    doc: models.Document,
    extracted_fields: list[models.ExtractedField],
):
    """Backward-compatible wrapper for integrations expecting one candidate."""
    rows = create_payroll_evidence_candidates(db, doc, extracted_fields)
    return rows[0] if rows else None

def process_document(db: Session, case: models.Case, doc: models.Document):
    if getattr(doc, "evidence_status", None) == "SUPERSEDED":
        raise ValueError("Superseded evidence cannot be processed")
    if settings.require_scope_consent:
        attestation = (db.query(models.CaseScopeConsentAttestation).filter_by(case_id=case.id)
                      .order_by(models.CaseScopeConsentAttestation.attested_at.desc(),
                                models.CaseScopeConsentAttestation.id.desc()).first())
        if attestation is None or attestation.scope_status != "IN_SCOPE" or attestation.consent_status != "GRANTED":
            raise ValueError("OCR/processing is blocked until Backend attests the case is in-scope and consent is GRANTED")
    trusted_scan = (db.query(models.DocumentSecurityEvent)
                    .filter(models.DocumentSecurityEvent.document_id == doc.id,
                            models.DocumentSecurityEvent.event_type == "SCAN_COMPLETED",
                            models.DocumentSecurityEvent.scan_status == "CLEAN",
                            models.DocumentSecurityEvent.scanned_sha256 == doc.sha256,
                            models.DocumentSecurityEvent.attestation_version == "V1_CLAMAV",
                            models.DocumentSecurityEvent.engine_name == "ClamAV",
                            models.DocumentSecurityEvent.engine_version.isnot(None)).first())
    if doc.malware_scan_status != "CLEAN" or trusted_scan is None:
        raise ValueError("OCR/processing is blocked until a byte-bound ClamAV CLEAN attestation exists")
    # Serialize processing attempts for this document. PostgreSQL holds this row
    # lock until the pipeline transaction commits or rolls back, so a concurrent
    # worker re-checks PipelineRun only after the first worker has finished.
    _lock_case_for_write(db, case.id)
    locked_doc = (db.query(models.Document)
                  .filter(models.Document.id == doc.id, models.Document.case_id == case.id)
                  .with_for_update()
                  .populate_existing()
                  .first())
    if locked_doc is None:
        raise ValueError("Document does not belong to the supplied case or no longer exists")
    doc = locked_doc
    if doc.evidence_status == "SUPERSEDED":
        raise ValueError("Superseded evidence cannot be processed")

    idempotency_key = f"document:{doc.id}:{doc.sha256}:{PIPELINE_VERSION}"
    previous = db.query(models.PipelineRun).filter_by(idempotency_key=idempotency_key).first()
    if previous and previous.status == "COMPLETED":
        # Even an idempotent replay must not trust mutable storage bytes. The
        # stored result is stable, but a storage integrity check is still due.
        verified_path = _verified_processing_copy(doc)
        remove_processing_copy(verified_path)
        return {"document_id": str(doc.id), "status": "COMPLETED", "already_processed": True,
                **(previous.metrics or {})}

    path = _verified_processing_copy(doc)
    run = previous or models.PipelineRun(case_id=case.id, document_id=doc.id,
        idempotency_key=idempotency_key, pipeline_version=PIPELINE_VERSION, status="RUNNING", metrics={})
    if previous is None:
        db.add(run)
        db.flush()

    try:
        if path.suffix.lower() == ".csv":
            result = process_csv(db, case, doc, path)
            run.status = "COMPLETED"
            run.metrics = {k: v for k, v in result.items() if k != "document_id"}
            run.completed_at = datetime.now(timezone.utc)
            db.commit()
            return result

        words, page_count = extract_words(path)
        doc.page_count = page_count
        words_by_page: dict[int, list[str]] = {}
        for word in words:
            words_by_page.setdefault(int(word["page_number"]), []).append(str(word["text"]))
        page_text = "\n".join(" ".join(words_by_page.get(page, []))
                               for page in range(1, page_count + 1))
        classification = classify_document(page_text, doc.original_filename)
        source_format = classify_source_format(doc.original_filename, words)
        doc.source_format = source_format
        doc.document_type = classification["document_type"]
        doc.layout_code = classification["layout_code"]
        # Load this document's persisted OCR keys once. The previous implementation
        # issued one SELECT per token/field while the processing transaction held locks.
        existing_fields_by_key = {
            row.output_key: row
            for row in db.query(models.ExtractedField)
                .filter(models.ExtractedField.document_id == doc.id,
                        models.ExtractedField.output_key.isnot(None))
                .all()
        }

        for word in words:
            token_payload = {
                "field_name": "ocr_token", "raw_value": word["text"],
                "page_number": word["page_number"], "bbox": word.get("bbox"),
                "extraction_method": word.get("extraction_method"),
            }
            output_key = _ocr_output_key(doc.id, token_payload)
            if output_key not in existing_fields_by_key:
                token_row = models.ExtractedField(document_id=doc.id, field_name="ocr_token",
                    raw_value=word["text"], normalized_value=None, confidence=word["confidence"],
                    page_number=word["page_number"], bbox=word["bbox"],
                    coordinate_space=word.get("coordinate_space"),
                    extraction_method=word.get("extraction_method"),
                    confidence_basis=("NATIVE_TEXT_LAYER_UNCALIBRATED" if word.get("extraction_method") == "PDF_TEXT_LAYER"
                                       else "OCR_ENGINE_UNCALIBRATED" if word.get("extraction_method") == "TESSERACT_OCR" else "UNKNOWN"),
                    validation_status="NOT_ASSESSED", extraction_decision="ABSTAIN",
                    abstain_reason="RAW_OCR_TOKEN_REQUIRES_FIELD_MAPPING_AND_MAKER_REVIEW",
                    extraction_rule_version=PIPELINE_VERSION, output_key=output_key, review_status="NEEDS_REVIEW")
                db.add(token_row)
                existing_fields_by_key[output_key] = token_row

        extracted = extract_labeled_fields(words)
        persisted_fields = []
        for item in extracted:
            output_key = _ocr_output_key(doc.id, item)
            field_row = existing_fields_by_key.get(output_key)
            if field_row is None:
                field_row = models.ExtractedField(document_id=doc.id, output_key=output_key, **item)
                db.add(field_row)
                existing_fields_by_key[output_key] = field_row
            persisted_fields.append(field_row)
        db.flush()
        payroll_candidates = create_payroll_evidence_candidates(db, doc, persisted_fields)
        low_confidence_alert_count = 0
        for field_row in persisted_fields:
            abstain_reasons = set((field_row.abstain_reason or "").split(","))
            is_low_confidence = float(field_row.confidence or 0) < FIELD_CONFIDENCE_THRESHOLD
            is_uncalibrated = field_row.confidence_basis in {
                "OCR_ENGINE_UNCALIBRATED", "NATIVE_TEXT_LAYER_UNCALIBRATED", "UNKNOWN"}
            requires_attention = is_low_confidence or is_uncalibrated or field_row.extraction_decision == "ABSTAIN"
            if requires_attention:
                status = ("LOW_CONFIDENCE" if is_low_confidence else
                          "UNCALIBRATED" if is_uncalibrated or "CONFIDENCE_NOT_CALIBRATED" in abstain_reasons else
                          "INVALID_OR_UNANCHORED")
                _quality_issue(
                    db, case.id, doc.id, "OCR_FIELD_CONFIDENCE_ALERT",
                    "HIGH" if is_low_confidence else "MEDIUM",
                    "Trường OCR cần Maker xác minh; không được dùng như dữ liệu đã xác nhận.",
                    {"document_id": str(doc.id), "field_id": str(field_row.id),
                     "field_name": field_row.field_name, "confidence": float(field_row.confidence or 0),
                     "confidence_threshold": FIELD_CONFIDENCE_THRESHOLD,
                     "confidence_status": status, "confidence_basis": field_row.confidence_basis,
                     "abstain_reason": field_row.abstain_reason,
                     "page_number": field_row.page_number, "bbox": field_row.bbox,
                     "coordinate_space": field_row.coordinate_space, "source_line": field_row.source_line},
                )
                low_confidence_alert_count += 1
        source_code = f"GENERIC_{doc.document_type}"
        _ensure_source_inventory(db, source_code, f"Generic {doc.document_type} OCR source",
            "OCR_DOCUMENT", {"layout_code": doc.layout_code, "approval": "provisional heuristic"})
        if not words:
            _quality_issue(db, case.id, doc.id, "OCR_NO_TEXT", "HIGH",
                "Không trích xuất được văn bản từ tài liệu; cần kiểm tra chất lượng ảnh hoặc OCR.",
                {"document_id": str(doc.id), "page_count": page_count})
        if classification["document_type"] == "UNKNOWN":
            _quality_issue(db, case.id, doc.id, "DOCUMENT_TYPE_UNKNOWN", "MEDIUM",
                "Chưa nhận diện được loại chứng từ; cần Maker xác minh.",
                {"document_id": str(doc.id), "page_count": page_count})
        low_confidence = sum(1 for w in words if w["confidence"] < 0.85)
        low_confidence_token_ratio = (low_confidence / len(words)) if words else None
        if low_confidence:
            _quality_issue(db, case.id, doc.id, "OCR_LOW_CONFIDENCE", "MEDIUM",
                f"Có {low_confidence}/{len(words)} token OCR có confidence dưới 0.85.",
                {"document_id": str(doc.id), "low_confidence_tokens": low_confidence})
        if not extracted and words:
            _quality_issue(db, case.id, doc.id, "NO_LABELED_FIELDS", "MEDIUM",
                "OCR có văn bản nhưng chưa trích xuất được trường có nhãn theo bộ quy tắc hiện tại.",
                {"document_id": str(doc.id), "page_count": page_count})

        doc.processing_status = "COMPLETED"
        abstained_fields = [item for item in extracted if item.get("extraction_decision") == "ABSTAIN"]
        summary = {"quality_rule_revision": QUALITY_RULE_REVISION, "ocr_word_count": len(words), "page_count": page_count,
            "source_format": source_format,
            "format_classifier_status": "OBSERVED_PROCESSING_FORMAT_ONLY",
            "document_type": classification["document_type"], "layout_code": classification["layout_code"],
            "layout_match_status": "GENERIC_FAMILY_ONLY_NOT_BANK_APPROVED" if classification["document_type"] != "UNKNOWN" else "UNMAPPED_DOCUMENT_FAMILY",
            "low_confidence_token_count": low_confidence,
            "low_confidence_token_ratio": round(low_confidence_token_ratio, 4) if low_confidence_token_ratio is not None else None,
            "token_confidence_calibration": "UNCALIBRATED_ENGINE_SIGNAL_ONLY",
            "layout_profile_id": classification.get("layout_profile_id"),
            "classification_confidence": classification["confidence"],
            "classification_confidence_basis": classification.get("confidence_basis"),
            "classification_status": classification["classification_status"],
            "classification_abstain_reason": classification.get("abstain_reason"),
            "extracted_field_count": len(extracted), "abstained_field_count": len(abstained_fields),
            "suggested_field_count": len(extracted) - len(abstained_fields),
            "low_confidence_alert_count": low_confidence_alert_count,
            "field_catalog_version": FIELD_CATALOG_VERSION,
            "layout_catalog_version": LAYOUT_CATALOG_VERSION,
            "maker_review_required": True,
            "payroll_evidence_candidate_id": str(payroll_candidates[0].id) if len(payroll_candidates) == 1 else None,
            "payroll_evidence_candidate_ids": [str(row.id) for row in payroll_candidates],
            "payroll_evidence_candidate_count": len(payroll_candidates),
            "payroll_evidence_status": "OCR_CANDIDATE" if payroll_candidates else None,
            "automation_decision": "ABSTAIN" if classification["classification_status"] == "ABSTAINED" or abstained_fields else "SUGGEST_ONLY",
            "layout_approval": "PENDING_BANK_PO_SIGNOFF"}
        if classification["classification_status"] == "ABSTAINED":
            _quality_issue(db, case.id, doc.id, "DOCUMENT_CLASSIFICATION_ABSTAINED", "MEDIUM",
                "Không đủ tín hiệu phân loại đáng tin cậy; chuyển Maker xác minh loại chứng từ.",
                {"document_id": str(doc.id), "reason": classification.get("abstain_reason"),
                 "candidate_document_type": classification.get("candidate_document_type")})
        if abstained_fields:
            _quality_issue(db, case.id, doc.id, "FIELD_EXTRACTION_ABSTAINED", "MEDIUM",
                f"Có {len(abstained_fields)} trường không đủ điều kiện gợi ý tự động; cần Maker review.",
                {"document_id": str(doc.id), "field_names": [x["field_name"] for x in abstained_fields],
                 "reasons": sorted({r for x in abstained_fields for r in (x.get("abstain_reason") or "").split(",") if r})})
        existing_result = (db.query(models.ProcessingResult)
                           .filter_by(document_id=doc.id, pipeline_version=PIPELINE_VERSION).first())
        if existing_result is None:
            db.add(models.ProcessingResult(case_id=case.id, document_id=doc.id,
                pipeline_version=PIPELINE_VERSION, result_status="COMPLETED", summary=summary))
        run.status = "COMPLETED"
        run.metrics = summary
        run.completed_at = datetime.now(timezone.utc)
        db.commit()
        return {"document_id": str(doc.id), **summary}
    except Exception:
        db.rollback()
        failed_run = db.query(models.PipelineRun).filter_by(idempotency_key=idempotency_key).first()
        if failed_run is not None:
            failed_run.status = "FAILED"
            failed_run.completed_at = datetime.now(timezone.utc)
            db.commit()
        raise
    finally:
        remove_processing_copy(path)

def process_csv(db: Session, case: models.Case, doc: models.Document, path: Path):
    inserted = 0
    duplicate_candidates = 0
    missing_date = 0
    missing_amount = 0
    _ensure_source_inventory(db, "GENERIC_BANK_CSV", "Generic bank CSV adapter",
        "BANK_STATEMENT_CSV", {"approval": "PENDING_BANK_SCHEMA_SIGNOFF",
        "supported_headers": ["date", "transaction_date", "description", "credit", "debit", "amount"]})
    # Serialize CSV imports for the same case. This makes duplicate discovery
    # deterministic across two different statement documents processed at once.
    _lock_case_for_write(db, case.id)
    existing_rows = (db.query(models.Transaction).filter(models.Transaction.case_id == case.id)
                     .order_by(models.Transaction.transaction_date.asc(), models.Transaction.source_row.asc(),
                               models.Transaction.id.asc()).all())
    existing_document_rows = {
        row.source_row: row for row in existing_rows
        if row.document_id == doc.id and row.source_row is not None
    }
    seen_source_rows: set[int] = set()
    reused_rows = 0
    reprocess_conflicts = 0
    fingerprint_transactions: dict[str, list[models.Transaction]] = {}
    for tx in existing_rows:
        # Already Maker-excluded rows are not candidates for future duplicate
        # matching; otherwise a new source could be linked to a row no longer
        # participating in the observed ledger.
        if tx.review_status == "DUPLICATE":
            continue
        fingerprint = transaction_fingerprint(tx.transaction_date, tx.amount_vnd, tx.direction, tx.description)
        if fingerprint:
            fingerprint_transactions.setdefault(fingerprint, []).append(tx)
    existing_candidate_keys = {x.candidate_key for x in db.query(models.TransactionDuplicateCandidate)
                               .filter_by(case_id=case.id).all()}

    with path.open("r", encoding="utf-8-sig", newline="") as f:
        sample = f.read(4096); f.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel
        reader = csv.DictReader(f, dialect=dialect)
        if not reader.fieldnames:
            raise ValueError("CSV không có header.")
        cleaned_headers = [str(h or "").strip() for h in reader.fieldnames]
        if any(not header for header in cleaned_headers):
            raise ValueError("CSV chứa cột không có tên; không thể ánh xạ an toàn.")
        normalized_headers = [header.casefold() for header in cleaned_headers]
        if len(normalized_headers) != len(set(normalized_headers)):
            raise ValueError("CSV có tên cột trùng nhau sau khi chuẩn hóa; cần sửa header trước khi nhập.")
        reader.fieldnames = cleaned_headers
        aliases = {h.casefold(): h for h in cleaned_headers}
        def pick(row, names):
            for n in names:
                if n in aliases:
                    return row.get(aliases[n])
            return None
        date_aliases = ["date", "transaction_date", "transaction date", "ngay", "ngày", "ngay giao dich", "ngày giao dịch"]
        amount_aliases = ["amount", "so tien", "số tiền", "credit", "ghi co", "ghi có", "debit", "ghi no", "ghi nợ"]
        date_header = any(n in aliases for n in date_aliases)
        amount_header = any(n in aliases for n in amount_aliases)
        if not date_header:
            _quality_issue(db, case.id, doc.id, "CSV_DATE_COLUMN_MISSING", "HIGH",
                "CSV không có cột ngày giao dịch được nhận diện.", {"document_id": str(doc.id), "source_row": 1})
        if not amount_header:
            _quality_issue(db, case.id, doc.id, "CSV_AMOUNT_COLUMN_MISSING", "HIGH",
                "CSV không có cột số tiền được nhận diện.", {"document_id": str(doc.id), "source_row": 1})

        for row_no, row in enumerate(reader, start=2):
            if row_no - 1 > settings.max_csv_rows:
                raise ValueError(f"CSV vượt giới hạn {settings.max_csv_rows} dòng dữ liệu.")
            # Completely blank physical records are ignored; partial records are retained
            # as rows with explicit quality findings rather than fabricated values.
            if not any(str(value or "").strip() for key, value in row.items() if key is not None):
                continue
            if row.get(None):
                _quality_issue(db, case.id, doc.id, "CSV_ROW_EXTRA_COLUMNS", "HIGH",
                    "Dòng CSV có nhiều giá trị hơn số cột header; phần dư không được ánh xạ.",
                    {"document_id": str(doc.id), "source_row": row_no,
                     "extra_value_count": len(row.get(None) or [])})
            if any(row.get(header) is None for header in cleaned_headers):
                _quality_issue(db, case.id, doc.id, "CSV_ROW_COLUMN_COUNT_MISMATCH", "MEDIUM",
                    "Dòng CSV thiếu giá trị ở một hoặc nhiều cột so với header.",
                    {"document_id": str(doc.id), "source_row": row_no})
            date_raw = pick(row, date_aliases)
            desc = pick(row, ["description", "details", "content", "noi dung", "nội dung"]) or ""
            credit_raw = pick(row, ["credit", "ghi co", "ghi có"])
            debit_raw = pick(row, ["debit", "ghi no", "ghi nợ"])
            amount_raw = pick(row, ["amount", "so tien", "số tiền"])
            direction = "UNKNOWN"
            amount = parse_vnd(amount_raw)
            has_credit = credit_raw not in (None, "")
            has_debit = debit_raw not in (None, "")
            if has_credit and has_debit:
                amount = None
                _quality_issue(db, case.id, doc.id, "CSV_CREDIT_DEBIT_CONFLICT", "HIGH",
                    "Một dòng CSV đồng thời có số tiền ở cột ghi có và ghi nợ; không tự chọn một phía.",
                    {"document_id": str(doc.id), "source_row": row_no})
            elif has_credit:
                amount, direction = parse_vnd(credit_raw), "CREDIT"
                if amount is not None and amount < 0:
                    amount, direction = None, "UNKNOWN"
                    _quality_issue(db, case.id, doc.id, "CSV_DIRECTION_SIGN_CONFLICT", "HIGH",
                        "Cột ghi có chứa số tiền âm; không tự đảo dấu hoặc phân loại giao dịch.",
                        {"document_id": str(doc.id), "source_row": row_no, "source_column": "credit"})
            elif has_debit:
                amount, direction = parse_vnd(debit_raw), "DEBIT"
                if amount is not None and amount < 0:
                    amount, direction = None, "UNKNOWN"
                    _quality_issue(db, case.id, doc.id, "CSV_DIRECTION_SIGN_CONFLICT", "HIGH",
                        "Cột ghi nợ chứa số tiền âm; không tự đảo dấu hoặc phân loại giao dịch.",
                        {"document_id": str(doc.id), "source_row": row_no, "source_column": "debit"})
            elif amount is not None:
                direction = "CREDIT" if amount > 0 else "DEBIT" if amount < 0 else "UNKNOWN"
            normalized_date = normalize_date(date_raw)
            if not normalized_date:
                missing_date += 1
                _quality_issue(db, case.id, doc.id, "TRANSACTION_DATE_MISSING_OR_INVALID", "MEDIUM",
                    "Ngày giao dịch thiếu hoặc không đúng định dạng hỗ trợ.",
                    {"document_id": str(doc.id), "source_row": row_no, "source_column": "date"})
            if amount is None:
                missing_amount += 1
                _quality_issue(db, case.id, doc.id, "TRANSACTION_AMOUNT_MISSING_OR_INVALID", "HIGH",
                    "Số tiền giao dịch thiếu hoặc không đọc được.",
                    {"document_id": str(doc.id), "source_row": row_no, "source_column": "amount"})
            category, confidence, _ = classify_transaction(desc, amount, direction)
            existing_source_row = existing_document_rows.get(row_no)
            if existing_source_row is not None:
                seen_source_rows.add(row_no)
                parsed_date = date.fromisoformat(normalized_date) if normalized_date else None
                parsed_amount = abs(amount) if amount is not None else None
                same_output = (
                    existing_source_row.transaction_date == parsed_date
                    and (existing_source_row.description or "") == str(desc)[:2000]
                    and existing_source_row.amount_vnd == parsed_amount
                    and existing_source_row.direction == direction
                    and existing_source_row.category == category
                )
                if same_output:
                    reused_rows += 1
                else:
                    # Keep old evidence immutable. A parser/classifier change
                    # must never rewrite rows that may already be under Maker
                    # review; flag the delta and require explicit reconciliation.
                    reprocess_conflicts += 1
                    _quality_issue(
                        db, case.id, doc.id, "CSV_REPROCESS_OUTPUT_CHANGED", "HIGH",
                        "Phiên bản xử lý mới tạo kết quả khác cho dòng nguồn đã lưu; giữ nguyên dữ liệu cũ và yêu cầu Maker đối chiếu.",
                        {"document_id": str(doc.id), "source_row": row_no,
                         "existing_transaction_id": str(existing_source_row.id),
                         "existing_review_status": existing_source_row.review_status},
                    )
                continue

            fingerprint = transaction_fingerprint(normalized_date, amount, direction, str(desc))
            matching_transactions = list(fingerprint_transactions.get(fingerprint, [])) if fingerprint else []
            is_duplicate = bool(matching_transactions)
            # Duplicate is a review candidate, not a financial classification.
            # Keep the semantic category (e.g. salary_candidate) so that after a
            # Maker excludes one row, the surviving row can still feed the ledger.
            transaction = models.Transaction(case_id=case.id, document_id=doc.id, source_row=row_no,
                transaction_date=date.fromisoformat(normalized_date) if normalized_date else None, description=str(desc)[:2000],
                amount_vnd=abs(amount) if amount is not None else None, direction=direction,
                category=category, classification_confidence=confidence,
                is_income_eligible=False, review_status="NEEDS_REVIEW")
            db.add(transaction)
            db.flush()
            if is_duplicate and fingerprint:
                # Form a deterministic star around the first active source row.
                # One candidate per newly ingested row is sufficient: all exact
                # matches are represented without an O(n²) pair explosion.
                canonical_match = matching_transactions[0]
                left_id, right_id, candidate_key = duplicate_pair_key(case.id, canonical_match.id, transaction.id)
                if candidate_key not in existing_candidate_keys:
                    db.add(models.TransactionDuplicateCandidate(
                        case_id=case.id, left_transaction_id=uuid.UUID(left_id),
                        right_transaction_id=uuid.UUID(right_id), fingerprint_sha256=fingerprint,
                        candidate_key=candidate_key,
                        match_reasons=["EXACT_DATE", "EXACT_ABSOLUTE_AMOUNT", "EXACT_DIRECTION", "NORMALIZED_DESCRIPTION",
                                       "CANONICAL_ACTIVE_SOURCE_ROW"],
                        review_status="PENDING_REVIEW"))
                    existing_candidate_keys.add(candidate_key)
                    duplicate_candidates += 1
                    _quality_issue(db, case.id, doc.id, "TRANSACTION_DUPLICATE_CANDIDATE", "MEDIUM",
                        "Giao dịch trùng fingerprint với dòng nguồn đang hoạt động; tạo một cặp ứng viên với dòng đại diện để Maker quyết định, không tự động xóa hoặc loại khỏi tổng.",
                        {"document_id": str(doc.id), "source_row": row_no,
                         "transaction_id": str(transaction.id), "matched_transaction_id": str(canonical_match.id),
                         "total_exact_matches": len(matching_transactions),
                         "fingerprint_sha256": fingerprint, "matching_strategy": "CANONICAL_ACTIVE_SOURCE_ROW"})
            if fingerprint:
                fingerprint_transactions.setdefault(fingerprint, []).append(transaction)
            inserted += 1

    # If a later parser no longer maps a previously stored physical row (for
    # example, a formerly accepted blank/short row), preserve it and flag the
    # discrepancy instead of deleting historical evidence implicitly.
    for source_row, existing_source_row in existing_document_rows.items():
        if source_row not in seen_source_rows:
            reprocess_conflicts += 1
            _quality_issue(
                db, case.id, doc.id, "CSV_REPROCESS_SOURCE_ROW_MISSING", "HIGH",
                "Dòng giao dịch đã lưu không còn được nhận diện ở lần xử lý mới; giữ nguyên dữ liệu cũ và yêu cầu Maker đối chiếu.",
                {"document_id": str(doc.id), "source_row": source_row,
                 "existing_transaction_id": str(existing_source_row.id)},
            )

    doc.document_type = "BANK_STATEMENT"
    doc.source_format = "CSV"
    doc.layout_code = "GENERIC_BANK_CSV"
    doc.processing_status = "COMPLETED"
    summary = {"quality_rule_revision": QUALITY_RULE_REVISION, "transaction_rows_imported": inserted, "transaction_rows_reused": reused_rows,
        "reprocess_conflicts": reprocess_conflicts, "duplicate_candidates": duplicate_candidates,
        "missing_or_invalid_dates": missing_date, "missing_or_invalid_amounts": missing_amount,
        "source_format": "CSV",
        "format_classifier_status": "OBSERVED_PROCESSING_FORMAT_ONLY",
        "layout_match_status": "GENERIC_SCHEMA_ONLY",
        "layout_profile_id": "GENERIC_BANK_STATEMENT_CSV",
        "layout_catalog_version": LAYOUT_CATALOG_VERSION,
        "field_catalog_version": FIELD_CATALOG_VERSION,
        "automation_decision": "SUGGEST_ONLY", "maker_review_required": True,
        "schema_approval": "PENDING_BANK_SIGNOFF",
        "note": "Classification is advisory; income eligibility remains false pending authorized review."}
    existing_result = (db.query(models.ProcessingResult)
                       .filter_by(document_id=doc.id, pipeline_version=PIPELINE_VERSION).first())
    if existing_result is None:
        db.add(models.ProcessingResult(case_id=case.id, document_id=doc.id,
            pipeline_version=PIPELINE_VERSION, result_status="COMPLETED", summary=summary))
    from app.ledger import rebuild_observed_income_ledger, generate_payroll_match_candidates
    ledger_months = rebuild_observed_income_ledger(db, case.id)
    match_candidates = generate_payroll_match_candidates(db, case.id)
    summary["observed_income_ledger_months"] = ledger_months
    summary["payroll_match_candidates_created"] = match_candidates
    # Parent process_document() commits the CSV rows, quality findings, ledger,
    # ProcessingResult, and PipelineRun status as one database transaction.
    return {"document_id": str(doc.id), **summary}

