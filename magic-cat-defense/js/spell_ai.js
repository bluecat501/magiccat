// ==========================================
// 大招「滑鼠符咒描繪」採集器與 28×28 MLP + 幾何融合評分引擎 (js/spell_ai.js)
// 參考 MNIST 全連接神經網路（784 -> 64×6 ReLU -> 5 Softmax），
// 優先使用自訓 model/spell_mlp.json 進行符咒判別並與幾何完成度融合評分，
// 若尚未載入模型則自動退回純幾何規則評分。
// ==========================================

let _spellMlpModel = null;
let _spellModelLoadPromise = null;

const RASTER_GRID_SIZE = 28;
const RASTER_TARGET_SPAN = 20.0;
const RASTER_BRUSH_SIGMA = 0.95;
const RASTER_BRUSH_CUTOFF = 3.0;

export const SPELL_GRADES = {
    PERFECT: {
        id: 'PERFECT',
        title: 'Perfect',
        minScore: 88,
        color: '#d4ae62',
        glow: 'rgba(212, 174, 98, 0.45)',
        description: 'Clears all foes including elites and restores 1 HP'
    },
    GREAT: {
        id: 'GREAT',
        title: 'Great',
        minScore: 70,
        color: '#f1ece0',
        glow: 'rgba(241, 236, 224, 0.35)',
        description: 'Clears normal ghosts and heavily damages elites'
    },
    GOOD: {
        id: 'GOOD',
        title: 'Good',
        minScore: 50,
        color: '#b6b1a6',
        glow: 'rgba(182, 177, 166, 0.3)',
        description: 'Clears nearby ghosts and knocks back remaining foes'
    },
    FAILED: {
        id: 'FAILED',
        title: 'Failed',
        minScore: 0,
        color: '#827f78',
        glow: 'rgba(130, 127, 120, 0.25)',
        description: 'Rune shattered with weak pushback'
    }
};

// 評分公式權重常數（方便展示與微調）
export const SCORING_WEIGHTS = {
    COVERAGE: 0.45,   // 覆蓋率 (Recall)：防止偷懶只畫一半
    PRECISION: 0.40,  // 精準度 (Chamfer Distance)：防止全螢幕亂塗鴉
    ORDER: 0.15       // 筆畫方向與轉折順序一致性
};

// 四種標準參考符咒模板（頂點座標位於 [0, 1] x [0, 1] 規範空間，皆為一筆畫可完成）
export const SPELL_TEMPLATES = [
    {
        id: 'PENTAGRAM',
        name: 'Pentagram Seal',
        subtitle: 'Pentagram Seal',
        vertices: [
            { x: 0.20, y: 0.88 },
            { x: 0.50, y: 0.08 },
            { x: 0.80, y: 0.88 },
            { x: 0.10, y: 0.36 },
            { x: 0.90, y: 0.36 },
            { x: 0.20, y: 0.88 }
        ]
    },
    {
        id: 'HOURGLASS',
        name: 'Hourglass Rune',
        subtitle: 'Hourglass Rune',
        vertices: [
            { x: 0.18, y: 0.14 },
            { x: 0.82, y: 0.14 },
            { x: 0.18, y: 0.86 },
            { x: 0.82, y: 0.86 },
            { x: 0.18, y: 0.14 }
        ]
    },
    {
        id: 'TWIN_TRIANGLE',
        name: 'Twin-Triangle Crest',
        subtitle: 'Twin-Triangle Crest',
        vertices: [
            { x: 0.14, y: 0.18 },
            { x: 0.14, y: 0.82 },
            { x: 0.50, y: 0.50 },
            { x: 0.86, y: 0.18 },
            { x: 0.86, y: 0.82 },
            { x: 0.50, y: 0.50 },
            { x: 0.14, y: 0.18 }
        ]
    },
    {
        id: 'LIGHTNING',
        name: 'Lightning Glyph',
        subtitle: 'Lightning Glyph',
        vertices: [
            { x: 0.68, y: 0.08 },
            { x: 0.22, y: 0.48 },
            { x: 0.64, y: 0.48 },
            { x: 0.28, y: 0.92 }
        ]
    }
];

function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function pathLength(points) {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
        total += dist(points[i - 1], points[i]);
    }
    return total;
}

// 計算點 p 到線段 ab 的最短距離
function pointToSegmentDist(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) return dist(p, a);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const projX = a.x + t * dx;
    const projY = a.y + t * dy;
    return Math.hypot(p.x - projX, p.y - projY);
}

// 計算點 p 到折線集合的最短距離
function pointToPolylineDist(p, polylineVertices) {
    let minD = Infinity;
    for (let i = 1; i < polylineVertices.length; i++) {
        const d = pointToSegmentDist(p, polylineVertices[i - 1], polylineVertices[i]);
        if (d < minD) minD = d;
    }
    return minD;
}

// 將折線均勻重採樣為 N 個等距點
export function resamplePolyline(points, numSamples = 72) {
    if (!points || points.length === 0) return [];
    if (points.length === 1) return Array.from({ length: numSamples }, () => ({ ...points[0] }));

    const totalLen = pathLength(points);
    if (totalLen < 1e-6) {
        return Array.from({ length: numSamples }, () => ({ ...points[0] }));
    }

    const step = totalLen / (numSamples - 1);
    const out = [{ x: points[0].x, y: points[0].y }];
    let acc = 0;
    let prev = points[0];

    for (let i = 1; i < points.length; i++) {
        let curr = points[i];
        let segLen = dist(prev, curr);

        while (acc + segLen >= step && out.length < numSamples) {
            const remain = step - acc;
            const ratio = segLen > 1e-9 ? remain / segLen : 0;
            const nx = prev.x + ratio * (curr.x - prev.x);
            const ny = prev.y + ratio * (curr.y - prev.y);
            const newPt = { x: nx, y: ny };
            out.push(newPt);
            prev = newPt;
            segLen = dist(prev, curr);
            acc = 0;
        }
        acc += segLen;
        prev = curr;
    }

    while (out.length < numSamples) {
        const last = points[points.length - 1];
        out.push({ x: last.x, y: last.y });
    }
    return out;
}

// 等比例 Bounding Box 歸一化（置中於 [0.5, 0.5]，長邊縮放至 0.84，保留形狀長寬比）
function normalizeBoundingBox(points) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
    }

    const w = maxX - minX;
    const h = maxY - minY;
    const scale = Math.max(w, h, 1e-6);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const targetSpan = 0.84;

    const normalized = points.map((p) => ({
        x: 0.5 + ((p.x - cx) / scale) * targetSpan,
        y: 0.5 + ((p.y - cy) / scale) * targetSpan
    }));

    return { normalized, width: w, height: h, span: scale };
}

/**
 * 將滑鼠折線軌跡等比例光柵化為 28x28 灰階圖（拉平為 784 維 Float32Array，數值範圍 [0, 1]）
 * 演算法與 train/train_spell_mlp.py 完全一致，確保訓練與前端推論特徵零誤差
 */
export function rasterizeStrokeTo28x28(points) {
    const out = new Float32Array(RASTER_GRID_SIZE * RASTER_GRID_SIZE);
    if (!points || points.length < 2) return out;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
    }

    const span = Math.max(maxX - minX, maxY - minY, 1e-6);
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const halfGrid = (RASTER_GRID_SIZE - 1) * 0.5;

    const mapped = points.map((p) => ({
        x: halfGrid + ((p.x - cx) / span) * RASTER_TARGET_SPAN,
        y: halfGrid + ((p.y - cy) / span) * RASTER_TARGET_SPAN
    }));

    const minD2 = new Float32Array(RASTER_GRID_SIZE * RASTER_GRID_SIZE);
    minD2.fill(1e9);

    const cutoff = RASTER_BRUSH_CUTOFF;
    for (let s = 1; s < mapped.length; s++) {
        const ax = mapped[s - 1].x;
        const ay = mapped[s - 1].y;
        const bx = mapped[s].x;
        const by = mapped[s].y;
        const dx = bx - ax;
        const dy = by - ay;
        const lenSq = dx * dx + dy * dy;

        const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - cutoff));
        const x1 = Math.min(RASTER_GRID_SIZE - 1, Math.ceil(Math.max(ax, bx) + cutoff));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by) - cutoff));
        const y1 = Math.min(RASTER_GRID_SIZE - 1, Math.ceil(Math.max(ay, by) + cutoff));

        for (let py = y0; py <= y1; py++) {
            const rowOff = py * RASTER_GRID_SIZE;
            for (let px = x0; px <= x1; px++) {
                let d2;
                if (lenSq < 1e-9) {
                    const ex = px - ax;
                    const ey = py - ay;
                    d2 = ex * ex + ey * ey;
                } else {
                    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
                    if (t < 0) t = 0;
                    else if (t > 1) t = 1;
                    const ex = px - (ax + t * dx);
                    const ey = py - (ay + t * dy);
                    d2 = ex * ex + ey * ey;
                }
                const idx = rowOff + px;
                if (d2 < minD2[idx]) minD2[idx] = d2;
            }
        }
    }

    const cutoffSq = cutoff * cutoff;
    const inv2Sig2 = 1.0 / (2.0 * RASTER_BRUSH_SIGMA * RASTER_BRUSH_SIGMA);
    for (let i = 0; i < out.length; i++) {
        out[i] = minD2[i] <= cutoffSq ? Math.exp(-minD2[i] * inv2Sig2) : 0;
    }
    return out;
}

/**
 * 載入訓練好的大招符咒 MLP 權重 (model/spell_mlp.json)
 */
export async function loadSpellMlpModel(url = './model/spell_mlp.json') {
    if (_spellMlpModel) return true;
    if (_spellModelLoadPromise) return _spellModelLoadPromise;

    _spellModelLoadPromise = (async () => {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) {
                console.info('[SpellAI] No trained spell MLP found at', url, '— using geometric scoring.');
                return false;
            }
            const model = await res.json();
            if (!model || !Array.isArray(model.layers) || !Array.isArray(model.labels)) {
                console.warn('[SpellAI] Invalid spell MLP JSON format.');
                return false;
            }
            _spellMlpModel = model;
            console.info(
                `[SpellAI] Loaded 28x28 Spell MLP (${model.labels.join(', ')}, val_acc=${((model.metrics?.val_accuracy || 0) * 100).toFixed(1)}%)`
            );
            return true;
        } catch (err) {
            console.info('[SpellAI] Could not load spell MLP, falling back to geometric scoring:', err.message);
            return false;
        } finally {
            _spellModelLoadPromise = null;
        }
    })();

    return _spellModelLoadPromise;
}

export function getSpellModelInfo() {
    if (!_spellMlpModel) {
        return { loaded: false, labels: null, valAccuracy: 0, framework: null };
    }
    return {
        loaded: true,
        labels: _spellMlpModel.labels,
        valAccuracy: _spellMlpModel.metrics?.val_accuracy || 0,
        framework: _spellMlpModel.framework || 'mlp'
    };
}

/**
 * 使用純 JS 執行 784 -> 64x6 (ReLU) -> 5 (Softmax) 前向推論
 * @param {Float32Array|Array<{x:number,y:number}>} input - 784 維像素陣列或原始滑鼠軌跡點
 */
export function predictSpellWithMlp(input) {
    if (!_spellMlpModel) return null;
    const pixels =
        input instanceof Float32Array && input.length === 784
            ? input
            : rasterizeStrokeTo28x28(input);

    let x = pixels;
    const layers = _spellMlpModel.layers;
    for (let l = 0; l < layers.length; l++) {
        const { W, b } = layers[l];
        const outDim = b.length;
        const next = new Float32Array(outDim);
        const isLast = l === layers.length - 1;
        for (let i = 0; i < outDim; i++) {
            const row = W[i];
            let sum = b[i];
            for (let j = 0; j < row.length; j++) {
                sum += row[j] * x[j];
            }
            next[i] = isLast ? sum : (sum > 0 ? sum : 0);
        }
        x = next;
    }

    let maxLogit = -Infinity;
    for (let i = 0; i < x.length; i++) {
        if (x[i] > maxLogit) maxLogit = x[i];
    }
    let expSum = 0;
    const exps = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) {
        exps[i] = Math.exp(x[i] - maxLogit);
        expSum += exps[i];
    }

    const probs = {};
    let bestLabel = null;
    let bestProb = -1;
    for (let i = 0; i < _spellMlpModel.labels.length; i++) {
        const lb = _spellMlpModel.labels[i];
        const p = exps[i] / expSum;
        probs[lb] = p;
        if (p > bestProb) {
            bestProb = p;
            bestLabel = lb;
        }
    }

    return {
        predictedLabel: bestLabel,
        confidence: bestProb,
        probs
    };
}

/**
 * 隨機抽取一個符咒模板（可避開上一次抽過的模板）
 */
export function pickRandomSpellTemplate(lastTemplateId = null) {
    const pool = lastTemplateId
        ? SPELL_TEMPLATES.filter((t) => t.id !== lastTemplateId)
        : SPELL_TEMPLATES;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    return {
        ...chosen,
        resampled: resamplePolyline(chosen.vertices, 72)
    };
}

/**
 * 將歸一化模板頂點投影至畫面中央的魔法陣座標
 */
export function projectTemplateToScreen(template, centerX, centerY, size) {
    const half = size / 2;
    const screenVertices = template.vertices.map((v) => ({
        x: centerX + (v.x - 0.5) * size,
        y: centerY + (v.y - 0.5) * size
    }));
    const screenSamples = (template.resampled || resamplePolyline(template.vertices, 72)).map((v) => ({
        x: centerX + (v.x - 0.5) * size,
        y: centerY + (v.y - 0.5) * size
    }));
    return { screenVertices, screenSamples, bounds: { x: centerX - half, y: centerY - half, size } };
}

/**
 * 評估玩家滑鼠描繪軌跡與目標符咒的完成度 (0 ~ 100%) 與四階評級
 * @param {Array<{x:number, y:number}>} userPoints - 玩家滑鼠錄製軌跡點
 * @param {Object} template - 目標符咒模板
 */
export function evaluateSpellDrawing(userPoints, template) {
    // 過濾過短或無效筆跡
    if (!userPoints || userPoints.length < 8) {
        return {
            score: 0,
            grade: SPELL_GRADES.FAILED,
            metrics: { coverage: 0, precision: 0, order: 0, lengthPenalty: 0 }
        };
    }

    const rawLen = pathLength(userPoints);
    const userBox = normalizeBoundingBox(userPoints);

    // 防止原地微幅抖動或點擊誤判
    if (rawLen < 90 || userBox.span < 45) {
        return {
            score: 10,
            grade: SPELL_GRADES.FAILED,
            metrics: { coverage: 0.1, precision: 0.1, order: 0.1, lengthPenalty: 0.5 }
        };
    }

    // 1. 空間對齊與等比例 Bounding Box 歸一化
    const normTemplateVerts = normalizeBoundingBox(template.vertices).normalized;
    const normTemplateSamples = resamplePolyline(normTemplateVerts, 72);
    const normUserSamples = resamplePolyline(userBox.normalized, 72);

    // 2. 覆蓋率（Coverage / Recall）：計算模板上的關鍵採樣點被玩家軌跡經過的比例
    // 採軟性容許半徑：<= 0.055 滿分，0.055 ~ 0.125 線性遞減，> 0.125 視為未覆蓋
    const innerTol = 0.055;
    const outerTol = 0.125;
    let coveredSum = 0;
    for (const tp of normTemplateSamples) {
        let minD = Infinity;
        for (let j = 1; j < normUserSamples.length; j++) {
            const d = pointToSegmentDist(tp, normUserSamples[j - 1], normUserSamples[j]);
            if (d < minD) minD = d;
        }
        if (minD <= innerTol) {
            coveredSum += 1;
        } else if (minD < outerTol) {
            coveredSum += 1 - (minD - innerTol) / (outerTol - innerTol);
        }
    }
    const coverage = coveredSum / normTemplateSamples.length;

    // 3. 精準度（Precision / Chamfer Distance）：計算玩家每個軌跡點到最近模板線段的平均誤差
    let chamferSum = 0;
    for (const up of normUserSamples) {
        chamferSum += pointToPolylineDist(up, normTemplateVerts);
    }
    const meanChamfer = chamferSum / normUserSamples.length;
    // 平均誤差 0.015 以內幾乎滿分，超過 0.145 歸零
    const precision = Math.max(0, Math.min(1, 1 - Math.max(0, meanChamfer - 0.015) / 0.13));

    // 4. 筆畫方向 / 順序一致性（支援正向或反向描繪，檢查連續推進是否合理）
    const matchedIndices = normUserSamples.map((up) => {
        let bestIdx = 0;
        let bestD = Infinity;
        for (let i = 0; i < normTemplateSamples.length; i++) {
            const d = dist(up, normTemplateSamples[i]);
            if (d < bestD) {
                bestD = d;
                bestIdx = i;
            }
        }
        return bestIdx;
    });

    let forwardGood = 0;
    let reverseGood = 0;
    const maxStepJump = 10; // 允許相鄰採樣點在模板索引上的最大平滑跳動

    for (let i = 1; i < matchedIndices.length; i++) {
        const diff = matchedIndices[i] - matchedIndices[i - 1];
        if (diff >= -2 && diff <= maxStepJump) forwardGood++;
        if (diff <= 2 && diff >= -maxStepJump) reverseGood++;
    }

    const totalTransitions = Math.max(1, matchedIndices.length - 1);
    const progressionConsistency = Math.max(forwardGood, reverseGood) / totalTransitions;

    // 起點合理性：起點是否靠近模板任一頂點（玩家可能從任一頂點起筆，但應在輪廓頂點附近）
    let startMinVertDist = Infinity;
    for (const v of normTemplateVerts) {
        const d = dist(normUserSamples[0], v);
        if (d < startMinVertDist) startMinVertDist = d;
    }
    const startReasonable = Math.max(0, Math.min(1, 1 - startMinVertDist / 0.30));
    const order = progressionConsistency * 0.75 + startReasonable * 0.25;

    // 5. 防塗鴉與防偷懶長度懲罰（過長 > 1.45x 或過短 < 0.78x 逐步扣分）
    const templateLen = pathLength(normTemplateVerts);
    const userLen = pathLength(normUserSamples);
    const lenRatio = userLen / Math.max(templateLen, 1e-6);
    let lengthPenalty = 1.0;
    if (lenRatio > 1.45) {
        lengthPenalty = Math.max(0.4, 1 - (lenRatio - 1.45) * 0.4);
    } else if (lenRatio < 0.78) {
        lengthPenalty = Math.max(0.4, lenRatio / 0.78);
    }

    // 綜合幾何加權分數 (0 ~ 1)
    const geoScore =
        (coverage * SCORING_WEIGHTS.COVERAGE +
            precision * SCORING_WEIGHTS.PRECISION +
            order * SCORING_WEIGHTS.ORDER) *
        lengthPenalty;

    // 6. 若已載入自訓 28x28 神經網路 (spell_mlp.json)，結合 MLP 分類信心度進行判別
    let rawScore = geoScore;
    let aiInfo = null;
    const mlpPred = predictSpellWithMlp(userPoints);
    if (mlpPred) {
        const targetProb = mlpPred.probs[template.id] ?? 0;
        const matched = mlpPred.predictedLabel === template.id;
        if (matched) {
            rawScore = 0.35 * targetProb + 0.65 * geoScore;
        } else {
            // 若神經網路判定為亂畫 (OTHER) 或其他符咒，大幅壓低總分防止亂畫過關
            rawScore = Math.min(geoScore * 0.55, 0.35 * targetProb + 0.45 * geoScore);
        }
        aiInfo = {
            source: 'mlp',
            predictedLabel: mlpPred.predictedLabel,
            targetConfidence: Math.round(targetProb * 100),
            probs: mlpPred.probs
        };
    }

    const score = Math.max(0, Math.min(100, Math.round(rawScore * 100)));

    let grade = SPELL_GRADES.FAILED;
    if (score >= SPELL_GRADES.PERFECT.minScore) {
        grade = SPELL_GRADES.PERFECT;
    } else if (score >= SPELL_GRADES.GREAT.minScore) {
        grade = SPELL_GRADES.GREAT;
    } else if (score >= SPELL_GRADES.GOOD.minScore) {
        grade = SPELL_GRADES.GOOD;
    }

    return {
        score,
        grade,
        ai: aiInfo,
        metrics: {
            coverage: Math.round(coverage * 100),
            precision: Math.round(precision * 100),
            order: Math.round(order * 100),
            lengthPenalty: Number(lengthPenalty.toFixed(2)),
            aiConfidence: aiInfo ? aiInfo.targetConfidence : null,
            source: aiInfo ? 'mlp' : 'rule'
        }
    };
}

/**
 * 即時滑鼠筆跡採集器（處理節流取樣與大招描繪互動）
 */
export class SpellStrokeCollector {
    constructor() {
        this.points = [];
        this.isDrawing = false;
        this.minDistSq = 36; // 至少移動 6px 才紀錄新點，保持流暢與效能
    }

    reset() {
        this.points = [];
        this.isDrawing = false;
    }

    begin(x, y) {
        this.points = [{ x, y }];
        this.isDrawing = true;
    }

    add(x, y) {
        if (!this.isDrawing) return false;
        const last = this.points[this.points.length - 1];
        if (!last) {
            this.points.push({ x, y });
            return true;
        }
        const dx = x - last.x;
        const dy = y - last.y;
        if (dx * dx + dy * dy >= this.minDistSq) {
            this.points.push({ x, y });
            return true;
        }
        return false;
    }

    end() {
        this.isDrawing = false;
        return this.points;
    }
}
