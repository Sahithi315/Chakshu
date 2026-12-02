"""Image features and optional local model for cropped handwriting schedules."""
from functools import lru_cache
from pathlib import Path
import re

import cv2
import numpy as np

HOG = cv2.HOGDescriptor((96, 32), (16, 16), (8, 8), (8, 8), 9)
_MODEL_PATH = Path(__file__).resolve().parents[2] / "models" / "black_ink_schedule.npz"


def schedule_features(mask):
    ys, xs = np.where(mask > 0)
    canvas = np.zeros((32, 96), dtype=np.uint8)
    if len(xs):
        crop = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        height, width = crop.shape
        scale = min(88 / width, 26 / height)
        resized = cv2.resize(crop, (max(1, round(width * scale)), max(1, round(height * scale))))
        y, x = (32 - resized.shape[0]) // 2, (96 - resized.shape[1]) // 2
        canvas[y:y + resized.shape[0], x:x + resized.shape[1]] = resized
    return HOG.compute(canvas).ravel()



@lru_cache(maxsize=1)
def _load_schedule_model():
    try:
        with np.load(_MODEL_PATH, allow_pickle=False) as model:
            return model["classes"], model["weights"], model["bias"]
    except (OSError, ValueError, KeyError):
        return None


def predict_cropped_schedule(ink):
    model = _load_schedule_model()
    if model is None:
        return None
    classes, weights, bias = model
    scores = weights @ schedule_features(ink) + bias
    best, runner_up = np.argsort(scores)[-2:][::-1]
    candidate = str(classes[best])
    if scores[best] > 0 and scores[best] - scores[runner_up] >= 0.5 and re.fullmatch(r"[01]-[01]-[01]", candidate):
        return candidate
    return None
