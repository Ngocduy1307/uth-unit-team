"""PDF/image text extraction with source anchors and conservative image enhancement.

Digital PDF pages use their embedded text layer when it contains meaningful text.
Scanned/sparse pages are rendered at a higher DPI and sent through Tesseract.
Coordinates are explicit: PDF points for native text and image pixels for OCR.
"""
from __future__ import annotations

import math
import warnings
from pathlib import Path

import pymupdf as fitz
import pytesseract
from PIL import Image, ImageEnhance, ImageFilter, ImageOps
from pytesseract import Output
from app.config import settings

ALLOWED = {".pdf", ".jpg", ".jpeg", ".png"}
MAX_IMAGE_PIXELS = 40_000_000
PDF_RENDER_DPI = 250
MIN_NATIVE_TEXT_CHARS = 20
MIN_NATIVE_TEXT_ALNUM_RATIO = 0.45


def _native_pdf_words(page, page_number: int):
    words = []
    for item in page.get_text("words", sort=True):
        x0, y0, x1, y1, token = item[:5]
        token = (token or "").strip()
        if not token:
            continue
        words.append({
            "text": token,
            "confidence": 1.0,  # embedded text, not an OCR confidence score
            "page_number": page_number,
            "bbox": {"x": round(x0, 2), "y": round(y0, 2),
                     "width": round(x1 - x0, 2), "height": round(y1 - y0, 2)},
            "coordinate_space": "PDF_POINT",
            "extraction_method": "PDF_TEXT_LAYER",
        })
    return words


def _has_usable_native_text(page, words: list[dict]) -> bool:
    """Avoid treating a few stray PDF text objects as a successfully read page."""
    text = " ".join(str(word.get("text", "")) for word in words).strip()
    compact = "".join(ch for ch in text if not ch.isspace())
    if len(compact) < MIN_NATIVE_TEXT_CHARS:
        return False
    alnum_count = sum(ch.isalnum() for ch in compact)
    ratio = alnum_count / max(len(compact), 1)
    return ratio >= MIN_NATIVE_TEXT_ALNUM_RATIO


def _check_image_size(image: Image.Image) -> None:
    width, height = image.size
    if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
        raise ValueError(
            f"Ảnh vượt giới hạn xử lý {MAX_IMAGE_PIXELS:,} pixel hoặc có kích thước không hợp lệ."
        )


def _correct_orientation(image: Image.Image) -> Image.Image:
    """Use Tesseract OSD when it is confident; gracefully keep the original otherwise."""
    if image.width < 250 or image.height < 250:
        return image
    try:
        orientation = pytesseract.image_to_osd(image, output_type=Output.DICT)
        rotate = int(orientation.get("rotate", 0)) % 360
        confidence = float(orientation.get("orientation_conf", 0) or 0)
        if rotate in {90, 180, 270} and confidence >= 2.0:
            # Tesseract reports the clockwise correction needed.
            image = image.rotate(-rotate, expand=True, resample=Image.Resampling.BICUBIC, fillcolor="white")
    except (pytesseract.TesseractError, pytesseract.TesseractNotFoundError, ValueError, KeyError, TypeError):
        # OSD can fail on sparse pages or installations without osd.traineddata.
        pass
    return image


def _preprocess_image(image: Image.Image) -> Image.Image:
    """Apply conservative enhancement without destructive hard thresholding."""
    image = ImageOps.exif_transpose(image)
    _check_image_size(image)
    image = image.convert("RGB")
    image = _correct_orientation(image)
    _check_image_size(image)

    gray = ImageOps.grayscale(image)
    # Remove mild scanner/camera noise and improve faint text/background contrast.
    gray = ImageOps.autocontrast(gray, cutoff=1)
    gray = gray.filter(ImageFilter.MedianFilter(size=3))
    gray = ImageEnhance.Contrast(gray).enhance(1.15)
    gray = gray.filter(ImageFilter.UnsharpMask(radius=1.2, percent=130, threshold=3))
    return gray


def _ocr_image(image: Image.Image, page_number: int):
    image = _preprocess_image(image)
    try:
        data = pytesseract.image_to_data(
            image,
            lang=settings.ocr_lang,
            config="--oem 3 --psm 3",
            output_type=Output.DICT,
        )
    except pytesseract.TesseractNotFoundError as exc:
        raise RuntimeError(
            "Không tìm thấy Tesseract OCR. Hãy cài Tesseract và cấu hình PATH."
        ) from exc
    except pytesseract.TesseractError as exc:
        raise RuntimeError(
            f"Tesseract không thể xử lý trang {page_number}. Kiểm tra ngôn ngữ OCR ({settings.ocr_lang}) và dữ liệu traineddata."
        ) from exc

    words = []
    for i, raw in enumerate(data.get("text", [])):
        token = (raw or "").strip()
        if not token:
            continue
        try:
            raw_confidence = float(data["conf"][i])
            confidence = max(0.0, min(1.0, raw_confidence / 100.0))
        except (ValueError, TypeError, KeyError, IndexError):
            confidence = 0.0
        words.append({
            "text": token,
            "confidence": confidence,
            "page_number": page_number,
            "bbox": {
                "x": int(data["left"][i]), "y": int(data["top"][i]),
                "width": int(data["width"][i]), "height": int(data["height"][i]),
            },
            "coordinate_space": "IMAGE_PIXEL",
            "extraction_method": "TESSERACT_OCR",
            "block_num": int(data["block_num"][i]),
            "par_num": int(data["par_num"][i]),
            "line_num": int(data["line_num"][i]),
        })
    return words


def _render_pdf_page(page):
    """Render at 250 DPI while keeping pathological page sizes under the pixel cap."""
    rect = page.rect
    if rect.width <= 0 or rect.height <= 0:
        raise ValueError("PDF có kích thước trang không hợp lệ.")
    scale = PDF_RENDER_DPI / 72.0
    estimated_pixels = rect.width * rect.height * scale * scale
    if estimated_pixels > MAX_IMAGE_PIXELS:
        scale *= math.sqrt(MAX_IMAGE_PIXELS / estimated_pixels)
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
    image = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
    _check_image_size(image)
    return image


def read_pages(path: Path):
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        try:
            doc = fitz.open(path)
        except Exception as exc:
            raise ValueError("PDF không hợp lệ hoặc không thể mở.") from exc
        try:
            if doc.is_encrypted:
                raise ValueError("PDF được mã hóa/mật khẩu; cần xử lý theo quy trình được phép.")
            if doc.page_count == 0:
                raise ValueError("PDF không có trang.")
            if doc.page_count > settings.max_pdf_pages:
                raise ValueError(f"PDF có {doc.page_count} trang, vượt giới hạn {settings.max_pdf_pages}.")
            for index, page in enumerate(doc):
                page_number = index + 1
                native_words = _native_pdf_words(page, page_number)
                if _has_usable_native_text(page, native_words):
                    yield page_number, native_words
                    continue
                image = _render_pdf_page(page)
                yield page_number, _ocr_image(image, page_number)
        finally:
            doc.close()
    elif suffix in {".jpg", ".jpeg", ".png"}:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(path) as source:
                    source.verify()
                with Image.open(path) as source:
                    image = ImageOps.exif_transpose(source).convert("RGB")
                    _check_image_size(image)
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError("Ảnh không hợp lệ, vượt giới hạn pixel hoặc không thể giải mã.") from exc
        yield 1, _ocr_image(image, 1)
    else:
        raise ValueError("OCR chỉ hỗ trợ PDF/JPG/JPEG/PNG.")


def extract_words(path: Path):
    words = []
    page_count = 0
    for page_number, page_words in read_pages(path):
        page_count = page_number
        words.extend(page_words)
    return words, page_count
