FROM python:3.12-slim

WORKDIR /app

# Install system dependencies required by OpenCV (used internally by Ultralytics)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .

# We use the CPU-only version of PyTorch by default for wide compatibility.
# If deploying to a GPU environment, change the index-url to the default PyPI.
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir -r requirements.txt

# Create a directory for models
RUN mkdir -p /models

COPY . .

# In production, you would download the pre-trained YOLO model here:
# RUN wget -O /models/pothole.pt https://example.com/path/to/model.pt
# For now, it expects the model to be mounted at runtime or placed in /models

EXPOSE 8001

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "1"]
