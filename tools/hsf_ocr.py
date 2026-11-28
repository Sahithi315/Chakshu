"""Align, train, and read the structured handwriting fields on NIST HSF scans."""

import argparse
from collections import defaultdict
from io import BytesIO
import json
from pathlib import Path
import random
import re
import string
from zipfile import ZipFile

import cv2
import numpy as np
from PIL import Image, ImageOps
import torch
from torch import nn
from torch.utils.data import DataLoader


ALPHABET = "_" + string.digits + string.ascii_letters
PACKAGE = Path("tmp/hsfsys2_2.zip")
OUTPUT = Path("output/hsf_ocr")
HEIGHT = 32


def nist_metadata(package):
    with ZipFile(package) as archive:
        coordinates = archive.read("hsfsys2.2/tmplt/hsftmplt.pts").decode().splitlines()[1:]
        references = {}
        for name in sorted(archive.namelist()):
            if name.endswith(".ref"):
                template = Path(name).stem.rsplit("_", 1)[1]
                entries = (row.split(maxsplit=1) for row in archive.read(name).decode().splitlines())
                fields = {int(key[4:]): value for key, value in (row for row in entries if len(row) == 2)}
                if template in references and references[template] != fields:
                    raise ValueError(f"Conflicting references for template {template}")
                references[template] = fields
    return [[int(n) for n in line.split()] for line in coordinates], references


def align(image, coordinates):
    gray = np.asarray(ImageOps.exif_transpose(image).convert("L"))
    gray = cv2.resize(gray, (1280, 1650), interpolation=cv2.INTER_AREA)
    ink = (gray < 160).astype(np.uint8)
    borders = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, 50), np.uint8))
    boxes = cv2.connectedComponentsWithStats(borders)[2][1:]
    source, destination = [], []
    for field in (3, 4, 5, 10, 14, 22, 26, 31, 32):
        x, y, right, _, *_ = coordinates[field]
        x, y, width = x / 2, y / 2, (right - x) / 2
        matches = [
            (bx, by, bw, bh) for bx, by, bw, bh, _ in boxes
            if abs(bx - x) < 48 and abs(by - y) < 35
            and abs(bw - width) < 26 and bh < 28
        ]
        if matches:
            bx, by, bw, bh = min(matches, key=lambda b: abs(b[1] + b[3] / 2 - y))
            source.append((bx + bw / 2, by + bh / 2))
            destination.append((x + width / 2, y))
    if len(source) < 5:
        raise ValueError("Could not locate the NIST handwriting form borders")
    matrix, inliers = cv2.estimateAffine2D(
        np.float32(source), np.float32(destination), ransacReprojThreshold=3.5
    )
    if matrix is None or inliers.sum() < 5:
        raise ValueError("Could not align the NIST handwriting form")
    return cv2.warpAffine(ink, matrix, (1280, 1650), flags=cv2.INTER_NEAREST)


def field_image(page, box):
    x, y, right, _, _, bottom, *_ = box
    glyphs = page[y // 2 + 4:bottom // 2 - 4, x // 2 + 4:right // 2 - 4]
    points = cv2.findNonZero(glyphs)
    if points is None:
        return np.zeros((HEIGHT, 12), dtype=np.uint8)
    left, top, width, height = cv2.boundingRect(points)
    sample = glyphs[top:top + height, left:left + width] * 255
    width = min(960, max(6, round(width * 26 / max(height, 22))))
    sample = cv2.resize(sample, (width, 26), interpolation=cv2.INTER_AREA)
    return np.pad(sample, ((3, 3), (4, 4)))


class Recognizer(nn.Module):
    def __init__(self):
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(1, 16, 3, padding=1), nn.BatchNorm2d(16), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(16, 32, 3, padding=1), nn.BatchNorm2d(32), nn.ReLU(), nn.MaxPool2d((2, 1)),
            nn.Conv2d(32, 48, 3, padding=1), nn.BatchNorm2d(48), nn.ReLU(), nn.MaxPool2d((2, 1)),
        )
        self.sequence = nn.Sequential(
            nn.Conv1d(48 * 4, 96, 3, padding=1), nn.ReLU(),
            nn.Conv1d(96, 96, 3, padding=2, dilation=2), nn.ReLU(),
            nn.Conv1d(96, len(ALPHABET), 3, padding=4, dilation=4),
        )

    def forward(self, images, lengths):
        features = self.features(images).flatten(1, 2)
        return self.sequence(features).transpose(1, 2)


def batch(samples):
    crops, texts, fields = zip(*samples)
    widths = [crop.shape[1] for crop in crops]
    padded = np.zeros((len(crops), 1, HEIGHT, max(widths)), dtype=np.uint8)
    for index, crop in enumerate(crops):
        padded[index, 0, :, :widths[index]] = crop
    return torch.from_numpy(padded).float().div_(255), torch.tensor(widths) // 2, texts, fields


def field_logits(logits, fields):
    for index, field in enumerate(fields):
        start, end = (1, 11) if field <= 30 else ((11, 37) if field == 31 else (37, 63))
        logits[index, :, 1:start] = -100
        logits[index, :, end:] = -100
    return logits


def decode(logits, lengths):
    from itertools import groupby

    return [
        "".join(ALPHABET[index] for index, _ in groupby(row[:length]) if index)
        for row, length in zip(logits.argmax(-1).tolist(), lengths.tolist())
    ]


def edit_distance(left, right):
    previous = list(range(len(right) + 1))
    for i, a in enumerate(left, 1):
        current = [i]
        for j, b in enumerate(right, 1):
            current.append(min(previous[j] + 1, current[-1] + 1, previous[j - 1] + (a != b)))
        previous = current
    return previous[-1]


@torch.inference_mode()
def evaluate(model, loader):
    model.eval()
    totals = defaultdict(lambda: [0, 0, 0, 0])
    for images, lengths, texts, fields in loader:
        predictions = decode(field_logits(model(images, lengths), fields), lengths)
        for prediction, text, field in zip(predictions, texts, fields):
            kind = "digits" if field <= 30 else ("lowercase" if field == 31 else "uppercase")
            for key in ("all", kind):
                counts = totals[key]
                counts[0] += edit_distance(prediction, text)
                counts[1] += len(text)
                counts[2] += prediction == text
                counts[3] += 1
    return {
        key: {"character_accuracy": 1 - edits / chars, "exact_field_accuracy": correct / fields,
              "characters": chars, "fields": fields}
        for key, (edits, chars, correct, fields) in totals.items()
    }


def dataset(archive_path, coordinates, references, extra_pages):
    splits = {"train": [], "validation": [], "test": []}
    counts = {split: defaultdict(int) for split in splits}
    with ZipFile(archive_path) as archive:
        names = sorted(name for name in archive.namelist() if re.search(r"/f\d+_\d+\.png$", name))
        rng = random.Random(42)
        rng.shuffle(names)
        extra = 0
        for name in names:
            writer, template = Path(name).stem.split("_")
            # Repeated scans of a writer always share the same split.
            bucket = int(writer[1:]) % 10
            split = "test" if bucket == 0 else "validation" if bucket == 1 else "train"
            if template not in references:
                if split != "train" or extra >= extra_pages:
                    continue
                extra += 1
            reference = references.get(template, dict.fromkeys((3, 4, 5), string.digits))
            counts[split]["pages_attempted"] += 1
            with Image.open(BytesIO(archive.read(name))) as image:
                try:
                    page = align(image, coordinates)
                except ValueError:
                    counts[split]["alignment_failures"] += 1
                    if split == "train":
                        continue
                    page = None
            for field in range(3, 33):
                if field not in reference:
                    continue
                text = reference[field]
                crop = (field_image(page, coordinates[field]) if page is not None
                        else np.zeros((HEIGHT, 12), dtype=np.uint8))
                splits[split].append((crop, text, field))
    return splits, counts


def train(args, coordinates, references):
    torch.manual_seed(42)
    splits, counts = dataset(args.archive, coordinates, references, args.extra_pages)
    print({key: dict(value) for key, value in counts.items()}, flush=True)
    if not all(splits.values()):
        raise ValueError("Expected labeled fields in all three writer splits")
    loaders = {
        key: DataLoader(
            sorted(value, key=lambda item: item[0].shape[1]),
            batch_sampler=width_batches(len(value), shuffle=key == "train"), collate_fn=batch,
        )
        for key, value in splits.items()
    }
    model = Recognizer()
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.002)
    ctc = nn.CTCLoss(zero_infinity=True)
    best = float("-inf")
    args.output.mkdir(parents=True, exist_ok=True)
    for epoch in range(1, args.epochs + 1):
        model.train()
        for images, widths, texts, fields in loaders["train"]:
            targets = torch.tensor([ALPHABET.index(c) for text in texts for c in text])
            logits = field_logits(model(images, widths), fields).log_softmax(-1).transpose(0, 1)
            loss = ctc(logits, targets, widths, torch.tensor(list(map(len, texts))))
            optimizer.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 5)
            optimizer.step()
        validation = evaluate(model, loaders["validation"])
        score = validation["all"]["character_accuracy"]
        print(f"Epoch {epoch} | validation character accuracy {score:.1%}", flush=True)
        if score > best:
            best = score
            selected = epoch
            torch.save({"weights": model.state_dict(), "coordinates": coordinates}, args.output / "model.pt")
    model.load_state_dict(torch.load(args.output / "model.pt", weights_only=True)["weights"])
    report = {
        "scope": "NIST form fields 3–32 only. References are the prompted text.",
        "writer_split": "Writer serial modulo 10: 0 test, 1 validation, 2–9 training",
        "templates_with_references": sorted(references),
        "page_counts": counts,
        "selected_epoch": selected,
        "validation": evaluate(model, loaders["validation"]),
        "test": evaluate(model, loaders["test"]),
    }
    (args.output / "evaluation.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report["test"], indent=2))


class width_batches:
    def __init__(self, count, shuffle):
        self.groups = [list(range(start, min(start + 48, count))) for start in range(0, count, 48)]
        self.shuffle = shuffle
        self.random = random.Random(42)

    def __iter__(self):
        groups = self.groups.copy()
        if self.shuffle:
            self.random.shuffle(groups)
        return iter(groups)


@torch.inference_mode()
def read_page(image, model, coordinates):
    page = align(image, coordinates)
    output = {}
    for fields in (range(3, 31), (31, 32)):
        samples = [(field_image(page, coordinates[field]), "", field) for field in fields]
        images, lengths, _, indices = batch(samples)
        predictions = decode(field_logits(model(images, lengths), indices), lengths)
        output.update(zip(indices, predictions))
    return output


def extract(path, checkpoint):
    model = Recognizer().eval()
    saved = torch.load(checkpoint, weights_only=True, map_location="cpu")
    model.load_state_dict(saved["weights"])
    coordinates = saved["coordinates"]
    if path.suffix.lower() in {".png", ".jpg", ".jpeg"}:
        with Image.open(path) as image:
            return [{"fields": read_page(image, model, coordinates)}]
    if path.suffix.lower() != ".pdf":
        raise ValueError("Expected a PNG, JPEG, or PDF")
    import pypdfium2 as pdfium

    pages = []
    with pdfium.PdfDocument(path) as document:
        for page in document:
            try:
                text_page = page.get_textpage()
                try:
                    text = text_page.get_text_range().strip()
                finally:
                    text_page.close()
                bitmap = page.render(scale=3)
                try:
                    try:
                        result = {"fields": read_page(bitmap.to_pil(), model, coordinates)}
                    except ValueError:
                        if not text:
                            raise
                        result = {}
                finally:
                    bitmap.close()
                if text:
                    result["selectable_text"] = text
                pages.append(result)
            finally:
                page.close()
    return pages


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    training = commands.add_parser("train")
    training.add_argument("archive", type=Path)
    training.add_argument("--references", type=Path, default=PACKAGE)
    training.add_argument("--output", type=Path, default=OUTPUT)
    training.add_argument("--epochs", type=int, default=5)
    training.add_argument("--extra-pages", type=int, default=200)
    extraction = commands.add_parser("extract")
    extraction.add_argument("input", type=Path)
    extraction.add_argument("--model", type=Path, default=OUTPUT / "model.pt")
    args = parser.parse_args()
    cv2.setNumThreads(2)
    torch.set_num_threads(4)
    if args.command == "train":
        if args.epochs < 1 or args.extra_pages < 0:
            training.error("epochs must be positive and extra pages must be nonnegative")
        train(args, *nist_metadata(args.references))
    else:
        print(json.dumps(extract(args.input, args.model), indent=2))


if __name__ == "__main__":
    main()
