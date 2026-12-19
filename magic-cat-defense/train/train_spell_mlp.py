"""
大招符咒辨識神經網路訓練與匯出腳本 (train/train_spell_mlp.py)
====================================================================
參考《古博誠的神經網路.ipynb》作業架構設計：
- 輸入：28x28 灰階影像拉平為 784 維向量，數值歸一化至 [0, 1]
- 隱藏層：6 層全連接層 (每層 64 個神經元 + ReLU)，對應作業中最佳結構
- 輸出層：5 類 Softmax（PENTAGRAM / HOURGLASS / TWIN_TRIANGLE / LIGHTNING / OTHER）
- 支援：
  1) TensorFlow / Keras 後端（與作業寫法一致，可直接於 Google Colab 執行）
  2) 純 NumPy 後端（本機無 TensorFlow 時自動啟用，數學完全等價）
  3) 讀取 collect_spell.html 手繪匯出的 spell_dataset.csv，並可搭配合成增強資料訓練
  4) 匯出純 JSON 權重至 ../model/spell_mlp.json，供前端 js/spell_ai.js 零依賴推論

使用方式：
    python train/train_spell_mlp.py
    python train/train_spell_mlp.py --data train/spell_dataset.csv --epochs 35
    python train/train_spell_mlp.py --loss mse --optimizer sgd --lr 0.067
"""

import argparse
import csv
import json
import math
from pathlib import Path

import numpy as np

# 與 js/spell_ai.js 完全一致的四種大招符咒模板 + 亂畫負樣本 (OTHER)
SPELL_LABELS = ["PENTAGRAM", "HOURGLASS", "TWIN_TRIANGLE", "LIGHTNING", "OTHER"]

SPELL_TEMPLATES = {
    "PENTAGRAM": [
        (0.20, 0.88),
        (0.50, 0.08),
        (0.80, 0.88),
        (0.10, 0.36),
        (0.90, 0.36),
        (0.20, 0.88),
    ],
    "HOURGLASS": [
        (0.18, 0.14),
        (0.82, 0.14),
        (0.18, 0.86),
        (0.82, 0.86),
        (0.18, 0.14),
    ],
    "TWIN_TRIANGLE": [
        (0.14, 0.18),
        (0.14, 0.82),
        (0.50, 0.50),
        (0.86, 0.18),
        (0.86, 0.82),
        (0.50, 0.50),
        (0.14, 0.18),
    ],
    "LIGHTNING": [
        (0.68, 0.08),
        (0.22, 0.48),
        (0.64, 0.48),
        (0.28, 0.92),
    ],
}

# 28x28 光柵化參數（必須與 js/spell_ai.js 及 collect_spell.html 完全一致）
GRID_SIZE = 28
TARGET_SPAN = 20.0
BRUSH_SIGMA = 0.95
BRUSH_CUTOFF = 3.0


def rasterize_points_to_28x28(points: np.ndarray) -> np.ndarray:
    """
    將任意尺寸的折線點列 (N, 2) 等比例歸一化並光柵化為 28x28 灰階圖（拉平為 784 維 float32）。
    使用解析線段距離 + 高斯筆刷，確保 Python 訓練與瀏覽器 JS 推論產生完全一致的像素特徵。
    """
    pts = np.asarray(points, dtype=np.float32)
    if pts.ndim != 2 or len(pts) < 2:
        return np.zeros(GRID_SIZE * GRID_SIZE, dtype=np.float32)

    min_xy = pts.min(axis=0)
    max_xy = pts.max(axis=0)
    span = float(max(max_xy[0] - min_xy[0], max_xy[1] - min_xy[1], 1e-6))
    center = (min_xy + max_xy) * 0.5
    half_grid = (GRID_SIZE - 1) * 0.5  # 13.5

    mapped = half_grid + ((pts - center) / span) * TARGET_SPAN  # (N, 2)

    # 計算每個像素到所有線段的最短距離平方
    yy, xx = np.mgrid[0:GRID_SIZE, 0:GRID_SIZE].astype(np.float32)
    min_d2 = np.full((GRID_SIZE, GRID_SIZE), 1e9, dtype=np.float32)

    a = mapped[:-1]  # (M, 2)
    b = mapped[1:]   # (M, 2)
    ab = b - a       # (M, 2)
    ab_len2 = np.sum(ab * ab, axis=1)

    for i in range(len(a)):
        ax, ay = a[i]
        bx, by = b[i]
        # Bounding-box 快速剪枝（只計算筆刷範圍內的像素）
        x0 = max(0, int(math.floor(min(ax, bx) - BRUSH_CUTOFF)))
        x1 = min(GRID_SIZE - 1, int(math.ceil(max(ax, bx) + BRUSH_CUTOFF)))
        y0 = max(0, int(math.floor(min(ay, by) - BRUSH_CUTOFF)))
        y1 = min(GRID_SIZE - 1, int(math.ceil(max(ay, by) + BRUSH_CUTOFF)))
        if x0 > x1 or y0 > y1:
            continue

        px = xx[y0 : y1 + 1, x0 : x1 + 1]
        py = yy[y0 : y1 + 1, x0 : x1 + 1]
        dx = ab[i, 0]
        dy = ab[i, 1]
        l2 = ab_len2[i]

        if l2 < 1e-9:
            d2 = (px - ax) ** 2 + (py - ay) ** 2
        else:
            t = ((px - ax) * dx + (py - ay) * dy) / l2
            t = np.clip(t, 0.0, 1.0)
            proj_x = ax + t * dx
            proj_y = ay + t * dy
            d2 = (px - proj_x) ** 2 + (py - proj_y) ** 2

        sub = min_d2[y0 : y1 + 1, x0 : x1 + 1]
        np.minimum(sub, d2, out=sub)

    inv_2sig2 = 1.0 / (2.0 * BRUSH_SIGMA * BRUSH_SIGMA)
    img = np.where(min_d2 <= BRUSH_CUTOFF * BRUSH_CUTOFF, np.exp(-min_d2 * inv_2sig2), 0.0)
    return img.astype(np.float32).reshape(-1)


def _resample_polyline(pts: np.ndarray, n_samples: int) -> np.ndarray:
    segs = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    cum = np.concatenate(([0.0], np.cumsum(segs)))
    total = cum[-1]
    if total < 1e-6:
        return np.repeat(pts[:1], n_samples, axis=0)
    targets = np.linspace(0.0, total, n_samples)
    xs = np.interp(targets, cum, pts[:, 0])
    ys = np.interp(targets, cum, pts[:, 1])
    return np.stack([xs, ys], axis=1)


def _augment_rune_stroke(vertices, rng: np.random.Generator) -> np.ndarray:
    """模擬真實玩家用滑鼠一筆畫描繪符咒的各種變形、手抖、旋轉與縮放"""
    pts = np.asarray(vertices, dtype=np.float32).copy()

    # 隨機反向描繪
    if rng.random() < 0.45:
        pts = pts[::-1]

    # 若為閉合圖形，偶爾從不同頂點起筆
    is_closed = np.linalg.norm(pts[0] - pts[-1]) < 1e-3
    if is_closed and len(pts) > 3 and rng.random() < 0.35:
        shift = int(rng.integers(0, len(pts) - 1))
        ring = pts[:-1]
        ring = np.roll(ring, -shift, axis=0)
        pts = np.vstack([ring, ring[:1]])

    # 頂點位置微幅隨機偏移（模擬手畫比例不完全精準）
    vertex_noise = rng.normal(0.0, rng.uniform(0.015, 0.055), size=pts.shape)
    pts = pts + vertex_noise
    if is_closed and rng.random() < 0.5:
        # 閉合起終點可能沒完全接上
        pts[-1] = pts[0] + rng.normal(0.0, 0.04, size=2)

    # 重採樣為連續滑鼠點列
    n_pts = int(rng.integers(32, 64))
    stroke = _resample_polyline(pts, n_pts)

    # 平滑低頻彎曲（模擬手部弧度）
    t = np.linspace(0.0, 2.0 * np.pi, n_pts)
    freq = rng.uniform(1.0, 2.5)
    phase = rng.uniform(0.0, 2.0 * np.pi)
    amp = rng.uniform(0.005, 0.028)
    stroke[:, 0] += amp * np.sin(freq * t + phase)
    stroke[:, 1] += amp * np.cos(freq * t + phase * 0.7)

    # 高頻微抖動
    stroke += rng.normal(0.0, rng.uniform(0.003, 0.012), size=stroke.shape)

    # 隨機小角度旋轉 (-18° ~ +18°) 與非等比縮放 / 錯切
    angle = math.radians(rng.uniform(-18.0, 18.0))
    c, s = math.cos(angle), math.sin(angle)
    rot = np.array([[c, -s], [s, c]], dtype=np.float32)
    scale_xy = np.array([rng.uniform(0.84, 1.18), rng.uniform(0.84, 1.18)], dtype=np.float32)
    shear = np.array([[1.0, rng.uniform(-0.12, 0.12)], [rng.uniform(-0.12, 0.12), 1.0]], dtype=np.float32)

    center = stroke.mean(axis=0)
    stroke = (stroke - center) * scale_xy
    stroke = stroke @ shear.T @ rot.T + center

    # 偶爾截斷最後一小段（模擬玩家差一點沒畫完，但仍可辨識）
    if rng.random() < 0.25:
        keep = int(len(stroke) * rng.uniform(0.84, 0.98))
        stroke = stroke[: max(10, keep)]

    return stroke


def _generate_other_stroke(rng: np.random.Generator) -> np.ndarray:
    """生成負樣本 OTHER：隨機塗鴉、直線、圓圈、螺旋、V字、三角形、不完整殘缺符咒"""
    kind = int(rng.integers(0, 7))
    if kind == 0:
        # 單純直線或折線
        n = int(rng.integers(2, 4))
        pts = rng.uniform(0.1, 0.9, size=(n, 2))
        return _resample_polyline(pts, 36) + rng.normal(0, 0.012, size=(36, 2))
    elif kind == 1:
        # 圓形 / 橢圓 / 弧線
        theta = np.linspace(0, rng.uniform(np.pi, 2.4 * np.pi), 44)
        rx, ry = rng.uniform(0.2, 0.42), rng.uniform(0.2, 0.42)
        pts = np.stack([0.5 + rx * np.cos(theta), 0.5 + ry * np.sin(theta)], axis=1)
        return pts + rng.normal(0, 0.015, size=pts.shape)
    elif kind == 2:
        # 螺旋或亂繞塗鴉
        theta = np.linspace(0, rng.uniform(3.0 * np.pi, 6.0 * np.pi), 60)
        r = np.linspace(0.05, 0.42, 60)
        pts = np.stack([0.5 + r * np.cos(theta), 0.5 + r * np.sin(theta)], axis=1)
        return pts + rng.normal(0, 0.02, size=pts.shape)
    elif kind == 3:
        # 隨機遊走塗鴉
        steps = rng.normal(0, 0.09, size=(48, 2))
        pts = np.cumsum(steps, axis=0)
        return pts
    elif kind == 4:
        # 正方形 / 單一三角形（避免和雙三角或沙漏混淆）
        if rng.random() < 0.5:
            verts = np.array([[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8], [0.2, 0.2]])
        else:
            verts = np.array([[0.5, 0.15], [0.85, 0.82], [0.15, 0.82], [0.5, 0.15]])
        verts = verts + rng.normal(0, 0.04, size=verts.shape)
        return _resample_polyline(verts, 40)
    elif kind == 5:
        # 波浪線 / S 形
        t = np.linspace(0, 1, 45)
        x = t
        y = 0.5 + 0.3 * np.sin(t * rng.uniform(2.0, 5.0) * np.pi)
        pts = np.stack([x, y], axis=1)
        if rng.random() < 0.5:
            pts = pts[:, ::-1]
        return pts
    else:
        # 嚴重殘缺的符咒（只畫不到一半）
        key = list(SPELL_TEMPLATES.keys())[int(rng.integers(0, len(SPELL_TEMPLATES)))]
        stroke = _augment_rune_stroke(SPELL_TEMPLATES[key], rng)
        cut = max(4, int(len(stroke) * rng.uniform(0.22, 0.45)))
        return stroke[:cut]


def generate_synthetic_dataset(samples_per_class: int, seed: int = 42):
    rng = np.random.default_rng(seed)
    xs, ys = [], []
    for cls_idx, label in enumerate(SPELL_LABELS):
        for _ in range(samples_per_class):
            if label == "OTHER":
                stroke = _generate_other_stroke(rng)
            else:
                stroke = _augment_rune_stroke(SPELL_TEMPLATES[label], rng)
            feat = rasterize_points_to_28x28(stroke)
            xs.append(feat)
            ys.append(cls_idx)
    return np.asarray(xs, dtype=np.float32), np.asarray(ys, dtype=np.int64)


def load_csv_dataset(csv_path: Path):
    """讀取 collect_spell.html 匯出的 CSV（格式：label, p0, p1, ..., p783）"""
    label_to_idx = {lb: i for i, lb in enumerate(SPELL_LABELS)}
    xs, ys = [], []
    with csv_path.open("r", encoding="utf-8") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header or len(header) != GRID_SIZE * GRID_SIZE + 1:
            raise ValueError(f"CSV 欄位數應為 {GRID_SIZE * GRID_SIZE + 1} (label + 784 像素)，實際為 {len(header) if header else 0}")
        for row in reader:
            if not row or len(row) != GRID_SIZE * GRID_SIZE + 1:
                continue
            lb = row[0].strip().upper()
            if lb not in label_to_idx:
                continue
            pixels = np.asarray([float(v) for v in row[1:]], dtype=np.float32)
            # 若輸入為 0~255 則自動縮放至 [0, 1]
            if pixels.max() > 1.5:
                pixels = pixels / 255.0
            xs.append(np.clip(pixels, 0.0, 1.0))
            ys.append(label_to_idx[lb])
    if not xs:
        return np.empty((0, GRID_SIZE * GRID_SIZE), dtype=np.float32), np.empty((0,), dtype=np.int64)
    return np.asarray(xs, dtype=np.float32), np.asarray(ys, dtype=np.int64)


def stratified_split(x: np.ndarray, y: np.ndarray, val_ratio: float = 0.2, seed: int = 42):
    rng = np.random.default_rng(seed)
    train_idx, val_idx = [], []
    for c in range(len(SPELL_LABELS)):
        idx = np.where(y == c)[0]
        if len(idx) == 0:
            continue
        rng.shuffle(idx)
        n_val = max(1, int(round(len(idx) * val_ratio)))
        val_idx.append(idx[:n_val])
        train_idx.append(idx[n_val:])
    tr = np.concatenate(train_idx)
    va = np.concatenate(val_idx)
    rng.shuffle(tr)
    rng.shuffle(va)
    return x[tr], y[tr], x[va], y[va]


# ====================================================================
# 後端 A：TensorFlow / Keras（完全比照作業《古博誠的神經網路.ipynb》）
# ====================================================================
def train_with_keras(x_train, y_train, x_val, y_val, hidden_layers, epochs, batch_size, loss_name, opt_name, lr, seed):
    import tensorflow as tf
    from tensorflow.keras.layers import Dense
    from tensorflow.keras.models import Sequential
    from tensorflow.keras.optimizers import Adam, SGD
    from tensorflow.keras.utils import to_categorical

    tf.keras.utils.set_random_seed(seed)

    num_classes = len(SPELL_LABELS)
    y_train_oh = to_categorical(y_train, num_classes)
    y_val_oh = to_categorical(y_val, num_classes)

    model = Sequential()
    for i, units in enumerate(hidden_layers):
        if i == 0:
            model.add(Dense(units, input_dim=GRID_SIZE * GRID_SIZE, activation="relu"))
        else:
            model.add(Dense(units, activation="relu"))
    model.add(Dense(num_classes, activation="softmax"))

    if opt_name == "sgd":
        optimizer = SGD(learning_rate=lr)
    else:
        optimizer = Adam(learning_rate=lr)

    model.compile(loss=loss_name, optimizer=optimizer, metrics=["accuracy"])
    model.summary()

    hist = model.fit(
        x_train,
        y_train_oh,
        epochs=epochs,
        batch_size=batch_size,
        validation_data=(x_val, y_val_oh),
        verbose=1,
    )

    val_probs = model.predict(x_val, verbose=0)
    val_preds = np.argmax(val_probs, axis=-1)

    exported_layers = []
    for layer in model.layers:
        w, b = layer.get_weights()
        # Keras Dense 權重形狀為 (in_dim, out_dim)，轉置為 (out_dim, in_dim) 對齊前端推論格式
        exported_layers.append({
            "W": np.round(w.T, 6).tolist(),
            "b": np.round(b, 6).tolist(),
        })

    history = {
        "train_acc": [float(v) for v in hist.history["accuracy"]],
        "val_acc": [float(v) for v in hist.history["val_accuracy"]],
        "train_loss": [float(v) for v in hist.history["loss"]],
        "val_loss": [float(v) for v in hist.history["val_loss"]],
    }
    return exported_layers, val_preds, history, "keras"


# ====================================================================
# 後端 B：純 NumPy MLP（本機無 TensorFlow 時自動使用，架構與作業 100% 相同）
# ====================================================================
def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - logits.max(axis=1, keepdims=True)
    exp = np.exp(shifted)
    return exp / exp.sum(axis=1, keepdims=True)


def train_with_numpy(x_train, y_train, x_val, y_val, hidden_layers, epochs, batch_size, loss_name, opt_name, lr, seed):
    rng = np.random.default_rng(seed)
    num_classes = len(SPELL_LABELS)
    dims = [GRID_SIZE * GRID_SIZE] + list(hidden_layers) + [num_classes]

    # He 初始化（適合 ReLU 多層網路）
    weights = []
    biases = []
    for i in range(len(dims) - 1):
        scale = math.sqrt(2.0 / dims[i]) if i < len(dims) - 2 else math.sqrt(1.0 / dims[i])
        weights.append((rng.normal(0.0, scale, size=(dims[i], dims[i + 1]))).astype(np.float32))
        biases.append(np.zeros(dims[i + 1], dtype=np.float32))

    # 印出類似 Keras model.summary() 的架構表
    print("\nModel: Sequential (NumPy fallback, identical to Keras architecture)")
    print("-" * 56)
    total_params = 0
    for i in range(len(weights)):
        act = "relu" if i < len(weights) - 1 else "softmax"
        p = weights[i].size + biases[i].size
        total_params += p
        print(f" dense_{i + 1:<2d} ({act:<7s}) | Output: ({dims[i + 1]:>3d}) | Params: {p:>7,d}")
    print("-" * 56)
    print(f"Total trainable params: {total_params:,d}\n")

    # Adam 狀態
    m_w = [np.zeros_like(w) for w in weights]
    v_w = [np.zeros_like(w) for w in weights]
    m_b = [np.zeros_like(b) for b in biases]
    v_b = [np.zeros_like(b) for b in biases]
    beta1, beta2, eps = 0.9, 0.999, 1e-8
    step = 0

    y_train_oh = np.eye(num_classes, dtype=np.float32)[y_train]
    y_val_oh = np.eye(num_classes, dtype=np.float32)[y_val]

    def forward(x_in):
        zs, acts = [], [x_in]
        h = x_in
        for i in range(len(weights)):
            z = h @ weights[i] + biases[i]
            zs.append(z)
            if i < len(weights) - 1:
                h = np.maximum(0.0, z)
            else:
                h = _softmax(z)
            acts.append(h)
        return zs, acts

    def compute_loss(probs, y_oh):
        if loss_name == "mse":
            return float(np.mean((probs - y_oh) ** 2))
        return float(-np.mean(np.sum(y_oh * np.log(np.clip(probs, 1e-7, 1.0)), axis=1)))

    history = {"train_acc": [], "val_acc": [], "train_loss": [], "val_loss": []}
    best_val_acc = -1.0
    best_params = None

    n_train = len(x_train)
    for epoch in range(1, epochs + 1):
        perm = rng.permutation(n_train)
        x_shuf = x_train[perm]
        y_shuf = y_train_oh[perm]

        for start in range(0, n_train, batch_size):
            bx = x_shuf[start : start + batch_size]
            by = y_shuf[start : start + batch_size]
            bsz = len(bx)

            zs, acts = forward(bx)
            probs = acts[-1]

            if loss_name == "mse":
                # d(MSE)/dz = d(MSE)/dp * dp/dz (Softmax Jacobian)
                dp = (2.0 / (bsz * num_classes)) * (probs - by)
                dot = np.sum(dp * probs, axis=1, keepdims=True)
                dz = probs * (dp - dot)
            else:
                # Categorical Cross-Entropy + Softmax 簡潔梯度
                dz = (probs - by) / bsz

            grad_w = [None] * len(weights)
            grad_b = [None] * len(biases)

            for i in range(len(weights) - 1, -1, -1):
                grad_w[i] = acts[i].T @ dz + 1e-4 * weights[i]
                grad_b[i] = dz.sum(axis=0)
                if i > 0:
                    dh = dz @ weights[i].T
                    dz = dh * (zs[i - 1] > 0.0)

            step += 1
            for i in range(len(weights)):
                if opt_name == "sgd":
                    weights[i] -= lr * grad_w[i]
                    biases[i] -= lr * grad_b[i]
                else:
                    m_w[i] = beta1 * m_w[i] + (1.0 - beta1) * grad_w[i]
                    v_w[i] = beta2 * v_w[i] + (1.0 - beta2) * (grad_w[i] ** 2)
                    m_b[i] = beta1 * m_b[i] + (1.0 - beta1) * grad_b[i]
                    v_b[i] = beta2 * v_b[i] + (1.0 - beta2) * (grad_b[i] ** 2)

                    mw_hat = m_w[i] / (1.0 - beta1 ** step)
                    vw_hat = v_w[i] / (1.0 - beta2 ** step)
                    mb_hat = m_b[i] / (1.0 - beta1 ** step)
                    vb_hat = v_b[i] / (1.0 - beta2 ** step)

                    weights[i] -= lr * mw_hat / (np.sqrt(vw_hat) + eps)
                    biases[i] -= lr * mb_hat / (np.sqrt(vb_hat) + eps)

        _, tr_acts = forward(x_train)
        _, va_acts = forward(x_val)
        tr_loss = compute_loss(tr_acts[-1], y_train_oh)
        va_loss = compute_loss(va_acts[-1], y_val_oh)
        tr_acc = float((np.argmax(tr_acts[-1], axis=1) == y_train).mean())
        va_acc = float((np.argmax(va_acts[-1], axis=1) == y_val).mean())

        history["train_loss"].append(tr_loss)
        history["val_loss"].append(va_loss)
        history["train_acc"].append(tr_acc)
        history["val_acc"].append(va_acc)

        if va_acc >= best_val_acc:
            best_val_acc = va_acc
            best_params = ([w.copy() for w in weights], [b.copy() for b in biases])

        if epoch == 1 or epoch % 5 == 0 or epoch == epochs:
            print(
                f"Epoch {epoch:02d}/{epochs} | "
                f"loss={tr_loss:.4f} acc={tr_acc * 100:.2f}% | "
                f"val_loss={va_loss:.4f} val_acc={va_acc * 100:.2f}%"
            )

    weights, biases = best_params
    _, final_acts = forward(x_val)
    val_preds = np.argmax(final_acts[-1], axis=1)

    exported_layers = []
    for w, b in zip(weights, biases):
        exported_layers.append({
            "W": np.round(w.T, 5).tolist(),
            "b": np.round(b, 5).tolist(),
        })

    return exported_layers, val_preds, history, "numpy-keras-compat"


def print_evaluation(y_true: np.ndarray, y_pred: np.ndarray):
    n = len(SPELL_LABELS)
    cm = np.zeros((n, n), dtype=np.int64)
    for t, p in zip(y_true, y_pred):
        cm[t, p] += 1

    acc = float((y_true == y_pred).mean())
    print("\n================ Validation Evaluation ================")
    print(f"Overall Accuracy: {acc * 100:.2f}% ({int((y_true == y_pred).sum())}/{len(y_true)})\n")
    print(f"{'Class':<15} {'Precision':>10} {'Recall':>10} {'F1':>10} {'Support':>10}")
    print("-" * 59)
    for i, lb in enumerate(SPELL_LABELS):
        tp = cm[i, i]
        fp = cm[:, i].sum() - tp
        fn = cm[i, :].sum() - tp
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        print(f"{lb:<15} {prec:>10.4f} {rec:>10.4f} {f1:>10.4f} {int(cm[i, :].sum()):>10d}")

    print("\nConfusion Matrix (rows = True, cols = Pred):")
    print(" " * 15 + "".join(f"{lb[:10]:>12}" for lb in SPELL_LABELS))
    for i, lb in enumerate(SPELL_LABELS):
        print(f"{lb:<15}" + "".join(f"{int(cm[i, j]):>12d}" for j in range(n)))
    print("=======================================================\n")
    return acc, cm


def save_plots(cm, history, x_samples, y_samples, out_dir: Path):
    try:
        import matplotlib.pyplot as plt
    except ImportError:
        return

    # 1. 混淆矩陣
    fig, ax = plt.subplots(figsize=(6.5, 5.5))
    im = ax.imshow(cm, cmap="Blues")
    ax.figure.colorbar(im, ax=ax)
    ax.set_xticks(range(len(SPELL_LABELS)))
    ax.set_yticks(range(len(SPELL_LABELS)))
    ax.set_xticklabels(SPELL_LABELS, rotation=22, ha="right")
    ax.set_yticklabels(SPELL_LABELS)
    ax.set_xlabel("Predicted")
    ax.set_ylabel("True")
    ax.set_title("Spell Rune MLP Confusion Matrix (28x28 -> 64x6 -> 5)")
    thresh = cm.max() / 2.0 if cm.max() > 0 else 0
    for i in range(len(SPELL_LABELS)):
        for j in range(len(SPELL_LABELS)):
            ax.text(j, i, str(int(cm[i, j])), ha="center", va="center", color="white" if cm[i, j] > thresh else "black")
    fig.tight_layout()
    fig.savefig(out_dir / "spell_confusion_matrix.png", dpi=150)
    plt.close(fig)

    # 2. 訓練曲線（對應作業的 history plot）
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10, 4))
    epochs_x = range(1, len(history["train_acc"]) + 1)
    ax1.plot(epochs_x, history["train_acc"], label="train")
    ax1.plot(epochs_x, history["val_acc"], label="val")
    ax1.set_title("Accuracy")
    ax1.set_xlabel("Epoch")
    ax1.legend()
    ax2.plot(epochs_x, history["train_loss"], label="train")
    ax2.plot(epochs_x, history["val_loss"], label="val")
    ax2.set_title("Loss")
    ax2.set_xlabel("Epoch")
    ax2.legend()
    fig.tight_layout()
    fig.savefig(out_dir / "spell_training_curve.png", dpi=150)
    plt.close(fig)

    # 3. 28x28 樣本預覽圖（對應作業的 show_xy）
    fig, axes = plt.subplots(len(SPELL_LABELS), 5, figsize=(8, 8))
    for r, lb in enumerate(SPELL_LABELS):
        idxs = np.where(y_samples == r)[0][:5]
        for c in range(5):
            ax = axes[r, c]
            ax.set_xticks([])
            ax.set_yticks([])
            if c < len(idxs):
                ax.imshow(x_samples[idxs[c]].reshape(GRID_SIZE, GRID_SIZE), cmap="Greys")
            if c == 0:
                ax.set_ylabel(lb, fontsize=8)
    fig.suptitle("28x28 Rune Samples Preview (MNIST-style)")
    fig.tight_layout()
    fig.savefig(out_dir / "spell_samples_preview.png", dpi=140)
    plt.close(fig)
    print(f"Saved charts to: {out_dir}")


def main():
    script_dir = Path(__file__).resolve().parent
    default_data = script_dir / "spell_dataset.csv"
    default_out = script_dir.parent / "model" / "spell_mlp.json"

    parser = argparse.ArgumentParser(description="Train 28x28 Spell Rune MLP (based on MNIST homework)")
    parser.add_argument("--data", type=Path, default=default_data, help="Optional hand-drawn CSV from collect_spell.html")
    parser.add_argument("--out", type=Path, default=default_out, help="Output JSON weights path")
    parser.add_argument("--synthetic-per-class", type=int, default=400, help="Synthetic augmented samples per class")
    parser.add_argument("--hidden", type=str, default="64,64,64,64,64,64", help="Hidden layer units (default: 6x64 like homework)")
    parser.add_argument("--epochs", type=int, default=30, help="Training epochs")
    parser.add_argument("--batch-size", type=int, default=32, help="Batch size")
    parser.add_argument("--loss", choices=["categorical_crossentropy", "mse"], default="categorical_crossentropy")
    parser.add_argument("--optimizer", choices=["adam", "sgd"], default="adam")
    parser.add_argument("--lr", type=float, default=None, help="Learning rate (default: 0.001 for adam, 0.067 for sgd)")
    parser.add_argument("--backend", choices=["auto", "keras", "numpy"], default="auto")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    hidden_layers = [int(u.strip()) for u in args.hidden.split(",") if u.strip()]
    lr = args.lr if args.lr is not None else (0.067 if args.optimizer == "sgd" else 0.001)

    xs_list, ys_list = [], []
    if args.synthetic_per_class > 0:
        sx, sy = generate_synthetic_dataset(args.synthetic_per_class, seed=args.seed)
        xs_list.append(sx)
        ys_list.append(sy)
        print(f"Generated {len(sx)} synthetic 28x28 rune samples ({args.synthetic_per_class} per class).")

    if args.data.exists():
        cx, cy = load_csv_dataset(args.data)
        if len(cx) > 0:
            xs_list.append(cx)
            ys_list.append(cy)
            print(f"Loaded {len(cx)} hand-drawn samples from {args.data}.")
    else:
        print(f"No hand-drawn CSV found at {args.data}; training with synthetic samples only.")

    x_all = np.concatenate(xs_list, axis=0)
    y_all = np.concatenate(ys_list, axis=0)
    x_train, y_train, x_val, y_val = stratified_split(x_all, y_all, val_ratio=0.2, seed=args.seed)

    print(f"Architecture: 784 -> {' -> '.join(map(str, hidden_layers))} -> {len(SPELL_LABELS)}")
    print(f"Config: loss={args.loss}, optimizer={args.optimizer}, lr={lr}, epochs={args.epochs}, batch_size={args.batch_size}")

    use_keras = False
    if args.backend in ("auto", "keras"):
        try:
            import tensorflow  # noqa: F401
            use_keras = True
        except ImportError:
            if args.backend == "keras":
                raise RuntimeError("找不到 tensorflow，請安裝 tensorflow 或改用 --backend numpy")
            print("TensorFlow not installed locally -> using NumPy backend (identical architecture).")

    if use_keras:
        layers, val_preds, history, fw = train_with_keras(
            x_train, y_train, x_val, y_val, hidden_layers, args.epochs, args.batch_size, args.loss, args.optimizer, lr, args.seed
        )
    else:
        layers, val_preds, history, fw = train_with_numpy(
            x_train, y_train, x_val, y_val, hidden_layers, args.epochs, args.batch_size, args.loss, args.optimizer, lr, args.seed
        )

    val_acc, cm = print_evaluation(y_val, val_preds)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "framework": fw,
        "input_shape": [GRID_SIZE, GRID_SIZE],
        "feature_dim": GRID_SIZE * GRID_SIZE,
        "raster_config": {
            "grid_size": GRID_SIZE,
            "target_span": TARGET_SPAN,
            "brush_sigma": BRUSH_SIGMA,
            "brush_cutoff": BRUSH_CUTOFF,
        },
        "hidden_layers": hidden_layers,
        "labels": SPELL_LABELS,
        "metrics": {
            "val_accuracy": round(val_acc, 4),
            "train_samples": int(len(x_train)),
            "val_samples": int(len(x_val)),
        },
        "layers": layers,
    }

    with args.out.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)

    print(f"Exported trained Spell MLP model to: {args.out} ({args.out.stat().st_size / 1024:.1f} KB)")
    save_plots(cm, history, x_val, y_val, script_dir)


if __name__ == "__main__":
    main()
