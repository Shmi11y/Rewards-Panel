"""Package the approved 1024px export of icon.svg as a Windows icon (Pillow)."""
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent
SIZES = (16, 20, 24, 32, 40, 48, 64, 128, 256)


if __name__ == "__main__":
    with Image.open(OUT / "icon.png") as source:
        if source.size != (1024, 1024) or source.mode != "RGBA":
            raise ValueError("Export icon.svg as a 1024 × 1024 RGBA PNG first")
        source.save(OUT / "icon.ico", sizes=[(s, s) for s in SIZES])
