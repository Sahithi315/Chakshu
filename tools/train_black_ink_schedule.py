"""Train a CPU-only black-ink schedule recognizer on synthetic OCR fixtures."""
from argparse import ArgumentParser
from itertools import product
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from sklearn.svm import LinearSVC


SCHEDULES = tuple("-".join(slots) for slots in product("01", repeat=3) if "1" in slots)
TRAIN_FONTS = ("Inkfree.ttf", "segoesc.ttf", "FRSCRIPT.TTF", "LHANDW.TTF")
HOG = cv2.HOGDescriptor((96, 32), (16, 16), (8, 8), (8, 8), 9)

# Coordinates are manually checked boxes in the synthetic images. The holdout
# pages and holdout font are excluded from every training augmentation.
TRAIN_BOXES = {
    "numbered-dose-slots.png": [
        ((205, 447, 465, 520), "1-0-1"),
        ((206, 781, 465, 849), "0-0-1"),
        ((230, 1140, 380, 1236), "other"),
    ],
    "chronic-follow-up.png": [
        ((80, 769, 354, 846), "1-0-0"),
        ((65, 1130, 348, 1233), "0-0-1"),
        ((95, 389, 245, 470), "other"),
    ],
}
TEST_BOXES = {
    "black-ink-month-courses.png": [
        ((112, 817, 361, 893), "0-0-1"),
        ((106, 1192, 361, 1264), "1-0-1"),
        ((110, 453, 237, 530), "other"),
    ],
    "unnumbered-dose-slots.png": [
        ((99, 389, 344, 464), "1-0-1"),
        ((112, 772, 357, 844), "0-0-1"),
        ((116, 1155, 661, 1266), "other"),
    ],
}


def black_ink(gray):
    background = cv2.GaussianBlur(gray, (0, 0), 8)
    return cv2.compare(cv2.subtract(background, gray), 22, cv2.CMP_GE)


def features(mask):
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


def augment(mask, rng):
    height, width = mask.shape
    transform = cv2.getRotationMatrix2D((width / 2, height / 2), rng.uniform(-10, 10), rng.uniform(.85, 1.12))
    transform[0, 1] += rng.uniform(-.16, .16)
    return cv2.warpAffine(mask, transform, (width, height))


def rendered_mask(value, font_path, rng):
    font = ImageFont.truetype(str(font_path), int(rng.integers(34, 58)))
    image = Image.new("L", (320, 95))
    draw = ImageDraw.Draw(image)
    if value in SCHEDULES:
        value = rng.choice(["-".join(value.split("-")), " - ".join(value.split("-")), value.replace("-", "  -")])
    draw.text((12, 10), value, font=font, fill=255)
    return augment(np.asarray(image), rng)


def labeled_crops(fixtures, pages):
    for name, boxes in pages.items():
        gray = cv2.imread(str(fixtures / name), cv2.IMREAD_GRAYSCALE)
        if gray is None:
            raise FileNotFoundError(fixtures / name)
        mask = black_ink(gray)
        for (left, top, right, bottom), label in boxes:
            yield name, mask[top:bottom, left:right], label


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--fixtures", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--fonts", type=Path, default=Path("C:/Windows/Fonts"))
    args = parser.parse_args()
    random = np.random.default_rng(42)
    vectors, labels = [], []
    negatives = ("BD", "OD", "for 5 days", "650 mg", "continue", "1-01-0", "0-0", "1-0-10", "10", "Rx")
    for font in TRAIN_FONTS:
        for label in SCHEDULES + ("other",):
            for _ in range(75):
                text = label if label != "other" else random.choice(negatives)
                vectors.append(features(rendered_mask(text, args.fonts / font, random)))
                labels.append(label)
    for _, mask, label in labeled_crops(args.fixtures, TRAIN_BOXES):
        for _ in range(100):
            vectors.append(features(augment(mask, random)))
            labels.append(label)
    classifier = LinearSVC(C=.5, class_weight="balanced", random_state=42)
    classifier.fit(vectors, labels)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(args.output, classes=classifier.classes_, weights=classifier.coef_, bias=classifier.intercept_)
    print(f"Trained on {len(labels)} black-ink crops and rendered variants")
    tests = list(labeled_crops(args.fixtures, TEST_BOXES))
    predictions = classifier.predict([features(mask) for _, mask, _ in tests])
    for (page, _, label), predicted in zip(tests, predictions):
        print(f"{page}: expected {label}, predicted {predicted}")
    print(f"Held-out photo crops: {sum(label == predicted for (_, _, label), predicted in zip(tests, predictions))}/{len(tests)}")
    font_test = [(value, rendered_mask(value, args.fonts / "segoepr.ttf", random))
                 for value in SCHEDULES for _ in range(40)]
    font_predictions = classifier.predict([features(mask) for _, mask in font_test])
    print(f"Held-out font schedules: {sum(label == predicted for (label, _), predicted in zip(font_test, font_predictions))}/{len(font_test)}")


if __name__ == "__main__":
    main()
