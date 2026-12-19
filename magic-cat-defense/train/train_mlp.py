"""
PyTorch MLP 手勢分類器訓練與匯出腳本
讀取 collect.html 匯出的 gesture_dataset.csv（42 維歸一化手部關鍵點特徵），
訓練輕量 MLP 並匯出權重至 ../model/gesture_mlp.json，供遊戲前端 js/gesture.js 即時推論。

使用方式：
    python train/train_mlp.py --data train/gesture_dataset.csv
"""

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, TensorDataset


class GestureMLP(nn.Module):
    def __init__(self, in_dim: int, num_classes: int):
        super().__init__()
        self.fc1 = nn.Linear(in_dim, 64)
        self.fc2 = nn.Linear(64, 32)
        self.fc3 = nn.Linear(32, num_classes)
        self.relu = nn.ReLU()
        self.dropout = nn.Dropout(p=0.15)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = self.dropout(self.relu(self.fc1(x)))
        x = self.dropout(self.relu(self.fc2(x)))
        return self.fc3(x)

    def export_layers(self):
        """匯出為前端 gesture.js 可直接推論的純 JSON 權重格式"""
        layers = []
        for layer in (self.fc1, self.fc2, self.fc3):
            layers.append({
                "W": np.round(layer.weight.detach().cpu().numpy(), 6).tolist(),
                "b": np.round(layer.bias.detach().cpu().numpy(), 6).tolist(),
            })
        return layers


def load_dataset(csv_path: Path):
    rows_by_label = defaultdict(list)
    with csv_path.open("r", encoding="utf-8") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header or len(header) < 2:
            raise ValueError("CSV 檔案格式錯誤或為空。")
        feature_dim = len(header) - 1

        for row in reader:
            if not row or len(row) != feature_dim + 1:
                continue
            label = row[0].strip().upper()
            feats = [float(v) for v in row[1:]]
            rows_by_label[label].append(feats)

    preferred_order = ["POINT", "PEACE", "OK", "THUMB", "SHAKA", "FIST", "PALM", "NONE"]
    labels = [lb for lb in preferred_order if lb in rows_by_label]
    for lb in sorted(rows_by_label.keys()):
        if lb not in labels:
            labels.append(lb)

    if len(labels) < 2:
        raise ValueError(f"至少需要 2 個手勢類別才能訓練，目前只有：{labels}")

    return rows_by_label, labels, feature_dim


def stratified_split(rows_by_label, labels, val_ratio=0.2, seed=42):
    rng = np.random.default_rng(seed)
    x_train, y_train, x_val, y_val = [], [], [], []

    for idx, lb in enumerate(labels):
        arr = np.asarray(rows_by_label[lb], dtype=np.float32)
        perm = rng.permutation(len(arr))
        arr = arr[perm]
        n_val = max(1, int(round(len(arr) * val_ratio)))
        x_val.append(arr[:n_val])
        y_val.append(np.full(n_val, idx, dtype=np.int64))
        x_train.append(arr[n_val:])
        y_train.append(np.full(len(arr) - n_val, idx, dtype=np.int64))

    return (
        np.concatenate(x_train, axis=0),
        np.concatenate(y_train, axis=0),
        np.concatenate(x_val, axis=0),
        np.concatenate(y_val, axis=0),
    )


def print_evaluation(y_true: np.ndarray, y_pred: np.ndarray, labels):
    n = len(labels)
    cm = np.zeros((n, n), dtype=np.int64)
    for t, p in zip(y_true, y_pred):
        cm[t, p] += 1

    acc = float((y_true == y_pred).mean())
    print("\n================ Validation Evaluation ================")
    print(f"Overall Accuracy: {acc * 100:.2f}% ({int((y_true == y_pred).sum())}/{len(y_true)})\n")

    print(f"{'Class':<10} {'Precision':>10} {'Recall':>10} {'F1':>10} {'Support':>10}")
    print("-" * 54)
    for i, lb in enumerate(labels):
        tp = cm[i, i]
        fp = cm[:, i].sum() - tp
        fn = cm[i, :].sum() - tp
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        print(f"{lb:<10} {prec:>10.4f} {rec:>10.4f} {f1:>10.4f} {int(cm[i, :].sum()):>10d}")

    print("\nConfusion Matrix (rows = True, cols = Pred):")
    header = " " * 10 + "".join(f"{lb:>8}" for lb in labels)
    print(header)
    for i, lb in enumerate(labels):
        row_str = f"{lb:<10}" + "".join(f"{int(cm[i, j]):>8d}" for j in range(n))
        print(row_str)
    print("=======================================================\n")
    return acc, cm


def try_save_cm_plot(cm: np.ndarray, labels, out_path: Path):
    try:
        import matplotlib.pyplot as plt
    except ImportError:
        return

    fig, ax = plt.subplots(figsize=(6, 5))
    im = ax.imshow(cm, cmap="Blues")
    ax.figure.colorbar(im, ax=ax)
    ax.set_xticks(range(len(labels)))
    ax.set_yticks(range(len(labels)))
    ax.set_xticklabels(labels)
    ax.set_yticklabels(labels)
    ax.set_xlabel("Predicted")
    ax.set_ylabel("True")
    ax.set_title("Gesture MLP Confusion Matrix")

    thresh = cm.max() / 2.0 if cm.max() > 0 else 0
    for i in range(len(labels)):
        for j in range(len(labels)):
            ax.text(
                j, i, str(int(cm[i, j])),
                ha="center", va="center",
                color="white" if cm[i, j] > thresh else "black",
            )

    fig.tight_layout()
    fig.savefig(out_path, dpi=150)
    plt.close(fig)
    print(f"Saved confusion matrix chart to: {out_path}")


def main():
    script_dir = Path(__file__).resolve().parent
    default_data = script_dir / "gesture_dataset.csv"
    default_out = script_dir.parent / "model" / "gesture_mlp.json"

    parser = argparse.ArgumentParser(description="Train PyTorch MLP for Magic Cat Defense")
    parser.add_argument("--data", type=Path, default=default_data, help="Path to gesture_dataset.csv")
    parser.add_argument("--out", type=Path, default=default_out, help="Output JSON weights path")
    parser.add_argument("--epochs", type=int, default=80, help="Training epochs")
    parser.add_argument("--batch-size", type=int, default=32, help="Batch size")
    parser.add_argument("--lr", type=float, default=1e-3, help="Learning rate")
    parser.add_argument("--threshold", type=float, default=0.78, help="Softmax confidence threshold")
    parser.add_argument("--seed", type=int, default=42, help="Random seed")
    args = parser.parse_args()

    if not args.data.exists():
        raise FileNotFoundError(
            f"找不到資料集：{args.data}\n"
            f"請先用 collect.html 採集並下載 gesture_dataset.csv，放到 {default_data} 或用 --data 指定路徑。"
        )

    torch.manual_seed(args.seed)
    np.random.seed(args.seed)

    rows_by_label, labels, feature_dim = load_dataset(args.data)
    print("Dataset summary:")
    for lb in labels:
        print(f"  - {lb}: {len(rows_by_label[lb])} samples")

    x_train, y_train, x_val, y_val = stratified_split(rows_by_label, labels, val_ratio=0.2, seed=args.seed)
    train_loader = DataLoader(
        TensorDataset(torch.from_numpy(x_train), torch.from_numpy(y_train)),
        batch_size=args.batch_size,
        shuffle=True,
    )

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = GestureMLP(feature_dim, len(labels)).to(device)
    criterion = nn.CrossEntropyLoss()
    optimizer = torch.optim.Adam(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

    x_val_t = torch.from_numpy(x_val).to(device)
    y_val_t = torch.from_numpy(y_val).to(device)

    best_val_acc = -1.0
    best_state = None

    for epoch in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        for bx, by in train_loader:
            bx, by = bx.to(device), by.to(device)
            optimizer.zero_grad()
            logits = model(bx)
            loss = criterion(logits, by)
            loss.backward()
            optimizer.step()
            total_loss += loss.item() * len(bx)
        scheduler.step()

        model.eval()
        with torch.no_grad():
            val_logits = model(x_val_t)
            val_preds = val_logits.argmax(dim=1)
            val_acc = (val_preds == y_val_t).float().mean().item()

        if val_acc >= best_val_acc:
            best_val_acc = val_acc
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

        if epoch == 1 or epoch % 10 == 0 or epoch == args.epochs:
            avg_loss = total_loss / len(x_train)
            print(f"Epoch {epoch:03d}/{args.epochs} | train_loss={avg_loss:.4f} | val_acc={val_acc * 100:.2f}%")

    model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        final_preds = model(x_val_t).argmax(dim=1).cpu().numpy()

    val_acc, cm = print_evaluation(y_val, final_preds, labels)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "framework": "pytorch",
        "feature_dim": feature_dim,
        "labels": labels,
        "confidence_threshold": args.threshold,
        "metrics": {
            "val_accuracy": round(val_acc, 4),
            "train_samples": int(len(x_train)),
            "val_samples": int(len(x_val)),
        },
        "layers": model.export_layers(),
    }

    with args.out.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)

    print(f"Exported trained MLP model to: {args.out}")
    try_save_cm_plot(cm, labels, script_dir / "confusion_matrix.png")


if __name__ == "__main__":
    main()
