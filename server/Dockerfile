FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PDF_TOOLBOX_HOST=0.0.0.0 \
    PDF_TOOLBOX_PORT=8080 \
    PDF_TOOLBOX_DATA_DIR=/tmp/pdf-toolbox-data \
    PDF_TOOLBOX_DB_DIR=/tmp/pdf-toolbox-state \
    PDF_TOOLBOX_WORK_DIR=/tmp/pdf-toolbox-work \
    PDF_TOOLBOX_CLOUD_MOUNT_ROOT=/mnt/cloudbase \
    PDF_TOOLBOX_COS_BUCKET="" \
    PDF_TOOLBOX_COS_REGION=ap-shanghai \
    PDF_TOOLBOX_COS_PREFIX=pdf-toolbox \
    PDF_TOOLBOX_WORKERS=1 \
    PDF_TOOLBOX_FILE_TTL=86400 \
    PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY=true \
    PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED=true \
    PDF_TOOLBOX_WECHAT_APPID=""

WORKDIR /app
ENV PDF_TOOLBOX_IMAGE_MODEL_DIR=/app/models

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
       libreoffice-writer \
       libreoffice-calc \
       libreoffice-impress \
       fonts-noto-cjk \
       fonts-noto-core \
       tesseract-ocr \
       tesseract-ocr-eng \
       tesseract-ocr-chi-sim \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY prepare_image_models.py ./
RUN python prepare_image_models.py

COPY app.py background.py capabilities.py content_security.py security_callback.py office.py ocr.py processors.py image_processing.py ./

EXPOSE 8080

CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-8080} --workers 1 --threads 4 --timeout 55 --access-logfile - --error-logfile - app:app"]
