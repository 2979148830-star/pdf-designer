"""Download public model assets during image build, never on a user's request.

U2NetP: https://github.com/danielgatis/rembg (MIT)
Colorization: https://github.com/richzhang/colorization (BSD-2-Clause)
"""
from __future__ import annotations

import hashlib
import os
import urllib.request
from pathlib import Path

MODEL_DIR = Path(os.getenv('PDF_TOOLBOX_IMAGE_MODEL_DIR', str(Path(__file__).parent / 'models')))
RAW = 'https://raw.githubusercontent.com/richzhang/colorization/caffe/'
ASSETS = [
    ('u2netp.onnx', ['https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx'], 'md5:8e83ca70e441ab06c318d82300c84806', 4_000_000),
    ('colorization_deploy_v2.prototxt', [RAW + 'colorization/models/colorization_deploy_v2.prototxt'], None, 1000),
    ('pts_in_hull.npy', [RAW + 'colorization/resources/pts_in_hull.npy'], None, 2000),
    ('colorization_release_v2.caffemodel', [
        'https://hf-mirror.com/spaces/BilalSardar/Black-N-White-To-Color/resolve/main/colorization_release_v2.caffemodel',
        'https://dl.opencv.org/models/colorization_release_v2.caffemodel',
        'https://huggingface.co/spaces/BilalSardar/Black-N-White-To-Color/resolve/main/colorization_release_v2.caffemodel',
    ], 'sha1:21e61293a3fa6747308171c11b6dd18a68a26e7f', 100_000_000),
    ('COLORIZATION_LICENSE.txt', [RAW + 'LICENSE'], None, 100),
    ('REMBG_LICENSE.txt', ['https://raw.githubusercontent.com/danielgatis/rembg/v2.0.69/LICENSE.txt'], None, 100),
]


def valid(path, digest, minimum):
    if not path.is_file() or path.stat().st_size < minimum:
        return False
    if not digest:
        return True
    algorithm, expected = digest.split(':', 1)
    checksum = hashlib.new(algorithm)
    with path.open('rb') as source:
        while chunk := source.read(1024 * 1024):
            checksum.update(chunk)
    return checksum.hexdigest() == expected


def main():
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name, urls, digest, minimum in ASSETS:
        target = MODEL_DIR / name
        if valid(target, digest, minimum):
            continue
        temporary = target.with_suffix(target.suffix + '.part')
        errors = []
        for url in urls:
            try:
                request = urllib.request.Request(url, headers={'User-Agent': 'PDF-Toolbox-Model-Installer/1.0'})
                with urllib.request.urlopen(request, timeout=180) as response, temporary.open('wb') as output:
                    while chunk := response.read(1024 * 1024):
                        output.write(chunk)
                if not valid(temporary, digest, minimum):
                    raise RuntimeError('模型内容或校验值不符合预期')
                temporary.replace(target)
                print('MODEL_READY', name, target.stat().st_size)
                break
            except Exception as exc:
                errors.append(str(exc))
                temporary.unlink(missing_ok=True)
        else:
            raise RuntimeError(f'无法下载 {name}: ' + '; '.join(errors))


if __name__ == '__main__':
    main()
