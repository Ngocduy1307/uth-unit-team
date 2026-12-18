from app.document_intelligence import extract_labeled_fields


def _token(text, x, y, line, confidence=0.98):
    return {
        "text": text,
        "confidence": confidence,
        "page_number": 1,
        "bbox": {"x": x, "y": y, "width": max(8, len(text) * 6), "height": 10},
        "coordinate_space": "IMAGE_PIXEL",
        "extraction_method": "TESSERACT_OCR",
        "block_num": 1,
        "par_num": 1,
        "line_num": line,
    }


def test_field_extraction_does_not_join_label_and_value_from_different_lines():
    words = [
        _token("Net", 10, 10, 1),
        _token("salary:", 40, 10, 1),
        _token("15000000", 10, 30, 2),
    ]
    assert extract_labeled_fields(words) == []


def test_field_extraction_keeps_source_line_and_value_only_anchor():
    words = [
        _token("Net", 10, 10, 1),
        _token("salary:", 40, 10, 1),
        _token("15000000", 100, 10, 1),
    ]
    field = next(x for x in extract_labeled_fields(words) if x["field_name"] == "net_salary")
    assert field["source_line"] == 1
    assert field["bbox"]["x"] == 100
    assert field["extraction_decision"] == "SUGGEST"


def test_field_extraction_abstains_when_confidence_basis_is_unknown():
    words = [{
        "text": token, "confidence": 0.99, "page_number": 1,
        "bbox": {"x": index * 20, "y": 10, "width": 15, "height": 10},
    } for index, token in enumerate("Net salary: 15000000".split())]
    field = next(x for x in extract_labeled_fields(words) if x["field_name"] == "net_salary")
    assert field["extraction_decision"] == "ABSTAIN"
    assert "CONFIDENCE_BASIS_UNKNOWN" in field["abstain_reason"]
