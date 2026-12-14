"""Build bundled gallery thumbnails; preserve original cloud theme images."""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
destination = root / 'assets/theme-previews'
destination.mkdir(parents=True, exist_ok=True)
for source in sorted((root / 'assets/themes').iterdir()):
    if source.suffix.lower() not in {'.png', '.jpg', '.jpeg', '.webp'}:
        continue
    with Image.open(source) as image:
        image = image.convert('RGB')
        image.thumbnail((200, 300), Image.Resampling.LANCZOS)
        image.save(destination / (source.stem + '.jpg'), quality=45, optimize=True)
print('THEME_PREVIEWS', len(list(destination.glob('*.jpg'))), 'BYTES', sum(p.stat().st_size for p in destination.glob('*.jpg')))
