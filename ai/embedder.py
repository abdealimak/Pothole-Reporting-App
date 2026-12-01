"""
Image embedding generation using Meta's DINOv2 via Hugging Face.

We use facebook/dinov2-base (768 dimensions) because it provides excellent
visual representations out-of-the-box, without any fine-tuning.

The embedding is extracted from the [CLS] token (last hidden state).

We convert it to a flat list of 768 floats so it can be sent over HTTP to the
backend, which stores it in PostGIS/pgvector.
"""
import logging

import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModel

logger = logging.getLogger(__name__)

# Use the base model for a good trade-off between speed and representation quality
_DINOV2_MODEL_ID = "facebook/dinov2-base"


class ImageEmbedder:
    """
    Wraps DINOv2 inference.
    Loads model weights once into memory/GPU.
    """

    def __init__(self):
        # Automatically select GPU if available (cuda or mps)
        if torch.cuda.is_available():
            self.device = torch.device("cuda")
        elif torch.backends.mps.is_available():
            self.device = torch.device("mps")
        else:
            self.device = torch.device("cpu")

        logger.info("Loading DINOv2 model on %s...", self.device)
        self.processor = AutoImageProcessor.from_pretrained(_DINOV2_MODEL_ID)
        self.model = AutoModel.from_pretrained(_DINOV2_MODEL_ID).to(self.device)
        self.model.eval()
        logger.info("DINOv2 loaded successfully.")

    def embed(self, image: Image.Image) -> list[float]:
        """
        Extract the 768-dimensional global image embedding.
        """
        # Prepare image (resizing, normalization)
        inputs = self.processor(images=image, return_tensors="pt").to(self.device)

        with torch.inference_mode():
            outputs = self.model(**inputs)

        # The [CLS] token is the first token in the last hidden state
        # Shape: [1, seq_len, 768]. We take [0, 0, :] -> [768]
        cls_embedding = outputs.last_hidden_state[0, 0, :]

        # L2 normalize the embedding (important for cosine similarity)
        cls_embedding = torch.nn.functional.normalize(cls_embedding, p=2, dim=0)

        # Convert to Python list of floats
        embedding_list = cls_embedding.cpu().tolist()
        return embedding_list
