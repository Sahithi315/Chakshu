"""Train and run isolated-letter OCR on the Chakshu handwriting dataset."""

import argparse
from collections import Counter
import csv
import io
import json
from pathlib import Path
import random
import re
import string
from zipfile import ZipFile

import numpy as np
from PIL import Image, ImageOps
import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

LETTERS = string.ascii_lowercase
SIZE = 40
ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "output" / "handwriting_ocr"
SEED = 42


def grayscale(image):
    image = ImageOps.exif_transpose(image).convert("RGBA")
    background = Image.new("RGBA", image.size, "white")
    return Image.alpha_composite(background, image).convert("L")


def prepare(image):
    bounds = image.point(lambda value: 255 if value < 192 else 0).getbbox()
    if bounds is None:
        raise ValueError("Character crop contains no visible ink")
    ink = image.crop(bounds)
    ink.thumbnail((SIZE - 6, SIZE - 6), Image.Resampling.LANCZOS)
    # Resize small scans consistently with high-resolution crops.
    scale = (SIZE - 6) / max(ink.size)
    if scale > 1:
        ink = ink.resize(tuple(max(1, round(length * scale)) for length in ink.size),
                         Image.Resampling.LANCZOS)
    canvas = Image.new("L", (SIZE, SIZE), 255)
    canvas.paste(ink, ((SIZE - ink.width) // 2, (SIZE - ink.height) // 2))
    return torch.from_numpy((255 - np.asarray(canvas)) / np.float32(255)).unsqueeze(0)


def model():
    return nn.Sequential(
        nn.Conv2d(1, 24, 3, padding=1), nn.BatchNorm2d(24), nn.ReLU(), nn.MaxPool2d(2),
        nn.Conv2d(24, 48, 3, padding=1), nn.BatchNorm2d(48), nn.ReLU(), nn.MaxPool2d(2),
        nn.Conv2d(48, 64, 3, padding=1), nn.BatchNorm2d(64), nn.ReLU(), nn.MaxPool2d(2),
        nn.Flatten(), nn.Dropout(0.2), nn.Linear(64 * 5 * 5, len(LETTERS)),
    )


def load_dataset(path):
    splits = {name: [] for name in ("train", "validation", "test")}
    source_splits = {}
    with ZipFile(path) as archive:
        (manifest,) = [name for name in archive.namelist() if name.endswith("/labels.csv")]
        root = manifest.removesuffix("labels.csv")
        rows = list(csv.DictReader(io.StringIO(archive.read(manifest).decode("utf-8-sig"))))
        if set(row["label"] for row in rows) != set(LETTERS):
            raise ValueError("Expected every label from a through z")
        paths = [row["image"] for row in rows]
        if len(set(paths)) != len(paths):
            raise ValueError("Duplicate image paths in the manifest")
        originals = set()
        rng = random.Random(SEED)
        for letter in LETTERS:
            sources = sorted({row["source_id"] for row in rows if row["label"] == letter})
            if len(sources) < 3 or originals.intersection(sources):
                raise ValueError(f"Invalid source groups for label {letter}")
            originals.update(sources)
            rng.shuffle(sources)
            for index, source in enumerate(sources):
                split = ("test", "validation")[index] if index < 2 else "train"
                source_splits[source] = split
                original = f"{root}originals/{letter}/{source}.png"
                with Image.open(io.BytesIO(archive.read(original))) as image:
                    splits[split].append((prepare(grayscale(image)), LETTERS.index(letter)))
        for row in rows:
            split = source_splits[row["source_id"]]
            with Image.open(io.BytesIO(archive.read(root + row["image"]))) as image:
                crop = prepare(grayscale(image))
            if split == "train":
                splits[split].append((crop, LETTERS.index(row["label"])))
    datasets = {
        name: TensorDataset(torch.stack([crop for crop, _ in samples]),
                            torch.tensor([label for _, label in samples]))
        for name, samples in splits.items()
    }
    return datasets, source_splits, len(rows), sorted({row["writer_id"] for row in rows})


@torch.inference_mode()
def evaluate(network, dataset):
    network.eval()
    images, labels = dataset.tensors
    logits = network(images)
    predictions = logits.argmax(dim=1)
    confusion = torch.bincount(labels * len(LETTERS) + predictions, minlength=len(LETTERS)**2)
    confusion = confusion.reshape(len(LETTERS), len(LETTERS))
    return {
        "accuracy": (predictions == labels).sum().item() / len(labels),
        "loss": nn.functional.cross_entropy(logits, labels).item(),
        "per_letter_recall": dict(zip(LETTERS, (confusion.diag() / confusion.sum(1)).tolist())),
        "confusion_matrix": confusion.tolist(),
    }


def train(args):
    torch.manual_seed(SEED)
    torch.use_deterministic_algorithms(True)
    datasets, source_splits, augmented_count, writers = load_dataset(args.dataset)
    print(f"Validated {augmented_count} augmented images and {len(source_splits)} originals", flush=True)
    training_labels = datasets["train"].tensors[1]
    class_weights = torch.bincount(training_labels).float().reciprocal()
    class_weights /= class_weights.mean()
    loader = DataLoader(datasets["train"], batch_size=32, shuffle=True)
    network = model()
    optimizer = torch.optim.AdamW(network.parameters(), lr=0.001)
    history = []
    best_score = (-1, float("-inf"))
    for epoch in range(1, args.epochs + 1):
        network.train()
        for images, labels in loader:
            if args.augment:
                size = (len(labels), 2, 3)
                identity = torch.eye(2, 3).expand(size)
                jitter = (torch.rand(size) - 0.5) * 0.44
                grid = nn.functional.affine_grid(identity + jitter, images.size(), align_corners=False)
                images = nn.functional.grid_sample(images, grid, align_corners=False)
            optimizer.zero_grad()
            loss = nn.functional.cross_entropy(network(images), labels,
                                               weight=class_weights if args.augment else None)
            loss.backward()
            optimizer.step()
        validation = evaluate(network, datasets["validation"])
        score = (validation["accuracy"], -validation["loss"])
        history.append({"epoch": epoch, "accuracy": score[0], "loss": -score[1]})
        print(f"Epoch {epoch:02d} | validation accuracy {score[0]:.1%}", flush=True)
        if score > best_score:
            best_score = score
            best_epoch = epoch
            best_weights = {key: value.clone() for key, value in network.state_dict().items()}
    network.load_state_dict(best_weights)
    report = {
        "dataset": args.dataset.name,
        "seed": SEED,
        "labels_in_confusion_matrix_order": LETTERS,
        "writer_ids": writers,
        "source_split_counts": dict(Counter(source_splits.values())),
        "source_splits": source_splits,
        "image_split_counts": {name: len(data) for name, data in datasets.items()},
        "evaluation_scope": "Held-out original crops from the same writer, with one crop per letter per split",
        "selected_epoch": best_epoch,
        "training_augmentation_and_class_balancing": args.augment,
        "validation_history": history,
        "validation": evaluate(network, datasets["validation"]),
        "test": evaluate(network, datasets["test"]),
    }
    args.output.mkdir(parents=True, exist_ok=True)
    torch.save(best_weights, args.output / "model.pt")
    (args.output / "evaluation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Test accuracy {report['test']['accuracy']:.1%}")


def spans(active):
    edges = np.flatnonzero(np.diff(np.r_[False, active, False]))
    return list(zip(edges[::2], edges[1::2]))


@torch.inference_mode()
def recognize(image, network):
    gray = grayscale(image)
    mask = np.asarray(gray) < 192
    lines = spans(mask.any(axis=1))
    if not lines:
        return ""
    typical_height = np.percentile([end - start for start, end in lines], 75)
    merged = [lines[0]]
    for start, end in lines[1:]:
        previous_start, previous_end = merged[-1]
        short_band = min(previous_end - previous_start, end - start) <= typical_height * 0.35
        previous_columns = mask[previous_start:previous_end].any(axis=0)
        current_columns = mask[start:end].any(axis=0)
        carries_dot = short_band and np.any(previous_columns & current_columns)
        if carries_dot and start - previous_end <= max(2, typical_height * 0.35):
            merged[-1] = (previous_start, end)
        else:
            merged.append((start, end))
    text = []
    for top, bottom in merged:
        columns = spans(mask[top:bottom].any(axis=0))
        crops = [prepare(gray.crop((left, top, right, bottom))) for left, right in columns]
        predictions = []
        for start in range(0, len(crops), 64):
            batch = torch.stack(crops[start:start + 64])
            predictions.extend(network(batch).argmax(dim=1).tolist())
        text.append("".join(LETTERS[index] for index in predictions))
    return "\n".join(text)


def extract(args):
    suffix = args.input.suffix.lower()
    if suffix not in {".png", ".jpg", ".jpeg", ".pdf"}:
        raise ValueError("Expected a PNG, JPEG, or PDF")
    network = None

    def recognize_raster(image):
        nonlocal network
        if network is None:
            network = model()
            network.load_state_dict(torch.load(args.model, map_location="cpu", weights_only=True))
            network.eval()
        return recognize(image, network)

    if suffix != ".pdf":
        with Image.open(args.input) as image:
            return recognize_raster(image)

    import pypdfium2 as pdfium

    pages = []
    with pdfium.PdfDocument(args.input) as document:
        for page in document:
            try:
                text_page = page.get_textpage()
                try:
                    raw_text = text_page.get_text_range()
                finally:
                    text_page.close()
                if re.search(r"[a-zA-Z]", raw_text):
                    text = re.sub(r"[^a-zA-Z\s]", "", raw_text).lower().strip()
                else:
                    bitmap = page.render(scale=2.5)
                    try:
                        text = recognize_raster(bitmap.to_pil())
                    finally:
                        bitmap.close()
                pages.append(text)
            finally:
                page.close()
    return "\n\n".join(pages)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    training = commands.add_parser("train", help="Train and evaluate on grouped original crops")
    training.add_argument("dataset", type=Path)
    training.add_argument("--output", type=Path, default=OUTPUT)
    training.add_argument("--epochs", type=int, default=30)
    training.add_argument("--augment", action=argparse.BooleanOptionalAction, default=True,
                          help="Apply online affine augmentation and class-weighted loss")
    extraction = commands.add_parser("extract", help="Read isolated letters from a PNG, JPEG, or PDF")
    extraction.add_argument("input", type=Path)
    extraction.add_argument("--model", type=Path, default=OUTPUT / "model.pt")
    args = parser.parse_args()
    torch.set_num_threads(4)
    if args.command == "train":
        if args.epochs < 1:
            training.error("--epochs must be positive")
        train(args)
    else:
        print(extract(args))


if __name__ == "__main__":
    main()
