"""DSO-576 setup check.

Run from the project root with:  uv run python 1-onboarding/check_setup.py

Imports every package the course relies on and prints OK / FAIL for each, then a
final verdict. If everything is OK you'll see "All good!".
"""

from __future__ import annotations

import importlib

# (import name, friendly label) — keep in sync with pyproject.toml dependencies.
PACKAGES = [
    ("pandas", "pandas"),
    ("numpy", "numpy"),
    ("matplotlib", "matplotlib"),
    ("streamlit", "streamlit"),
    ("sqlalchemy", "SQLAlchemy"),
    ("psycopg", "psycopg (v3)"),
    ("requests", "requests"),
    ("openpyxl", "openpyxl"),
]


def main() -> int:
    print("Checking your DSO-576 Python setup...\n")
    failures = []
    width = max(len(label) for _, label in PACKAGES)
    for module, label in PACKAGES:
        try:
            importlib.import_module(module)
            print(f"  {label.ljust(width)}  OK")
        except Exception as exc:  # noqa: BLE001 - we want to report any failure
            print(f"  {label.ljust(width)}  FAIL  ({exc})")
            failures.append(label)

    print()
    if failures:
        print(f"{len(failures)} package(s) failed: {', '.join(failures)}")
        print("Run `uv sync` from the project folder, then run this check again.")
        return 1

    print("All good! Your environment is ready for class.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
