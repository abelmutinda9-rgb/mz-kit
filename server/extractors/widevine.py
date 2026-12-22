import os
import re
from pathlib import Path


def resolve_widevine_device() -> Path:
    # The device file is private and is no longer stored in this repository.
    # Server operators provide it at run time with WIDEVINE_DEVICE_PATH.
    env_path = os.environ.get("WIDEVINE_DEVICE_PATH", "").strip()
    if env_path and Path(env_path).is_file():
        return Path(env_path)
    raise RuntimeError(
        "Widevine CDM device not configured (set WIDEVINE_DEVICE_PATH on the server)"
    )


def extract_widevine_pssh(manifest_text: str) -> str:
    values = [
        value.strip()
        for value in re.findall(
            r"<(?:[\w.-]+:)?pssh\b[^>]*>([^<]+)</(?:[\w.-]+:)?pssh>",
            manifest_text or "",
            re.IGNORECASE,
        )
        if value.strip()
    ]
    if not values:
        raise RuntimeError("DASH manifest does not contain a Widevine PSSH")
    return min(values, key=len)
