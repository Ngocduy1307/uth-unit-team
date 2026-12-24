"""Regression tests for cross-platform evidence handling and fail-closed deployment."""
from __future__ import annotations

import os
import stat
from pathlib import Path
from types import SimpleNamespace

import pytest

from app import file_safety, malware_scanner, production_readiness, service
from test_v9_5_2_production_hardening import _settings


@pytest.mark.parametrize("info", [
    SimpleNamespace(st_mode=stat.S_IFLNK | 0o777, st_file_attributes=0),
    SimpleNamespace(st_mode=stat.S_IFREG | 0o666,
                    st_file_attributes=getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)),
])
def test_file_guard_rejects_link_or_reparse_without_no_follow_support(monkeypatch, tmp_path, info):
    source = tmp_path / "doc.csv"
    source.write_bytes(b"a,b\n1,2")
    original_lstat = Path.lstat
    monkeypatch.setattr(Path, "lstat", lambda self, *a, **kw: info if self == source else original_lstat(self, *a, **kw))
    monkeypatch.delattr(os, "O_NOFOLLOW", raising=False)
    def reject_network(*args, **kwargs):
        raise AssertionError("Unsafe source must be rejected before networking")
    monkeypatch.setattr(malware_scanner.socket, "create_connection", reject_network)
    with pytest.raises(OSError, match="non-link file"):
        file_safety.open_regular_readonly(source)
    with pytest.raises(malware_scanner.MalwareScannerUnavailable):
        malware_scanner.scan_file(source, host="clamav.internal", port=3310)
    monkeypatch.setattr(service.settings, "storage_dir", tmp_path)
    doc = SimpleNamespace(stored_path=str(source), original_filename="doc.csv")
    with pytest.raises(service.EvidenceIntegrityError, match="symbolic link or reparse point"):
        service._verified_processing_copy(doc)


def test_binary_descriptor_and_hash_preserve_all_bytes(tmp_path):
    p = tmp_path / "demo.pdf"
    raw = b"%PDF-1.7\r\n\x1a\x00\r\n"
    p.write_bytes(raw)
    with os.fdopen(file_safety.open_regular_readonly(p), "rb") as stream:
        assert stream.read() == raw
    import hashlib
    assert service.sha256_file(p) == hashlib.sha256(raw).hexdigest()


def test_open_rejects_replaced_file_identity_and_closes_descriptor(monkeypatch, tmp_path):
    a, b = tmp_path / "a.csv", tmp_path / "b.csv"
    a.write_bytes(b"old")
    b.write_bytes(b"new")
    opened_fd = []
    original_open = os.open
    def open_different_file(path, flags, *args, **kwargs):
        if Path(path) == a:
            fd = original_open(b, flags, *args, **kwargs)
            opened_fd.append(fd)
            return fd
        return original_open(path, flags, *args, **kwargs)
    monkeypatch.setattr(os, "open", open_different_file)
    with pytest.raises(OSError, match="identity changed"):
        file_safety.open_regular_readonly(a)
    assert len(opened_fd) == 1
    with pytest.raises(OSError):
        os.fstat(opened_fd[0])


def test_windows_readonly_copy_cleanup_retries_without_touching_source(tmp_path, monkeypatch):
    source, temp = tmp_path / "original.pdf", tmp_path / "temp.pdf"
    source.write_bytes(b"original")
    temp.write_bytes(b"copy")
    temp.chmod(0o400)
    real_unlink = Path.unlink
    calls = []
    monkeypatch.setattr(file_safety, "_is_windows", lambda: True)
    def deny_readonly_once(self, *args, **kwargs):
        if self == temp:
            calls.append(self)
            if len(calls) == 1:
                raise PermissionError("Cannot delete read-only Windows file")
            assert self.stat().st_mode & stat.S_IWRITE
        return real_unlink(self, *args, **kwargs)
    monkeypatch.setattr(Path, "unlink", deny_readonly_once)
    file_safety.remove_processing_copy(temp)
    assert len(calls) == 2
    assert not temp.exists()
    assert source.read_bytes() == b"original"


def test_windows_cleanup_never_chmods_reparse_target(tmp_path, monkeypatch):
    p = tmp_path / "copy.pdf"
    p.write_bytes(b"copy")
    original_lstat, original_unlink = Path.lstat, Path.unlink
    monkeypatch.setattr(file_safety, "_is_windows", lambda: True)
    def deny_unlink(self, *args, **kwargs):
        if self == p:
            raise PermissionError("Cannot delete Windows file")
        return original_unlink(self, *args, **kwargs)
    monkeypatch.setattr(Path, "unlink", deny_unlink)
    monkeypatch.setattr(Path, "lstat", lambda self, *a, **kw:
        SimpleNamespace(st_mode=stat.S_IFREG | 0o400, st_file_attributes=0x400)
        if self == p else original_lstat(self, *a, **kw))
    original_chmod = Path.chmod
    def forbid_chmod(self, *args, **kwargs):
        if self == p:
            raise AssertionError("Cleanup must not chmod a reparse point")
        return original_chmod(self, *args, **kwargs)
    monkeypatch.setattr(Path, "chmod", forbid_chmod)
    with pytest.raises(OSError, match="non-link file"):
        file_safety.remove_processing_copy(p)
    # The actual underlying file was not changed.
    assert p.read_bytes() == b"copy"


def test_native_windows_production_fails_closed_but_development_is_allowed(monkeypatch, tmp_path):
    good = _settings(tmp_path)
    monkeypatch.setattr(production_readiness, "_supports_posix_permissions", lambda: False)
    issues = production_readiness.production_configuration_issues(good)
    assert any("Production private volume permission verification requires POSIX/Linux" in issue for issue in issues)
    good.app_env = "development"
    assert production_readiness.production_configuration_issues(good) == []


def test_posix_group_world_permission_gate_still_rejects_nonprivate_volume(tmp_path):
    if os.name != "posix":
        pytest.skip("Actual POSIX mode bits must be tested on a POSIX filesystem")
    good = _settings(tmp_path)
    good.storage_dir.chmod(0o755)
    assert any("STORAGE_DIR permissions" in issue
               for issue in production_readiness.production_configuration_issues(good))
