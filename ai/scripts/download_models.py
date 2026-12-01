#!/usr/bin/env python3
"""
Downloads the required AI models (YOLOv11 and DINOv2) into the local /models directory.
This ensures models are cached locally and not downloaded every time the Docker container starts.
"""
import os
import sys
import urllib.request
from pathlib import Path

# We use a medium-sized YOLOv8 segmentation model fine-tuned specifically on pothole data.
# This model provides high mAP for road damage detection and outputs precise segmentation masks.
# Hosted on Hugging Face (keremberke/yolov8m-pothole-segmentation).
YOLO_MODEL_URL = "https://huggingface.co/keremberke/yolov8m-pothole-segmentation/resolve/main/best.pt"

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"

def download_file(url: str, dest: Path):
    print(f"Downloading {url} to {dest}...")
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req) as response, open(dest, 'wb') as out_file:
            out_file.write(response.read())
        print("Download complete.")
    except Exception as e:
        print(f"Failed to download {url}: {e}")
        sys.exit(1)

def main():
    MODELS_DIR.mkdir(exist_ok=True)
    yolo_dest = MODELS_DIR / "pothole.pt"
    
    if yolo_dest.exists():
        print(f"YOLO model already exists at {yolo_dest}. Skipping download.")
    else:
        print("Downloading YOLO model...")
        download_file(YOLO_MODEL_URL, yolo_dest)
        
    print("DINOv2 model will be downloaded automatically by Hugging Face Transformers upon first run.")
    print("Caching directory for HF is managed internally by the container.")
    
    print("\nModel setup complete! You can now run docker-compose up.")

if __name__ == "__main__":
    main()
