"""Image processors for the dedicated image tab. No runtime model downloads."""
from __future__ import annotations

import math
import os
import shutil
import threading
from pathlib import Path
from typing import Any

from PIL import Image, ImageColor, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

from processors import ProcessingError, cjk_font_path, safe_stem

IMAGE_TOOL_NAMES = {
    'image-compress': '图片压缩', 'image-convert': '格式转换', 'image-resize': '调整尺寸',
    'image-crop': '图片裁剪', 'image-rotate': '旋转与翻转', 'image-stitch': '图片拼接',
    'image-cutout': '智能抠图', 'image-remove-watermark': '去水印', 'image-erase': '消除笔',
    'image-enhance': '画质修复', 'image-restore': '老照片修复', 'image-watermark': '图片水印',
    'image-text': '添加文字', 'image-filter': '滤镜与调色', 'image-border': '边框与留白',
    'image-grid': '九宫格切图', 'image-id-photo': '证件照制作', 'image-scan': '文档扫描增强',
    'image-ocr': '图片提取文字', 'image-redact': '打码与模糊',
}
BATCH_TOOLS = {'image-compress', 'image-convert', 'image-resize', 'image-rotate', 'image-stitch',
               'image-enhance', 'image-watermark', 'image-filter', 'image-border', 'image-ocr'}
MAX_IMAGE_PIXELS = 25_000_000
MAX_OUTPUT_PIXELS = 40_000_000
MAX_BATCH_PIXELS = 80_000_000
MODEL_DIR = Path(os.getenv('PDF_TOOLBOX_IMAGE_MODEL_DIR', str(Path(__file__).parent / 'models')))
_model_lock = threading.Lock()
_cutout_session = None
_color_net = None


def number(params, key, default, low, high):
    try:
        value = float(params.get(key, default))
    except (TypeError, ValueError) as exc:
        raise ProcessingError(f'{key} 参数无效') from exc
    if not math.isfinite(value) or not low <= value <= high:
        raise ProcessingError(f'{key} 必须介于 {low:g} 与 {high:g} 之间')
    return value


def choice(params, key, default, allowed):
    value = params.get(key, default)
    if value not in allowed:
        raise ProcessingError(f'{key} 选项无效')
    return value


def color(value, default='#ffffff'):
    try:
        return ImageColor.getrgb(str(value or default))[:3]
    except ValueError as exc:
        raise ProcessingError('颜色格式无效，请填写 #RRGGBB') from exc


def check_size(width, height, maximum=MAX_OUTPUT_PIXELS):
    if width < 1 or height < 1 or width > 20000 or height > 20000 or width * height > maximum:
        raise ProcessingError('图片尺寸过大或无效，请降低尺寸、放大倍数或减少图片数量')


def load_image(path):
    try:
        with Image.open(path) as source:
            check_size(*source.size, MAX_IMAGE_PIXELS)
            return ImageOps.exif_transpose(source).convert('RGBA')
    except ProcessingError:
        raise
    except Exception as exc:
        raise ProcessingError('无法读取图片，请使用完整的JPG、PNG或WEBP文件') from exc


def rgb(image, background=(255, 255, 255)):
    base = Image.new('RGB', image.size, background)
    base.paste(image, mask=image.getchannel('A') if image.mode == 'RGBA' else None)
    return base


def save_image(image, target, fmt='png', quality=92, dpi=None):
    check_size(*image.size)
    output = target.parent / (target.name + '.' + fmt)
    options = {'dpi': (dpi, dpi)} if dpi else {}
    if fmt == 'jpg':
        rgb(image).save(output, 'JPEG', quality=quality, optimize=True, progressive=True, **options)
    elif fmt == 'webp':
        image.save(output, 'WEBP', quality=quality, method=6)
    else:
        image.save(output, 'PNG', optimize=True, **options)
    return output


def box(region, size):
    if not isinstance(region, dict):
        raise ProcessingError('选区参数无效')
    x = number(region, 'x', 0, 0, 1)
    y = number(region, 'y', 0, 0, 1)
    w = number(region, 'width', 1, 0.001, 1)
    h = number(region, 'height', 1, 0.001, 1)
    if x + w > 1.001 or y + h > 1.001:
        raise ProcessingError('选区不能超出图片范围')
    width, height = size
    result = (round(x * width), round(y * height), min(width, round((x + w) * width)), min(height, round((y + h) * height)))
    if result[2] <= result[0] or result[3] <= result[1]:
        raise ProcessingError('选区太小，请重新选择')
    return result


def mask_image(params, size, required=True):
    mask = Image.new('L', size, 0)
    draw = ImageDraw.Draw(mask)
    regions = params.get('regions', [])
    strokes = params.get('strokes', [])
    if not isinstance(regions, list) or len(regions) > 20 or not isinstance(strokes, list) or len(strokes) > 50:
        raise ProcessingError('选区或笔画数量超出限制')
    for region in regions:
        left, top, right, bottom = box(region, size)
        draw.rectangle((left, top, right - 1, bottom - 1), fill=255)
    count = 0
    for stroke in strokes:
        if not isinstance(stroke, dict) or not isinstance(stroke.get('points'), list):
            raise ProcessingError('涂抹参数无效')
        brush = max(1, round(number(stroke, 'size', .04, .002, .3) * size[0]))
        points = []
        for point in stroke['points']:
            count += 1
            if count > 2000 or not isinstance(point, dict):
                raise ProcessingError('涂抹过多，请减少笔画')
            points.append((round(number(point, 'x', 0, 0, 1) * (size[0] - 1)), round(number(point, 'y', 0, 0, 1) * (size[1] - 1))))
        if points:
            draw.line(points, fill=255, width=brush, joint='curve')
            for x, y in points:
                draw.ellipse((x - brush / 2, y - brush / 2, x + brush / 2, y + brush / 2), fill=255)
    if required and mask.getbbox() is None:
        raise ProcessingError('请先框选或涂抹需要处理的区域')
    return mask


def cv_modules():
    try:
        import cv2
        import numpy as np
        cv2.setNumThreads(1)
        return cv2, np
    except ImportError as exc:
        raise ProcessingError('图片处理组件未安装，请部署新版后端') from exc


def inpaint(image, mask, radius):
    cv2, np = cv_modules()
    if mask.getbbox() is None:
        return image
    values = np.asarray(mask)
    if np.count_nonzero(values) > values.size * .4:
        raise ProcessingError('修补范围过大，请将选区缩小至图片的40%以内')
    # Work on the selected bounding region with context; preserve pixels outside it.
    left, top, right, bottom = mask.getbbox()
    margin = max(32, int(radius * 6))
    roi = (max(0, left - margin), max(0, top - margin), min(image.width, right + margin), min(image.height, bottom + margin))
    patch = image.crop(roi)
    bgr = cv2.cvtColor(np.asarray(rgb(patch)), cv2.COLOR_RGB2BGR)
    restored = cv2.inpaint(bgr, np.asarray(mask.crop(roi)), radius, cv2.INPAINT_TELEA)
    result = Image.fromarray(cv2.cvtColor(restored, cv2.COLOR_BGR2RGB)).convert('RGBA')
    result.putalpha(patch.getchannel('A'))
    output = image.copy()
    output.paste(result, roi[:2])
    return output


def cutout(image, feather=1):
    global _cutout_session
    cv2, np = cv_modules()
    path = MODEL_DIR / 'u2netp.onnx'
    if not path.is_file():
        raise ProcessingError('抠图模型未安装，请先运行prepare_image_models.py或部署新版镜像')
    try:
        import onnxruntime as ort
        with _model_lock:
            if _cutout_session is None:
                options = ort.SessionOptions()
                options.intra_op_num_threads = 1
                options.inter_op_num_threads = 1
                _cutout_session = ort.InferenceSession(str(path), sess_options=options, providers=['CPUExecutionProvider'])
            # U2NetP preprocessing matches the model's reference implementation.
            resized = np.asarray(rgb(image).resize((320, 320), Image.Resampling.LANCZOS), dtype=np.float32)
            resized /= max(float(resized.max()), 1.0)
            normalized = (resized - np.array([.485, .456, .406], dtype=np.float32)) / np.array([.229, .224, .225], dtype=np.float32)
            batch = normalized.transpose(2, 0, 1)[None].astype(np.float32)
            prediction = _cutout_session.run(None, {_cutout_session.get_inputs()[0].name: batch})[0][0, 0]
        span = float(prediction.max() - prediction.min())
        if not math.isfinite(span) or span < 1e-8:
            raise ProcessingError('未能识别图片主体，请更换背景清晰的图片')
        mask = Image.fromarray(np.clip((prediction - prediction.min()) / span * 255, 0, 255).astype('uint8')).resize(image.size, Image.Resampling.LANCZOS)
        if feather:
            mask = mask.filter(ImageFilter.GaussianBlur(feather))
        from PIL import ImageChops
        output = image.copy()
        output.putalpha(ImageChops.multiply(mask, image.getchannel('A')))
        return output
    except ProcessingError:
        raise
    except Exception as exc:
        raise ProcessingError('抠图模型运行失败，请检查模型和ONNX Runtime安装') from exc


def colorize(image):
    global _color_net
    cv2, np = cv_modules()
    required = ['colorization_deploy_v2.prototxt', 'colorization_release_v2.caffemodel', 'pts_in_hull.npy']
    if not all((MODEL_DIR / name).is_file() for name in required):
        raise ProcessingError('黑白上色模型未安装，请运行prepare_image_models.py安装模型')
    with _model_lock:
        if _color_net is None:
            _color_net = cv2.dnn.readNetFromCaffe(str(MODEL_DIR / required[0]), str(MODEL_DIR / required[1]))
            points = np.load(MODEL_DIR / required[2], allow_pickle=False).transpose().reshape(2, 313, 1, 1).astype(np.float32)
            _color_net.getLayer(_color_net.getLayerId('class8_ab')).blobs = [points]
            _color_net.getLayer(_color_net.getLayerId('conv8_313_rh')).blobs = [np.full((1, 313), 2.606, dtype=np.float32)]
        grayscale = ImageOps.grayscale(rgb(image))
        small = grayscale.resize((224, 224))
        lab_small = cv2.cvtColor(np.asarray(small.convert('RGB'), dtype=np.float32) / 255, cv2.COLOR_RGB2LAB)
        _color_net.setInput(cv2.dnn.blobFromImage(lab_small[:, :, 0] - 50))
        ab = _color_net.forward()[0].transpose(1, 2, 0)
    lab = cv2.cvtColor(np.asarray(grayscale.convert('RGB'), dtype=np.float32) / 255, cv2.COLOR_RGB2LAB)
    lab[:, :, 1:] = cv2.resize(ab, image.size)
    output = Image.fromarray(np.clip(cv2.cvtColor(lab, cv2.COLOR_LAB2RGB) * 255, 0, 255).astype('uint8')).convert('RGBA')
    output.putalpha(image.getchannel('A'))
    return output


def enhance(image, params, old=False):
    cv2, np = cv_modules()
    denoise = number(params, 'denoise', 5, 0, 20)
    alpha = image.getchannel('A')
    data = np.asarray(rgb(image))
    if denoise > 0:
        data = cv2.bilateralFilter(data, 5, denoise * 4, 5)
    if old:
        lab = cv2.cvtColor(data, cv2.COLOR_RGB2LAB)
        lab[:, :, 0] = cv2.createCLAHE(clipLimit=2, tileGridSize=(8, 8)).apply(lab[:, :, 0])
        data = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
    output = Image.fromarray(data).convert('RGBA')
    output.putalpha(alpha)
    output = output.filter(ImageFilter.UnsharpMask(radius=1.2, percent=round(number(params, 'sharpen', 80, 0, 200)), threshold=3))
    if old:
        output = inpaint(output, mask_image(params, output.size, required=False), 3)
        if params.get('colorize'):
            output = colorize(output)
    scale = choice(params, 'upscale', 1, {1, 2, 4})
    check_size(output.width * scale, output.height * scale)
    return output.resize((output.width * scale, output.height * scale), Image.Resampling.LANCZOS) if scale != 1 else output


def text_or_watermark(image, params, mark=None):
    if mark is None:
        text = str(params.get('text') or '').strip()
        if not text or len(text) > 200:
            raise ProcessingError('请输入1至200字的文字')
        size = max(8, round(image.width * number(params, 'fontSize', 5, 1, 20) / 100))
        font = ImageFont.truetype(str(cjk_font_path()), size)
        probe = ImageDraw.Draw(Image.new('RGBA', (1, 1)))
        bounds = probe.multiline_textbbox((0, 0), text, font=font, spacing=size // 4)
        check_size(bounds[2] - bounds[0] + 8, bounds[3] - bounds[1] + 8)
        mark = Image.new('RGBA', (bounds[2] - bounds[0] + 8, bounds[3] - bounds[1] + 8))
        ImageDraw.Draw(mark).multiline_text((4 - bounds[0], 4 - bounds[1]), text, font=font, fill=color(params.get('color')), spacing=size // 4)
    else:
        width = max(1, round(image.width * number(params, 'markWidth', 25, 5, 80) / 100))
        height = max(1, round(width * mark.height / mark.width))
        check_size(width, height)
        mark = mark.resize((width, height), Image.Resampling.LANCZOS)
    # Fit long text within the image rather than silently clipping it.
    mark.thumbnail((max(1, int(image.width * .94)), max(1, int(image.height * .94))), Image.Resampling.LANCZOS)
    opacity = number(params, 'opacity', 65, 0, 100) / 100
    mark.putalpha(mark.getchannel('A').point(lambda value: round(value * opacity)))
    mark = mark.rotate(-number(params, 'angle', 0, -180, 180), expand=True, resample=Image.Resampling.BICUBIC)
    output = image.copy()
    if params.get('tile'):
        dx, dy = max(1, mark.width + image.width // 12), max(1, mark.height + image.height // 12)
        if math.ceil(image.width / dx) * math.ceil(image.height / dy) > 1000:
            raise ProcessingError('平铺水印过密，请增大水印尺寸')
        for y in range(0, image.height, dy):
            for x in range(0, image.width, dx):
                output.alpha_composite(mark, (x, y))
    else:
        position = choice(params, 'position', 'bottom-right', {'center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'})
        gap = max(1, round(min(image.size) * .025))
        x = (image.width - mark.width) // 2 if position == 'center' else (gap if position.endswith('left') else image.width - mark.width - gap)
        y = (image.height - mark.height) // 2 if position == 'center' else (gap if position.startswith('top') else image.height - mark.height - gap)
        output.alpha_composite(mark, (x, y))
    return output


def scan_image(image, params):
    cv2, np = cv_modules()
    data = cv2.cvtColor(np.asarray(rgb(image)), cv2.COLOR_RGB2BGR)
    if params.get('perspective', True):
        ratio = min(1, 1200 / max(image.size))
        small = cv2.resize(data, None, fx=ratio, fy=ratio)
        edges = cv2.Canny(cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), (5, 5), 0), 50, 150)
        contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        quad = None
        for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:12]:
            polygon = cv2.approxPolyDP(contour, .02 * cv2.arcLength(contour, True), True)
            if len(polygon) == 4 and cv2.isContourConvex(polygon) and cv2.contourArea(polygon) > small.shape[0] * small.shape[1] * .15:
                quad = polygon.reshape(4, 2).astype('float32') / ratio
                break
        if quad is None:
            raise ProcessingError('未检测到清晰的文档四边，请框选文档或关闭自动透视后重试')
        # Sort around the centre and rotate to the top-left to avoid duplicate corners.
        centre = quad.mean(axis=0)
        quad = quad[np.argsort(np.arctan2(quad[:, 1] - centre[1], quad[:, 0] - centre[0]))]
        quad = np.roll(quad, -int(np.argmin(quad.sum(axis=1))), axis=0)
        tl, tr, br, bl = quad
        width = round(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl)))
        height = round(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr)))
        check_size(width, height)
        destination = np.array([[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]], dtype='float32')
        data = cv2.warpPerspective(data, cv2.getPerspectiveTransform(quad, destination), (width, height))
    mode = choice(params, 'mode', 'bw', {'bw', 'gray', 'color'})
    # Estimate illumination on a small copy so large phone photos remain tractable.
    gray = cv2.cvtColor(data, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(gray, (max(1, gray.shape[1] // 8), max(1, gray.shape[0] // 8)))
    light = cv2.resize(cv2.GaussianBlur(small, (0, 0), 15), (gray.shape[1], gray.shape[0]))
    if mode == 'color':
        result = cv2.divide(data, np.maximum(light[:, :, None].repeat(3, axis=2), 1), scale=235)
        return Image.fromarray(cv2.cvtColor(result, cv2.COLOR_BGR2RGB)).convert('RGBA')
    result = cv2.divide(gray, np.maximum(light, 1), scale=235)
    if mode == 'bw':
        if min(result.shape) < 31:
            raise ProcessingError('文档图片过小，无法增强文字')
        result = cv2.adaptiveThreshold(result, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 12)
    return Image.fromarray(result).convert('RGBA')


def redact(image, params):
    mask = mask_image(params, image.size)
    mode = choice(params, 'mode', 'solid', {'solid', 'pixelate', 'blur'})
    strength = round(number(params, 'strength', 30, 4, 80))
    if mode == 'solid':
        layer = Image.new('RGBA', image.size, (*color(params.get('color'), '#222222'), 255))
    elif mode == 'blur':
        layer = image.filter(ImageFilter.GaussianBlur(strength))
    else:
        small = image.resize((max(1, image.width // strength), max(1, image.height // strength)), Image.Resampling.BOX)
        layer = small.resize(image.size, Image.Resampling.NEAREST)
    return Image.composite(layer, image, mask)


def process_images(tool, sources, params, work_dir, progress=None):
    if tool not in IMAGE_TOOL_NAMES:
        raise ProcessingError('不支持的图片工具')
    watermark_image = tool == 'image-watermark' and params.get('watermarkType') == 'image'
    inputs = sources[:-1] if watermark_image else sources
    if not inputs or (watermark_image and len(sources) < 2):
        raise ProcessingError('请同时选择原图和水印图片')
    if len(inputs) > 20 or (tool not in BATCH_TOOLS and len(inputs) != 1):
        raise ProcessingError('图片数量不符合该工具要求')
    if any(str(item.get('type', '')).lower() not in {'jpg', 'jpeg', 'png', 'webp'} for item in sources):
        raise ProcessingError('图片工具仅支持JPG、PNG、WEBP')
    # Inspect aggregate dimensions before allocating decoded images.
    pixels = 0
    for source in sources:
        with Image.open(source['path']) as image:
            check_size(*image.size, MAX_IMAGE_PIXELS)
            pixels += image.width * image.height
    if pixels > MAX_BATCH_PIXELS:
        raise ProcessingError('图片总尺寸过大，请减少批量图片数量')
    work_dir.mkdir(parents=True, exist_ok=True)
    outputs = []
    mark = load_image(sources[-1]['path']) if watermark_image else None
    if tool == 'image-stitch':
        if len(inputs) < 2:
            raise ProcessingError('拼接至少需要两张图片')
        images = [load_image(item['path']) for item in inputs]
        gap = round(number(params, 'gap', 0, 0, 200))
        direction = choice(params, 'direction', 'vertical', {'vertical', 'horizontal'})
        # Match cross-axis dimensions without upscaling any image.
        cross = min(image.width if direction == 'vertical' else image.height for image in images)
        sizes = [(cross, max(1, round(image.height * cross / image.width))) if direction == 'vertical' else (max(1, round(image.width * cross / image.height)), cross) for image in images]
        length = sum(size[1] if direction == 'vertical' else size[0] for size in sizes) + gap * (len(images) - 1)
        size = (cross, length) if direction == 'vertical' else (length, cross)
        check_size(*size)
        output = Image.new('RGBA', size, (*color(params.get('background')), 255))
        offset = 0
        for index, (image, size) in enumerate(zip(images, sizes)):
            output.alpha_composite(image.resize(size, Image.Resampling.LANCZOS), (0, offset) if direction == 'vertical' else (offset, 0))
            offset += (size[1] if direction == 'vertical' else size[0]) + gap
            if progress:
                progress(15 + round((index + 1) / len(images) * 75))
        return [save_image(output, work_dir / '图片拼接', 'jpg')]
    for index, source in enumerate(inputs):
        image = load_image(source['path'])
        stem = safe_stem(source.get('name', '图片'))
        target = work_dir / f'{stem}_{IMAGE_TOOL_NAMES[tool]}_{index + 1:02d}'
        fmt, quality = 'png', 92
        if tool in {'image-compress', 'image-convert'}:
            fmt = choice(params, 'format', 'jpg', {'jpg', 'png', 'webp'})
            quality = round(number(params, 'quality', 75, 10, 100))
        elif tool == 'image-resize':
            w = round(number(params, 'width', 0, 0, 10000))
            h = round(number(params, 'height', 0, 0, 10000))
            if not w and not h:
                scale = number(params, 'scale', 100, 10, 400) / 100
                w, h = round(image.width * scale), round(image.height * scale)
            elif params.get('keepRatio', True):
                scale = min(w / image.width if w else math.inf, h / image.height if h else math.inf)
                w, h = max(1, round(image.width * scale)), max(1, round(image.height * scale))
            elif not w or not h:
                raise ProcessingError('关闭保持比例时，请同时填写宽度与高度')
            check_size(w, h)
            image = image.resize((w, h), Image.Resampling.LANCZOS)
        elif tool == 'image-crop':
            image = image.crop(box(params.get('crop', {}), image.size))
        elif tool == 'image-rotate':
            if params.get('flipX'):
                image = ImageOps.mirror(image)
            if params.get('flipY'):
                image = ImageOps.flip(image)
            angle = number(params, 'angle', 0, -180, 180)
            radians = math.radians(angle)
            check_size(math.ceil(abs(image.width * math.cos(radians)) + abs(image.height * math.sin(radians))), math.ceil(abs(image.height * math.cos(radians)) + abs(image.width * math.sin(radians))))
            image = image.rotate(-angle, expand=True, resample=Image.Resampling.BICUBIC)
        elif tool == 'image-cutout':
            image = cutout(image, number(params, 'feather', 1, 0, 5))
        elif tool in {'image-remove-watermark', 'image-erase'}:
            image = inpaint(image, mask_image(params, image.size), number(params, 'radius', 3, 1, 10))
        elif tool in {'image-enhance', 'image-restore'}:
            image = enhance(image, params, tool == 'image-restore')
        elif tool in {'image-watermark', 'image-text'}:
            if tool == 'image-watermark':
                choice(params, 'watermarkType', 'text', {'text', 'image'})
            image = text_or_watermark(image, params, mark)
        elif tool == 'image-filter':
            alpha = image.getchannel('A')
            for enhancer, key in [(ImageEnhance.Brightness, 'brightness'), (ImageEnhance.Contrast, 'contrast'), (ImageEnhance.Color, 'saturation')]:
                image = enhancer(image).enhance(number(params, key, 100, 0 if key == 'saturation' else 20, 200) / 100)
            preset = choice(params, 'filter', 'none', {'none', 'gray', 'warm', 'cool', 'sepia'})
            if preset in {'gray', 'sepia'}:
                gray = ImageOps.grayscale(image)
                image = (gray.convert('RGB') if preset == 'gray' else ImageOps.colorize(gray, '#302010', '#ffe9b8')).convert('RGBA')
            elif preset in {'warm', 'cool'}:
                overlay = Image.new('RGBA', image.size, (255, 130, 30, 28) if preset == 'warm' else (40, 120, 255, 28))
                image = Image.alpha_composite(image, overlay)
            image.putalpha(alpha)
        elif tool == 'image-border':
            padding = round(number(params, 'padding', 40, 0, 1000))
            size = (image.width + padding * 2, image.height + padding * 2)
            check_size(*size)
            output = Image.new('RGBA', size, (0, 0, 0, 0) if params.get('transparent') else (*color(params.get('background')), 255))
            output.alpha_composite(image, (padding, padding))
            image = output
        elif tool == 'image-grid':
            rows, cols = round(number(params, 'rows', 3, 1, 4)), round(number(params, 'cols', 3, 1, 4))
            if params.get('square', True):
                size = min(image.size)
                image = ImageOps.fit(image, (size, size), method=Image.Resampling.LANCZOS)
            if image.width < cols or image.height < rows:
                raise ProcessingError('图片太小，无法按当前网格切分')
            for row in range(rows):
                for col in range(cols):
                    piece = image.crop((round(col * image.width / cols), round(row * image.height / rows), round((col + 1) * image.width / cols), round((row + 1) * image.height / rows)))
                    outputs.append(save_image(piece, work_dir / f'{stem}_切图_{row * cols + col + 1:02d}'))
            if progress:
                progress(90)
            continue
        elif tool == 'image-id-photo':
            if params.get('crop'):
                image = image.crop(box(params['crop'], image.size))
            image = cutout(image)
            size_key = choice(params, 'size', 'one', {'one', 'two', 'small-two'})
            size = {'one': (295, 413), 'two': (413, 579), 'small-two': (413, 531)}[size_key]
            fitted = ImageOps.fit(image, size, method=Image.Resampling.LANCZOS, centering=(.5, .35))
            image = Image.new('RGBA', size, (*color(params.get('background')), 255))
            image.alpha_composite(fitted)
            outputs.append(save_image(image, target, 'jpg', dpi=300))
            if params.get('sheet'):
                sheet = Image.new('RGBA', (1800, 1200), 'white')
                cols = (sheet.width - 40) // (size[0] + 20)
                rows = (sheet.height - 40) // (size[1] + 20)
                start_x = (sheet.width - (cols * size[0] + (cols - 1) * 20)) // 2
                start_y = (sheet.height - (rows * size[1] + (rows - 1) * 20)) // 2
                for row in range(rows):
                    for col in range(cols):
                        sheet.alpha_composite(image, (start_x + col * (size[0] + 20), start_y + row * (size[1] + 20)))
                outputs.append(save_image(sheet, work_dir / f'{stem}_6寸排版', 'jpg', dpi=300))
            continue
        elif tool == 'image-scan':
            if params.get('crop'):
                image = image.crop(box(params['crop'], image.size))
            image = scan_image(image, params)
        elif tool == 'image-ocr':
            from ocr import recognize_text
            scratch = work_dir / f'_ocr_input_{index}.png'
            rgb(image).save(scratch)
            try:
                text = recognize_text(scratch, choice(params, 'language', 'mixed', {'mixed', 'zh', 'en'}))
            finally:
                scratch.unlink(missing_ok=True)
            if not text:
                raise ProcessingError('图片中未识别到文字，请使用清晰的文字图片')
            output = target.parent / (target.name + '.txt')
            output.write_text(text, encoding='utf-8')
            outputs.append(output)
            if progress:
                progress(15 + round((index + 1) / len(inputs) * 75))
            continue
        elif tool == 'image-redact':
            image = redact(image, params)
        saved = save_image(image, target, fmt, quality)
        if tool == 'image-compress' and Path(source['path']).suffix.lower().lstrip('.') in ({'jpg', 'jpeg'} if fmt == 'jpg' else {fmt}) and saved.stat().st_size >= Path(source['path']).stat().st_size:
            shutil.copyfile(source['path'], saved)
        outputs.append(saved)
        if progress:
            progress(15 + round((index + 1) / len(inputs) * 75))
    return outputs
