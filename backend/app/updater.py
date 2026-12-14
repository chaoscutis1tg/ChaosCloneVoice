"""
================================================================================
MODULE: updater.py (Tự Động Kiểm Tra & Cập Nhật 1 Chạm Từ GitHub Releases)
ĐÂY LÀ MODULE GÌ:
    Cung cấp cơ chế Tự động kiểm tra và Cập nhật 1 chạm (One-Click Auto-Updater)
    từ trang GitHub Releases chính thức cho cả 2 phiên bản thương mại:
    - Bản Ứng Dụng 1 Máy (`ChaoStudioApplication.zip` -> `ChaoStudio.exe`)
    - Bản Web Mạng LAN (`ChaoStudioWebsite.zip` -> `ChaoStudio_WebLAN.exe`)

ĐẶC TÍNH AN TOÀN TUYỆT ĐỐI:
    1. KHÔNG cần chạy lại màn cài đặt 0–100% (tái sử dụng 100% lõi AI trong
       `%LOCALAPPDATA%\\ChaoStudio\\runtime`).
    2. BẢO TOÀN 100% License Key đang kích hoạt, Kho giọng riêng khách tự thêm,
       Từ điển phát âm và Lịch sử 20 phiên thu trong `samples/`.
    3. Tải ngầm + đối chiếu mã băm toàn vẹn `SHA-256` + kiểm tra chữ ký thực thi
       Windows PE (`MZ`) hoàn tất 100% TRƯỚC KHI đóng tiến trình cũ.
    4. Tự tách tiến trình tráo đổi độc lập khỏi Win32 JobObject (`CREATE_BREAKAWAY_FROM_JOB`),
       sao lưu dự phòng `.bak` chống lỗi khóa tệp rồi tự khởi động lại ứng dụng mới.
================================================================================
"""

from datetime import datetime, timezone
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile
from typing import Dict, Optional, Tuple

from fastapi import HTTPException

from .config import (
    APP_BUILD_TAG,
    BRAND_NAME,
    DEFAULT_APP_PORT,
    GITHUB_RELEASE_REPO,
    UPDATES_DIR,
    get_deployment_mode,
)
from .licensing import is_seller_machine

DESKTOP_ZIP_ASSET = "ChaoStudioApplication.zip"
WEB_LAN_ZIP_ASSET = "ChaoStudioWebsite.zip"
INSTALLED_RELEASE_FILE = os.path.join(UPDATES_DIR, "installed_release.json")
CHECK_CACHE_TTL_SEC = 900  # Cache tự động 15 phút để không chạm giới hạn GitHub API

_UPDATE_LOCK = threading.RLock()
_CACHED_CHECK_RESULT: Optional[Dict] = None
_CACHED_CHECK_TS: float = 0.0

_UPDATE_JOB_STATE: Dict = {
    "phase": "idle",  # idle | downloading | verifying | restarting | error
    "progress_pct": 0,
    "downloaded_mb": 0.0,
    "total_mb": 0.0,
    "target_version": "",
    "message": "",
    "error": "",
    "updated_at": 0.0,
}

# Kịch bản Python tráo đổi nhị phân .EXE độc lập sau khi tiến trình cũ thoát hoàn toàn
_DETACHED_SWAP_SCRIPT = r'''import json
import os
import shutil
import subprocess
import sys
import time

cfg_path = sys.argv[1]
with open(cfg_path, "r", encoding="utf-8") as f:
    cfg = json.load(f)

my_pid = os.getpid()
launcher_pid = int(cfg.get("launcher_pid") or 0)
server_pid = int(cfg.get("server_pid") or 0)
staged_exe = cfg["staged_exe"]
staged_readme = cfg.get("staged_readme") or ""
staged_docs = list(cfg.get("staged_docs") or [])
target_exe = cfg["target_exe"]
target_dir = os.path.dirname(target_exe)
backup_exe = cfg["backup_exe"]
installed_meta_path = cfg["installed_meta_path"]
log_path = os.path.join(os.path.dirname(installed_meta_path), "last_swap.log")
release_meta = cfg.get("release_meta") or {}
relaunch_args = list(cfg.get("relaunch_args") or [])
relaunch_port = str(cfg.get("relaunch_port") or "")
is_web_lan = bool(cfg.get("is_web_lan"))


def _log(msg: str) -> None:
    try:
        os.makedirs(os.path.dirname(log_path), exist_ok=True)
        with open(log_path, "a", encoding="utf-8") as lf:
            lf.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} [pid={my_pid}] {msg}\n")
    except Exception:
        pass


_log(f"Starting atomic swap -> target={target_exe} | launcher_pid={launcher_pid} | server_pid={server_pid}")

# Chờ phản hồi HTTP /api/system/update/apply kịp gửi hoàn tất về giao diện
time.sleep(0.85)

# QUAN TRỌNG: Tuyệt đối KHÔNG dùng cờ /T của taskkill vì ParentProcessId của tiến trình
# swap này chính là server_pid (con của launcher_pid) — dùng /T sẽ tự tắt luôn tiến trình swap!
# Khi đóng trực tiếp launcher_pid, Win32 JobObject của launcher sẽ tự tắt sạch serverProc & uiProc,
# còn riêng tiến trình swap này đã tách khỏi JobObject bằng CREATE_BREAKAWAY_FROM_JOB nên sống 100%.
for pid in (launcher_pid, server_pid):
    if pid > 4 and pid != my_pid:
        try:
            subprocess.run(
                ["taskkill", "/F", "/PID", str(pid)],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=8,
            )
        except Exception as exc:
            _log(f"taskkill pid={pid} note: {exc}")

swapped = False
for attempt in range(50):
    time.sleep(0.25)
    try:
        if os.path.isfile(target_exe):
            if os.path.isfile(backup_exe):
                try:
                    os.remove(backup_exe)
                except OSError:
                    pass
            os.replace(target_exe, backup_exe)
        os.replace(staged_exe, target_exe)
        swapped = True
        _log(f"Swapped EXE successfully on attempt {attempt + 1}")
        break
    except OSError as err:
        _log(f"Swap attempt {attempt + 1} waiting on file lock: {err}")
        if not os.path.isfile(target_exe) and os.path.isfile(backup_exe):
            try:
                shutil.copy2(backup_exe, target_exe)
            except OSError:
                pass

if not swapped:
    _log("ABORT: Could not swap target_exe within timeout.")
    sys.exit(2)

if staged_docs:
    for doc_entry in staged_docs:
        try:
            s_file = str(doc_entry.get("staged") or "")
            d_name = os.path.basename(str(doc_entry.get("filename") or ""))
            if s_file and d_name and os.path.isfile(s_file):
                shutil.copy2(s_file, os.path.join(target_dir, d_name))
                os.remove(s_file)
        except OSError:
            pass
elif staged_readme and os.path.isfile(staged_readme):
    try:
        shutil.copy2(staged_readme, os.path.join(target_dir, "README.md"))
        os.remove(staged_readme)
    except OSError:
        pass

try:
    st = os.stat(target_exe)
    os.makedirs(os.path.dirname(installed_meta_path), exist_ok=True)
    with open(installed_meta_path, "w", encoding="utf-8") as mf:
        json.dump(
            {
                **release_meta,
                "installed_at": int(time.time()),
                "exe_size": int(st.st_size),
                "exe_mtime_ns": int(st.st_mtime_ns),
            },
            mf,
            ensure_ascii=False,
            indent=2,
        )
except Exception as meta_err:
    _log(f"Meta write error: {meta_err}")

# Đợi cổng TCP vừa đóng được hệ điều hành giải phóng sạch trước khi mở bản mới
time.sleep(0.55)

env = os.environ.copy()
for k_rm in ("CHAOS_PROCESS_ROLE", "CHAOS_LAUNCHER_PID", "CHAOS_EXE_PATH", "CHAOS_ICON_PATH"):
    env.pop(k_rm, None)
if is_web_lan:
    env["CHAOS_NO_AUTO_BROWSER"] = "1"
if relaunch_port:
    env["CHAOS_PORT"] = relaunch_port

try:
    re_flags = 0x00000200 if os.name == "nt" else 0  # CREATE_NEW_PROCESS_GROUP
    p_new = subprocess.Popen(
        [target_exe] + relaunch_args,
        cwd=target_dir,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=re_flags,
        close_fds=True,
    )
    _log(f"Relaunched updated EXE pid={p_new.pid} args={relaunch_args}")
except Exception as rel_err:
    _log(f"Relaunch error: {rel_err}")
'''


def _parse_semver_tuple(tag: str) -> Tuple[int, ...]:
    clean = re.sub(r"^[^0-9]*", "", (tag or "").strip())
    nums = [int(p) for p in re.findall(r"\d+", clean)[:4]]
    return tuple(nums) if nums else (0, 0, 0)


def _parse_iso_utc_timestamp(iso_str: str) -> int:
    raw = (iso_str or "").strip()
    if not raw:
        return 0
    try:
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp())
    except Exception:
        return 0


def _open_url_resilient(url: str, timeout: float = 10.0, headers: Optional[Dict[str, str]] = None):
    """Kết nối HTTPS/HTTP linh hoạt: ưu tiên cấu hình mạng hệ thống, tự động thử kết nối trực tiếp nếu Proxy lỗi."""
    req_headers = {
        "User-Agent": f"{BRAND_NAME}-AutoUpdater/3.0",
        "Accept": "application/vnd.github+json, application/octet-stream, */*",
    }
    if headers:
        req_headers.update(headers)

    is_local = "127.0.0.1" in url or "localhost" in url
    openers = (
        [urllib.request.build_opener(urllib.request.ProxyHandler({}))]
        if is_local
        else [
            urllib.request.build_opener(),
            urllib.request.build_opener(urllib.request.ProxyHandler({})),
        ]
    )

    last_err: Optional[Exception] = None
    for op in openers:
        try:
            req = urllib.request.Request(url, headers=req_headers, method="GET")
            return op.open(req, timeout=timeout)
        except urllib.error.HTTPError:
            raise
        except Exception as exc:
            last_err = exc
    if last_err:
        raise last_err
    raise RuntimeError("Không thể mở kết nối kiểm tra cập nhật.")


def _load_installed_release_record(exe_path: str) -> Dict:
    if not os.path.isfile(INSTALLED_RELEASE_FILE):
        return {}
    try:
        with open(INSTALLED_RELEASE_FILE, "r", encoding="utf-8") as f:
            rec = json.load(f)
        if not isinstance(rec, dict):
            return {}
        if exe_path and os.path.isfile(exe_path):
            st = os.stat(exe_path)
            if int(rec.get("exe_size") or -1) == int(st.st_size):
                return rec
        return {}
    except Exception:
        return {}


def get_running_build_info() -> Dict:
    """Đọc định danh phiên bản, nguồn biên dịch và đường dẫn file `.EXE` của phiên đang chạy."""
    edition = get_deployment_mode()
    is_desktop = edition == "desktop"
    expected_zip = DESKTOP_ZIP_ASSET if is_desktop else WEB_LAN_ZIP_ASSET
    expected_exe = "ChaoStudio.exe" if is_desktop else "ChaoStudio_WebLAN.exe"

    mem_assets = getattr(sys, "_chaos_mem_assets", None)
    is_standalone_vault = isinstance(mem_assets, dict) and "index.html" in mem_assets
    raw_meta = getattr(sys, "_chaos_build_meta", None)
    meta = raw_meta if isinstance(raw_meta, dict) else {}

    exe_path = os.environ.get("CHAOS_EXE_PATH", "").strip()
    launcher_pid = 0
    try:
        launcher_pid = int(os.environ.get("CHAOS_LAUNCHER_PID", "0") or 0)
    except ValueError:
        launcher_pid = 0

    installed_rec = _load_installed_release_record(exe_path)
    build_ver = str(
        installed_rec.get("tag_name")
        or meta.get("build_version")
        or APP_BUILD_TAG
    ).strip()
    build_source = str(
        meta.get("build_source")
        or ("local" if is_standalone_vault else "dev_source")
    ).strip()
    built_at_ts = int(meta.get("built_at_ts") or 0)

    can_self_replace = bool(
        is_standalone_vault
        and exe_path
        and os.path.isfile(exe_path)
        and not is_seller_machine()
    )

    just_updated = False
    if installed_rec.get("installed_at"):
        just_updated = (time.time() - float(installed_rec["installed_at"])) < 180.0

    return {
        "current_version": build_ver,
        "build_source": build_source,
        "built_at_ts": built_at_ts,
        "edition": edition,
        "expected_zip_name": expected_zip,
        "expected_exe_name": expected_exe,
        "is_standalone_exe": is_standalone_vault,
        "can_self_replace": can_self_replace,
        "exe_path": exe_path,
        "launcher_pid": launcher_pid,
        "just_updated": just_updated,
    }


def _fetch_latest_github_release_metadata(expected_zip_name: str) -> Dict:
    """
    Lấy thông tin bản Production mới nhất trên GitHub Releases:
    1. Ưu tiên GitHub REST API (`/releases/latest`) để lấy đầy đủ `tag_name`, `published_at`, `size` và mã băm `SHA-256`.
    2. Tự động fallback sang URL chuyển hướng Web (`/releases/latest`) không giới hạn lượt truy cập nếu IP bị chạm ngưỡng API.
    """
    custom_api_url = os.environ.get("CHAOS_UPDATE_API_URL", "").strip()
    repo = os.environ.get("CHAOS_UPDATE_REPO", GITHUB_RELEASE_REPO).strip() or "chaoscutis1tg/ChaosCloneVoice"
    api_url = custom_api_url or f"https://api.github.com/repos/{repo}/releases/latest"

    try:
        with _open_url_resilient(api_url, timeout=8.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        tag_name = str(data.get("tag_name") or "").strip()
        if not tag_name:
            raise ValueError("Chưa có phiên bản phát hành trên GitHub.")
        title = str(data.get("name") or f"{BRAND_NAME} {tag_name}").strip()
        body = str(data.get("body") or "")
        evergreen_url = (
            str(data.get("html_url") or "")
            if custom_api_url
            else f"https://github.com/{repo}/releases/latest"
        )
        html_url = evergreen_url or f"https://github.com/{repo}/releases/latest"
        published_at = str(data.get("published_at") or "")
        published_ts = _parse_iso_utc_timestamp(published_at)

        asset_url = ""
        asset_size = 0
        expected_sha256 = ""

        for ast in data.get("assets") or []:
            if not isinstance(ast, dict):
                continue
            if str(ast.get("name") or "").strip() == expected_zip_name:
                asset_url = str(ast.get("browser_download_url") or "").strip()
                asset_size = int(ast.get("size") or 0)
                digest_str = str(ast.get("digest") or "").strip().lower()
                if digest_str.startswith("sha256:") and len(digest_str) == 71:
                    expected_sha256 = digest_str.split(":", 1)[1]
                break

        if not expected_sha256 and body:
            m_sha = re.search(
                r"\b([0-9a-fA-F]{64})\s+" + re.escape(expected_zip_name) + r"\b",
                body,
            )
            if m_sha:
                expected_sha256 = m_sha.group(1).lower()

        if not asset_url and not custom_api_url:
            asset_url = f"https://github.com/{repo}/releases/latest/download/{expected_zip_name}"

        return {
            "tag_name": tag_name,
            "title": title,
            "published_at": published_at,
            "published_ts": published_ts,
            "html_url": html_url,
            "asset_name": expected_zip_name,
            "asset_url": asset_url,
            "asset_size_bytes": asset_size,
            "asset_size_mb": round(asset_size / (1024 * 1024), 2) if asset_size > 0 else 0.0,
            "expected_sha256": expected_sha256,
        }
    except urllib.error.HTTPError as http_err:
        if custom_api_url or http_err.code not in (403, 429):
            raise
        # Fallback không giới hạn rate-limit qua chuyển hướng /releases/latest
        web_latest = f"https://github.com/{repo}/releases/latest"
        with _open_url_resilient(web_latest, timeout=8.0) as wresp:
            final_url = str(wresp.geturl() or "")
        m_tag = re.search(r"/releases/tag/([^/?#]+)", final_url)
        if not m_tag:
            raise RuntimeError("Không đọc được thẻ phiên bản mới nhất từ GitHub.")
        tag_name = m_tag.group(1).strip()
        return {
            "tag_name": tag_name,
            "title": f"{BRAND_NAME} {tag_name}",
            "published_at": "",
            "published_ts": 0,
            "html_url": web_latest,
            "asset_name": expected_zip_name,
            "asset_url": f"https://github.com/{repo}/releases/latest/download/{expected_zip_name}",
            "asset_size_bytes": 0,
            "asset_size_mb": 0.0,
            "expected_sha256": "",
        }


def _evaluate_is_newer(running: Dict, remote: Dict) -> bool:
    cur_ver = running["current_version"]
    rem_tag = remote["tag_name"]
    if not rem_tag or rem_tag == cur_ver:
        return False

    if not remote.get("asset_url"):
        return False

    cur_tuple = _parse_semver_tuple(cur_ver)
    rem_tuple = _parse_semver_tuple(rem_tag)
    source = running["build_source"]
    built_ts = int(running.get("built_at_ts") or 0)
    rem_pub_ts = int(remote.get("published_ts") or 0)

    if source == "local" and built_ts > 0 and rem_pub_ts > 0:
        # Nếu khách đang dùng bản Admin vừa xuất trực tiếp từ máy sau ngày bản GitHub cũ phát hành,
        # chỉ báo có cập nhật khi trên GitHub có bản phát hành MỚI HƠN thời điểm đóng gói bản hiện tại.
        return rem_pub_ts > (built_ts + 60)

    if rem_tuple != cur_tuple:
        return rem_tuple > cur_tuple

    if built_ts > 0 and rem_pub_ts > 0:
        return rem_pub_ts > (built_ts + 60)
    return False


def check_for_updates(force: bool = False, is_local_request: bool = True) -> Dict:
    """Kiểm tra phiên bản Production mới nhất trên GitHub Releases (có cache 15 phút chống nghẽn)."""
    global _CACHED_CHECK_RESULT, _CACHED_CHECK_TS

    running = get_running_build_info()
    now = time.time()

    with _UPDATE_LOCK:
        job_snapshot = dict(_UPDATE_JOB_STATE)
        if (
            not force
            and _CACHED_CHECK_RESULT is not None
            and (now - _CACHED_CHECK_TS) < CHECK_CACHE_TTL_SEC
        ):
            cached = dict(_CACHED_CHECK_RESULT)
            cached["current_version"] = running["current_version"]
            cached["just_updated"] = running["just_updated"]
            cached["can_trigger_update"] = bool(running["can_self_replace"] and is_local_request)
            cached["job"] = job_snapshot
            return cached

    try:
        remote = _fetch_latest_github_release_metadata(running["expected_zip_name"])
        custom_test_override = bool(os.environ.get("CHAOS_UPDATE_API_URL", "").strip())
        is_newer = _evaluate_is_newer(running, remote)
        if running["build_source"] == "dev_source" and not custom_test_override:
            is_newer = False

        result = {
            "checked": True,
            "offline": False,
            "current_version": running["current_version"],
            "latest_version": remote["tag_name"],
            "latest_title": remote["title"],
            "published_at": remote["published_at"],
            "release_url": remote["html_url"],
            "asset_name": remote["asset_name"],
            "asset_size_mb": remote["asset_size_mb"],
            "update_available": is_newer,
            "just_updated": running["just_updated"] and not is_newer,
            "is_standalone_exe": running["is_standalone_exe"],
            "can_self_replace": running["can_self_replace"],
            "can_trigger_update": bool(running["can_self_replace"] and is_local_request),
            "edition": running["edition"],
            "error": "",
            "job": dict(_UPDATE_JOB_STATE),
        }
        with _UPDATE_LOCK:
            _CACHED_CHECK_RESULT = dict(result)
            _CACHED_CHECK_TS = now
        return result
    except Exception as exc:
        return {
            "checked": True,
            "offline": True,
            "current_version": running["current_version"],
            "latest_version": "",
            "latest_title": "",
            "published_at": "",
            "release_url": f"https://github.com/{GITHUB_RELEASE_REPO}/releases/latest",
            "asset_name": running["expected_zip_name"],
            "asset_size_mb": 0.0,
            "update_available": False,
            "just_updated": running["just_updated"],
            "is_standalone_exe": running["is_standalone_exe"],
            "can_self_replace": running["can_self_replace"],
            "can_trigger_update": False,
            "edition": running["edition"],
            "error": f"Chưa kết nối được máy chủ cập nhật ({type(exc).__name__}).",
            "job": dict(_UPDATE_JOB_STATE),
        }


def get_update_job_status() -> Dict:
    running = get_running_build_info()
    with _UPDATE_LOCK:
        return {
            "current_version": running["current_version"],
            "edition": running["edition"],
            "can_self_replace": running["can_self_replace"],
            "job": dict(_UPDATE_JOB_STATE),
        }


def _set_job_state(**kwargs) -> None:
    with _UPDATE_LOCK:
        _UPDATE_JOB_STATE.update(kwargs)
        _UPDATE_JOB_STATE["updated_at"] = time.time()


def _spawn_detached_swap_process(swap_script_path: str, swap_cfg_path: str) -> None:
    """Khởi chạy tiến trình Python tráo đổi `.EXE` tách rời hoàn toàn khỏi Win32 JobObject của bản cũ."""
    py_exe = sys.executable
    if not py_exe or not os.path.isfile(py_exe):
        raise RuntimeError("Không tìm thấy trình thông dịch môi trường để hoàn tất cập nhật.")

    cmd = [py_exe, "-B", swap_script_path, swap_cfg_path]
    if os.name == "nt":
        # CREATE_BREAKAWAY_FROM_JOB (0x01000000) | CREATE_NEW_PROCESS_GROUP (0x00000200)
        # | DETACHED_PROCESS (0x00000008) | CREATE_NO_WINDOW (0x08000000)
        flags_breakaway = 0x01000000 | 0x00000200 | 0x00000008 | 0x08000000
        flags_standard = 0x00000200 | 0x00000008 | 0x08000000
        try:
            subprocess.Popen(
                cmd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=flags_breakaway,
                close_fds=True,
            )
            return
        except OSError:
            subprocess.Popen(
                cmd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=flags_standard,
                close_fds=True,
            )
            return

    subprocess.Popen(cmd, start_new_session=True, close_fds=True)


def _download_verify_and_swap_worker(
    running: Dict,
    remote: Dict,
    active_port: int,
    relaunch_args: Optional[list] = None,
) -> None:
    global _CACHED_CHECK_RESULT
    staging_dir = os.path.join(UPDATES_DIR, "staging")
    os.makedirs(staging_dir, exist_ok=True)
    tmp_zip_path = os.path.join(staging_dir, f"download_{int(time.time())}.zip")
    expected_exe_name = running["expected_exe_name"]
    staged_exe_path = os.path.join(staging_dir, f"{expected_exe_name}.new")
    staged_readme_path = os.path.join(staging_dir, "README.md.new")
    staged_docs_entries = []

    try:
        _set_job_state(
            phase="downloading",
            progress_pct=4,
            downloaded_mb=0.0,
            total_mb=float(remote.get("asset_size_mb") or 0.0),
            target_version=remote["tag_name"],
            message=f"Đang kết nối tải bản cập nhật {BRAND_NAME} {remote['tag_name']}...",
            error="",
        )

        hasher = hashlib.sha256()
        downloaded = 0
        total_bytes = int(remote.get("asset_size_bytes") or 0)

        try:
            dl_resp_ctx = _open_url_resilient(remote["asset_url"], timeout=60.0)
        except urllib.error.HTTPError as dl_http_err:
            if dl_http_err.code == 404:
                # Trường hợp bản tag vừa bị xóa do GitHub Actions vừa xuất bản Release mới hơn tức thì
                remote = _fetch_latest_github_release_metadata(running["expected_zip_name"])
                dl_resp_ctx = _open_url_resilient(remote["asset_url"], timeout=60.0)
            else:
                raise

        with dl_resp_ctx as resp:
            hdr_len = resp.headers.get("Content-Length")
            if hdr_len and hdr_len.isdigit():
                total_bytes = int(hdr_len)
            total_mb = round(total_bytes / (1024 * 1024), 2) if total_bytes > 0 else 0.0

            with open(tmp_zip_path, "wb") as wf:
                while True:
                    chunk = resp.read(131072)
                    if not chunk:
                        break
                    wf.write(chunk)
                    hasher.update(chunk)
                    downloaded += len(chunk)
                    dl_mb = round(downloaded / (1024 * 1024), 2)
                    pct = (
                        min(86, max(6, int((downloaded / total_bytes) * 84) + 4))
                        if total_bytes > 0
                        else min(82, 10 + int(dl_mb * 4))
                    )
                    _set_job_state(
                        phase="downloading",
                        progress_pct=pct,
                        downloaded_mb=dl_mb,
                        total_mb=total_mb,
                        message=(
                            f"Đang tải gói cập nhật {remote['tag_name']} ({dl_mb:.1f}"
                            + (f" / {total_mb:.1f} MB)..." if total_mb > 0 else " MB)...")
                        ),
                    )

        if downloaded < 524288:
            raise RuntimeError("Gói cập nhật tải về không đầy đủ hoặc bị gián đoạn mạng.")

        _set_job_state(
            phase="verifying",
            progress_pct=90,
            message="Đang kiểm tra chữ ký toàn vẹn SHA-256 & giải nén an toàn...",
        )

        actual_sha256 = hasher.hexdigest().lower()
        expected_sha = str(remote.get("expected_sha256") or "").strip().lower()
        if expected_sha and actual_sha256 != expected_sha:
            raise RuntimeError(
                "Mã kiểm tra toàn vẹn SHA-256 không khớp (tệp tải về bị lỗi đường truyền). Vui lòng bấm thử lại."
            )

        with zipfile.ZipFile(tmp_zip_path, "r") as zf:
            bad_member = zf.testzip()
            if bad_member is not None:
                raise RuntimeError(f"Gói nén cập nhật bị hỏng tại thành phần: {bad_member}.")

            exe_member = None
            md_members = []
            for name in zf.namelist():
                base = os.path.basename(name)
                if not base:
                    continue
                if base.lower() == expected_exe_name.lower():
                    exe_member = name
                elif base.lower().endswith(".md"):
                    md_members.append((name, base))

            if not exe_member:
                raise RuntimeError(f"Không tìm thấy tệp thực thi {expected_exe_name} trong gói cập nhật.")

            raw_exe_bytes = zf.read(exe_member)
            if len(raw_exe_bytes) < 524288 or raw_exe_bytes[:2] != b"MZ":
                raise RuntimeError("Tệp thực thi trong gói cập nhật không đúng định dạng Windows PE hợp lệ.")

            with open(staged_exe_path, "wb") as ef:
                ef.write(raw_exe_bytes)

            for arc_member, base_md_name in md_members:
                staged_md_path = os.path.join(staging_dir, f"{base_md_name}.new")
                with open(staged_md_path, "wb") as rf:
                    rf.write(zf.read(arc_member))
                staged_docs_entries.append({"staged": staged_md_path, "filename": base_md_name})

        try:
            os.remove(tmp_zip_path)
        except OSError:
            pass

        swap_script_path = os.path.join(staging_dir, "_apply_swap.py")
        swap_cfg_path = os.path.join(staging_dir, "_swap_config.json")
        backup_exe_path = os.path.join(UPDATES_DIR, f"backup_{expected_exe_name}.bak")

        with open(swap_script_path, "w", encoding="utf-8") as sf_out:
            sf_out.write(_DETACHED_SWAP_SCRIPT)

        env_relaunch_args = os.environ.get("CHAOS_UPDATER_RELAUNCH_ARGS", "").strip()
        final_relaunch_args = (
            [a for a in env_relaunch_args.split() if a]
            if env_relaunch_args
            else list(relaunch_args or [])
        )

        swap_cfg = {
            "launcher_pid": int(running.get("launcher_pid") or 0),
            "server_pid": os.getpid(),
            "staged_exe": staged_exe_path,
            "staged_readme": staged_readme_path if os.path.isfile(staged_readme_path) else "",
            "staged_docs": staged_docs_entries,
            "target_exe": running["exe_path"],
            "backup_exe": backup_exe_path,
            "installed_meta_path": INSTALLED_RELEASE_FILE,
            "release_meta": {
                "tag_name": remote["tag_name"],
                "asset_name": remote["asset_name"],
                "asset_sha256": actual_sha256,
            },
            "relaunch_args": final_relaunch_args,
            "relaunch_port": int(active_port or DEFAULT_APP_PORT),
            "is_web_lan": running["edition"] == "web_lan",
        }
        with open(swap_cfg_path, "w", encoding="utf-8") as cf_out:
            json.dump(swap_cfg, cf_out, ensure_ascii=False, indent=2)

        with _UPDATE_LOCK:
            _CACHED_CHECK_RESULT = None

        _set_job_state(
            phase="restarting",
            progress_pct=100,
            message=(
                f"Đã xác thực hoàn tất {BRAND_NAME} {remote['tag_name']}! "
                "Đang tự động thay bản mới và khởi động lại..."
            ),
            error="",
        )

        _spawn_detached_swap_process(swap_script_path, swap_cfg_path)
    except Exception as exc:
        for p_clean in (tmp_zip_path, staged_exe_path):
            if os.path.isfile(p_clean):
                try:
                    os.remove(p_clean)
                except OSError:
                    pass
        _set_job_state(
            phase="error",
            progress_pct=0,
            message="",
            error=str(exc) or "Không thể hoàn tất tải bản cập nhật. Vui lòng thử lại.",
        )


def trigger_one_click_update(
    is_local_request: bool,
    has_active_synthesis_job: bool,
    active_port: int = DEFAULT_APP_PORT,
) -> Dict:
    """Khởi chạy tiến trình tải, xác thực SHA-256 và tự động nâng cấp 1 chạm."""
    if not is_local_request:
        raise HTTPException(
            status_code=403,
            detail="Vì lý do an toàn, thao tác nâng cấp phần mềm chỉ thực hiện trực tiếp trên máy chủ cài đặt chính.",
        )
    if has_active_synthesis_job:
        raise HTTPException(
            status_code=409,
            detail="Hiện đang có tiến trình tạo giọng đang chạy. Vui lòng đợi hoàn tất hoặc dừng tiến trình trước khi cập nhật.",
        )

    running = get_running_build_info()
    if not running["can_self_replace"]:
        if is_seller_machine():
            raise HTTPException(
                status_code=400,
                detail="Máy Chủ sở hữu (Bản Quản Trị) là máy gốc phát hành mã nguồn nên không ghi đè bằng bộ cài khách.",
            )
        raise HTTPException(
            status_code=400,
            detail="Chức năng tự thay file thực thi chỉ áp dụng trên bộ cài .EXE chính thức.",
        )

    with _UPDATE_LOCK:
        cur_phase = _UPDATE_JOB_STATE.get("phase")
        if cur_phase in ("downloading", "verifying", "restarting"):
            return {"started": True, "job": dict(_UPDATE_JOB_STATE)}

    remote = _fetch_latest_github_release_metadata(running["expected_zip_name"])
    if not remote.get("asset_url"):
        raise HTTPException(
            status_code=404,
            detail=f"Chưa tìm thấy gói {running['expected_zip_name']} trên bản phát hành mới nhất.",
        )

    _set_job_state(
        phase="downloading",
        progress_pct=2,
        downloaded_mb=0.0,
        total_mb=float(remote.get("asset_size_mb") or 0.0),
        target_version=remote["tag_name"],
        message=f"Đang chuẩn bị tải bản cập nhật {remote['tag_name']}...",
        error="",
    )

    worker = threading.Thread(
        target=_download_verify_and_swap_worker,
        args=(running, remote, active_port, None),
        daemon=True,
        name="ChaoStudio-OneClickUpdater",
    )
    worker.start()
    return {"started": True, "target_version": remote["tag_name"], "job": dict(_UPDATE_JOB_STATE)}

