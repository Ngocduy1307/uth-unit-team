"""Cross-platform regular-file guards for protected evidence storage.

Linux production additionally requires private POSIX volumes. Windows local
development checks reparse points and file identity where O_NOFOLLOW is absent;
these checks are not a replacement for an audited Windows production ACL policy.
"""
from __future__ import annotations

import errno
import os
import stat
from pathlib import Path


def is_link_or_reparse(stat_result) -> bool:
    """Reject POSIX links and Windows reparse points, including junctions."""
    return stat.S_ISLNK(stat_result.st_mode) or bool(
        getattr(stat_result, "st_file_attributes", 0)
        & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
    )


def _regular_stat(path: Path):
    info = path.lstat()
    if is_link_or_reparse(info) or not stat.S_ISREG(info.st_mode):
        raise OSError(errno.EINVAL, "Evidence is not a regular non-link file")
    return info


def open_regular_readonly(path: Path) -> int:
    """Return an owned binary read-only descriptor after identity checks.

    O_NOFOLLOW is used when available. Compare the original directory entry,
    opened descriptor and current entry before consuming bytes. The parent
    directory must still be controlled by the service account.
    """
    path = Path(path)
    before = _regular_stat(path)
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0))
    try:
        opened = os.fstat(fd)
        after = _regular_stat(path)
        if (not stat.S_ISREG(opened.st_mode)
                or not os.path.samestat(before, opened)
                or not os.path.samestat(after, opened)):
            raise OSError(errno.EINVAL, "Evidence file identity changed during open")
        return fd
    except BaseException:
        os.close(fd)
        raise


def _is_windows() -> bool:
    return os.name == "nt"


def remove_processing_copy(path: Path) -> None:
    """Delete only a service-generated temporary copy, never original evidence.

    On Windows the read-only attribute must be removed before deletion. A
    link/reparse point is never chmod'ed. POSIX keeps its normal unlink semantics.
    """
    path = Path(path)
    try:
        path.unlink(missing_ok=True)
        return
    except PermissionError:
        if not _is_windows():
            raise
    try:
        _regular_stat(path)
    except FileNotFoundError:
        return
    path.chmod(stat.S_IREAD | stat.S_IWRITE)
    path.unlink(missing_ok=True)
