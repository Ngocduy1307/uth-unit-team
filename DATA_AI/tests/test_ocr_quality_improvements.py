from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from app import ocr


def test_preprocess_image_returns_grayscale_and_preserves_dimensions(monkeypatch):
    monkeypatch.setattr(ocr, "_correct_orientation", lambda image: image)
    image = Image.new("RGB", (320, 180), "white")
    ImageDraw.Draw(image).text((20, 30), "Net salary: 15000000", fill="black")

    result = ocr._preprocess_image(image)

    assert result.mode == "L"
    assert result.size == (320, 180)


def test_preprocess_rejects_images_over_pixel_limit(monkeypatch):
    monkeypatch.setattr(ocr, "MAX_IMAGE_PIXELS", 100)
    with pytest.raises(ValueError, match="pixel"):
        ocr._check_image_size(Image.new("RGB", (11, 10)))


def test_orientation_correction_uses_only_confident_quarter_turn(monkeypatch):
    image = Image.new("RGB", (300, 500), "white")
    monkeypatch.setattr(
        ocr.pytesseract, "image_to_osd",
        lambda *args, **kwargs: {"rotate": 90, "orientation_conf": 8.0},
    )
    corrected = ocr._correct_orientation(image)
    assert corrected.size == (500, 300)


def test_orientation_correction_ignores_low_confidence_result(monkeypatch):
    image = Image.new("RGB", (300, 500), "white")
    monkeypatch.setattr(
        ocr.pytesseract, "image_to_osd",
        lambda *args, **kwargs: {"rotate": 90, "orientation_conf": 0.5},
    )
    corrected = ocr._correct_orientation(image)
    assert corrected.size == (300, 500)


def test_native_pdf_text_requires_meaningful_content():
    assert not ocr._has_usable_native_text(None, [
        {"text": "Page"}, {"text": "1"}, {"text": "of"}
    ])
    assert ocr._has_usable_native_text(None, [
        {"text": "Bank"}, {"text": "statement"}, {"text": "account"},
        {"text": "holder"}, {"text": "Nguyen"}, {"text": "Van"}, {"text": "An"},
    ])


def test_pdf_render_uses_higher_resolution(monkeypatch):
    class FakeRect:
        width = 595
        height = 842

    class FakePixmap:
        width = 100
        height = 100
        samples = bytes([255, 255, 255] * 100 * 100)

    class FakePage:
        rect = FakeRect()

        def get_pixmap(self, matrix, alpha):
            assert round(matrix.a * 72) == ocr.PDF_RENDER_DPI
            assert alpha is False
            return FakePixmap()

    image = ocr._render_pdf_page(FakePage())
    assert image.size == (100, 100)
