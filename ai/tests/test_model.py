from pathlib import Path
from ultralytics import YOLO
import sys

MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "pothole.pt"

def test_model():
    print("Loading model...")
    try:
        model = YOLO(str(MODEL_PATH))
        print("Model loaded successfully.")
        
        print("Model task:", model.task)
        print("Model class names:", model.names)
        
        # Test detection on a random image (we don't have one, just verifying load)
    except Exception as e:
        print(f"Failed to load model: {e}")
        sys.exit(1)

if __name__ == "__main__":
    test_model()
