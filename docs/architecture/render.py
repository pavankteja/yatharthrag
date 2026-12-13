"""Render architecture.html to docs/architecture.png at 2x.

uv run --with playwright python docs/architecture/render.py
"""
from pathlib import Path

import glob
import os

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "architecture.png"

with sync_playwright() as p:
    # Use any Chromium already in the Playwright cache if this version's own build is missing.
    found = sorted(glob.glob(os.path.expandvars(r"%LOCALAPPDATA%/ms-playwright/chromium-*/chrome-win*/chrome.exe")))
    browser = p.chromium.launch(executable_path=found[-1] if found else None)
    page = browser.new_page(viewport={"width": 1420, "height": 740}, device_scale_factor=2)
    page.goto((HERE / "architecture.html").as_uri())
    page.wait_for_load_state("networkidle")
    page.evaluate("document.fonts.ready")
    page.locator("#d").screenshot(path=str(OUT))
    browser.close()
print(OUT)
