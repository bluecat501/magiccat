// ==========================================
// MediaPipe Hands 手勢辨識模組 (js/gesture.js)
// 支援 5 種普攻結印 (POINT / PEACE / OK / THUMB / SHAKA)
// ＋ Boss 專屬護盾 (雙手握拳 FIST) ＋ 雙手張開大招 (PALM)
// 優先使用自訓 PyTorch MLP，未載入模型時自動退回幾何規則法
// ==========================================

export const GESTURES = {
    POINT: {
        id: 'POINT',
        label: 'Point',
        role: 'attack',
        color: '#5aa9d6' // cerulean ink
    },
    PEACE: {
        id: 'PEACE',
        label: 'Peace',
        role: 'attack',
        color: '#e6b94c' // warm ochre-gold
    },
    OK: {
        id: 'OK',
        label: 'OK',
        role: 'attack',
        color: '#5db882' // sage emerald
    },
    THUMB: {
        id: 'THUMB',
        label: 'Thumb',
        role: 'attack',
        color: '#e07b4f' // terracotta
    },
    SHAKA: {
        id: 'SHAKA',
        label: 'Shaka',
        role: 'attack',
        color: '#d9729a' // berry rose
    },
    FIST: {
        id: 'FIST',
        label: 'Both Fists (Shield)',
        role: 'shield',
        color: '#6fb3c4'
    },
    PALM: {
        id: 'PALM',
        label: 'Palm (Ult)',
        role: 'ult',
        color: '#6cb88a'
    }
};

// 普攻結印池（嚴格排除 FIST 護盾與 PALM 大招，完全不混用）
export const ATTACK_GESTURE_IDS = ['POINT', 'PEACE', 'OK', 'THUMB', 'SHAKA'];
export const GESTURE_IDS = ATTACK_GESTURE_IDS;

/**
 * 將 MediaPipe 21 個手部關鍵點轉為平移＋縮放不變的 42 維特徵向量
 * （資料採集 collect.html 與遊戲推論共用同一份前處理，確保完全一致）
 */
export function extractHandFeatures(lm) {
    const wrist = lm[0];
    const scale = Math.hypot(lm[9].x - wrist.x, lm[9].y - wrist.y) || 1e-6;
    const features = new Array(42);
    for (let i = 0; i < 21; i++) {
        features[i * 2] = (lm[i].x - wrist.x) / scale;
        features[i * 2 + 1] = (lm[i].y - wrist.y) / scale;
    }
    return features;
}

export class GestureRecognizer {
    constructor({
        videoEl,
        previewCanvas,
        onGesture,
        onUltTrigger,
        onStatusChange,
        modelUrl = './model/gesture_mlp.json'
    }) {
        this.videoEl = videoEl;
        this.previewCanvas = previewCanvas;
        this.previewCtx = previewCanvas ? previewCanvas.getContext('2d') : null;
        this.onGesture = onGesture || (() => {});
        this.onUltTrigger = onUltTrigger || (() => {});
        this.onStatusChange = onStatusChange || (() => {});
        this.modelUrl = modelUrl;

        this.hands = null;
        this.camera = null;
        this.stream = null;
        this._rafId = null;
        this._sendingFrame = false;
        this._starting = false;
        this.isRunning = false;
        this.cameraAvailable = false;

        // 自訓 MLP 模型狀態（有載入就用 MLP，否則自動退回規則法）
        this.mlpModel = null;
        this._modelLoadAttempted = false;
        this.classifierMode = 'auto'; // 'auto' | 'mlp' | 'rule'
        this.lastPrediction = null;   // { label, confidence, source }

        // 防抖動與冷卻控制
        this.currentGesture = null;
        this._candidateGesture = null;
        this._candidateFrames = 0;
        this._lastEmitTime = 0;
        this._lastEmittedGesture = null;
        this._ultHoldFrames = 0;
        this._lastUltEmitTime = 0;
        this._shieldHoldFrames = 0;
        this._lastShieldEmitTime = 0;
    }

    setClassifierMode(mode) {
        if (mode === 'auto' || mode === 'mlp' || mode === 'rule') {
            this.classifierMode = mode;
        }
    }

    getClassifierInfo() {
        const usingMlp =
            (this.classifierMode === 'mlp' || this.classifierMode === 'auto') &&
            Boolean(this.mlpModel);
        return {
            mode: this.classifierMode,
            active: usingMlp ? 'mlp' : 'rule',
            modelLoaded: Boolean(this.mlpModel),
            labels: this.mlpModel?.labels || null,
            lastPrediction: this.lastPrediction
        };
    }

    async loadMlpModel(url = this.modelUrl) {
        this._modelLoadAttempted = true;
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) {
                console.info('[GestureRecognizer] No trained MLP model found at', url, '— using rule-based classifier.');
                return false;
            }
            const model = await res.json();
            if (!model || !Array.isArray(model.layers) || !Array.isArray(model.labels)) {
                console.warn('[GestureRecognizer] Invalid MLP model JSON format.');
                return false;
            }
            this.mlpModel = model;
            console.info(
                `[GestureRecognizer] Loaded PyTorch MLP model (${model.labels.join(', ')}) from ${url}`
            );
            return true;
        } catch (err) {
            console.info('[GestureRecognizer] Could not load MLP model, falling back to rule-based:', err.message);
            return false;
        }
    }

    setPreviewCanvas(canvas) {
        this.previewCanvas = canvas;
        this.previewCtx = canvas ? canvas.getContext('2d') : null;
    }

    async start() {
        if (this.isRunning || this._starting) return;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.cameraAvailable = false;
            const insecureHint = !window.isSecureContext
                ? '請改用 http://localhost 或 HTTPS 開啟以啟用攝影機權限'
                : '瀏覽器不支援攝影機存取 (getUserMedia)';
            this.onStatusChange('error', insecureHint);
            return;
        }

        this._starting = true;
        this.onStatusChange('loading', '正在請求攝影機權限並載入手勢模型…');

        try {
            // 直接透過 getUserMedia 主動觸發瀏覽器攝影機權限視窗
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 320 },
                    height: { ideal: 240 },
                    facingMode: 'user'
                },
                audio: false
            });

            this.stream = stream;
            this.videoEl.srcObject = stream;
            this.videoEl.playsInline = true;
            this.videoEl.muted = true;
            await this.videoEl.play();

            if (!window.Hands) {
                this.cameraAvailable = false;
                this.onStatusChange('error', '攝影機已開啟，但 MediaPipe Hands 模型尚未載入');
                this._starting = false;
                return;
            }

            if (!this.hands) {
                this.hands = new window.Hands({
                    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
                });

                this.hands.setOptions({
                    maxNumHands: 2,
                    modelComplexity: 1,
                    minDetectionConfidence: 0.65,
                    minTrackingConfidence: 0.6
                });

                this.hands.onResults((results) => this._handleResults(results));
            }

            if (!this._modelLoadAttempted) {
                await this.loadMlpModel();
            }

            this.isRunning = true;
            this.cameraAvailable = true;
            this._starting = false;
            const activeBackend = this.getClassifierInfo().active === 'mlp' ? 'PyTorch MLP' : 'Rule-based';
            this.onStatusChange('ready', `Camera tracking active (${activeBackend})`);

            const pumpFrame = async () => {
                if (!this.isRunning) return;
                if (this.hands && !this._sendingFrame && this.videoEl.readyState >= 2) {
                    this._sendingFrame = true;
                    try {
                        await this.hands.send({ image: this.videoEl });
                    } catch (_) {
                        // 忽略單幀送出異常，避免中斷追蹤迴圈
                    } finally {
                        this._sendingFrame = false;
                    }
                }
                if (this.isRunning) {
                    this._rafId = requestAnimationFrame(pumpFrame);
                }
            };
            this._rafId = requestAnimationFrame(pumpFrame);
        } catch (err) {
            console.warn('[GestureRecognizer] Camera init failed:', err);
            this.stop();
            this._starting = false;
            this.cameraAvailable = false;

            let msg = 'Camera unavailable · Click to retry';
            if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
                msg = '攝影機權限遭拒 · 請點網址列左側圖示允許攝影機後再點此重試';
            } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
                msg = '偵測不到攝影機裝置 · 請確認鏡頭已連接';
            } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
                msg = '攝影機正被其他程式佔用 · 請關閉後再點此重試';
            }
            this.onStatusChange('error', msg);
        }
    }

    stop() {
        this.isRunning = false;
        this._sendingFrame = false;
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
        if (this.camera && typeof this.camera.stop === 'function') {
            try {
                this.camera.stop();
            } catch (_) {
                // ignore
            }
        }
        if (this.stream) {
            this.stream.getTracks().forEach((track) => track.stop());
            this.stream = null;
        }
        if (this.videoEl && this.videoEl.srcObject) {
            this.videoEl.srcObject = null;
        }
    }

    _handleResults(results) {
        const landmarksList = results.multiHandLandmarks || [];
        this._drawPreview(results, landmarksList);

        if (landmarksList.length === 0) {
            this.currentGesture = null;
            this._candidateGesture = null;
            this._candidateFrames = 0;
            this._ultHoldFrames = 0;
            this._shieldHoldFrames = 0;
            return;
        }

        const classifiedHands = landmarksList.map((lm) => this._classifySingleHand(lm));

        // 1. 優先偵測「雙手張開」大招觸發手勢
        const openPalmCount = classifiedHands.filter((g) => g === 'PALM').length;
        if (openPalmCount >= 2) {
            this._shieldHoldFrames = 0;
            this._candidateGesture = null;
            this._candidateFrames = 0;
            this._ultHoldFrames++;
            if (this._ultHoldFrames >= 5) {
                const now = performance.now();
                if (now - this._lastUltEmitTime > 1200) {
                    this._lastUltEmitTime = now;
                    this._ultHoldFrames = 0;
                    this.onUltTrigger('webcam');
                }
            }
            return;
        } else {
            this._ultHoldFrames = 0;
        }

        // 2. 偵測「雙手握拳」Boss 專屬護盾手勢
        const fistCount = classifiedHands.filter((g) => g === 'FIST').length;
        if (fistCount >= 2) {
            this._candidateGesture = null;
            this._candidateFrames = 0;
            this._shieldHoldFrames++;
            if (this._shieldHoldFrames >= 3) {
                const now = performance.now();
                if (now - this._lastShieldEmitTime > 500) {
                    this._lastShieldEmitTime = now;
                    this._shieldHoldFrames = 0;
                    this.currentGesture = 'FIST';
                    this.onGesture('FIST', 'webcam');
                }
            }
            return;
        } else {
            this._shieldHoldFrames = 0;
        }

        // 3. 單手靜態手勢辨識（僅普攻 5 招；單手 PALM 與單手 FIST 保留給雙手手勢不誤觸）
        const detected = classifiedHands.find((g) => g !== null && g !== 'PALM' && g !== 'FIST') || null;
        if (!detected) {
            this._candidateGesture = null;
            this._candidateFrames = 0;
            return;
        }

        // 穩定防抖：連續 3 幀相同手勢才視為有效
        if (detected === this._candidateGesture) {
            this._candidateFrames++;
        } else {
            this._candidateGesture = detected;
            this._candidateFrames = 1;
        }

        if (this._candidateFrames >= 3) {
            this.currentGesture = detected;
            const now = performance.now();
            // 切換手勢立即觸發，或同手勢每 360ms 連發一次
            if (detected !== this._lastEmittedGesture || now - this._lastEmitTime > 360) {
                this._lastEmittedGesture = detected;
                this._lastEmitTime = now;
                this.onGesture(detected, 'webcam');
            }
        }
    }

    /**
     * 單手手勢分類入口：優先使用自訓 PyTorch MLP，未載入或指定 rule 模式時退回幾何規則法
     * 額外針對 SHAKA（比 6）啟用旋轉不變幾何補充判斷，確保直著比、橫著比、左右手都能穩定成功
     */
    _classifySingleHand(lm) {
        const useMlp =
            (this.classifierMode === 'mlp' || this.classifierMode === 'auto') &&
            Boolean(this.mlpModel);

        if (useMlp) {
            const mlpLabel = this._classifyWithMlp(lm);
            // 僅在 auto 模式下補充 SHAKA 的旋轉不變判斷（MLP 未將直／橫旋轉的 6 判為 SHAKA 時補接）
            if (this.classifierMode === 'auto' && mlpLabel !== 'SHAKA' && this._isShakaGestureRule(lm)) {
                this.lastPrediction = {
                    label: 'SHAKA',
                    confidence: 1.0,
                    source: 'rule-shaka'
                };
                return 'SHAKA';
            }
            return mlpLabel;
        }
        const label = this._classifySingleHandRule(lm);
        this.lastPrediction = { label, confidence: label ? 1.0 : 0, source: 'rule' };
        return label;
    }

    /**
     * 純 JS 執行 PyTorch 匯出的 MLP 前向推論 (Linear + ReLU ... + Softmax)
     */
    _classifyWithMlp(lm) {
        const model = this.mlpModel;
        let x = extractHandFeatures(lm);
        const layers = model.layers;

        for (let l = 0; l < layers.length; l++) {
            const { W, b } = layers[l];
            const outDim = b.length;
            const next = new Array(outDim);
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

        // Softmax
        let maxLogit = -Infinity;
        for (let i = 0; i < x.length; i++) {
            if (x[i] > maxLogit) maxLogit = x[i];
        }
        let expSum = 0;
        const probs = new Array(x.length);
        for (let i = 0; i < x.length; i++) {
            probs[i] = Math.exp(x[i] - maxLogit);
            expSum += probs[i];
        }

        let bestIdx = 0;
        let bestProb = -1;
        for (let i = 0; i < probs.length; i++) {
            const p = probs[i] / expSum;
            if (p > bestProb) {
                bestProb = p;
                bestIdx = i;
            }
        }

        const label = model.labels[bestIdx];
        const threshold = typeof model.confidence_threshold === 'number' ? model.confidence_threshold : 0.78;
        const accepted = label && label !== 'NONE' && GESTURES[label] && bestProb >= threshold ? label : null;

        this.lastPrediction = {
            label: accepted || label || null,
            confidence: bestProb,
            source: 'mlp'
        };
        return accepted;
    }

    /**
     * 旋轉不變的「比 6 (SHAKA)」幾何判斷（直著比、橫著比、傾斜或左右手皆可通過）
     * 條件：
     *  - 食指／中指／無名指彎曲，小指伸直且明顯長於無名指
     *  - 大拇指張開並遠離小指掌指關節與食指指尖（避免與握拳／比讚／OK 誤判）
     */
    _isShakaGestureRule(lm) {
        const wrist = lm[0];
        const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        const palmScale = dist(wrist, lm[9]) || 1e-6;

        const isExtended = (tipIdx, pipIdx, mcpIdx) => {
            const dTip = dist(lm[tipIdx], wrist);
            const dPip = dist(lm[pipIdx], wrist);
            const dMcp = dist(lm[mcpIdx], wrist);
            return dTip > dPip * 1.08 && dTip > dMcp * 1.18;
        };

        const indexUp = isExtended(8, 6, 5);
        const middleUp = isExtended(12, 10, 9);
        const ringUp = isExtended(16, 14, 13);
        const pinkyUp = isExtended(20, 18, 17);

        if (indexUp || middleUp || ringUp || !pinkyUp) {
            return false;
        }

        const thumbOut =
            dist(lm[4], lm[17]) > dist(lm[3], lm[17]) * 1.10 &&
            dist(lm[4], lm[5]) / palmScale > 0.36;
        const pinkyClear = dist(lm[20], wrist) > dist(lm[16], wrist) * 1.15;
        const thumbSpread = dist(lm[4], lm[8]) / palmScale > 0.45;

        return thumbOut && pinkyClear && thumbSpread;
    }

    /**
     * 根據 21 個關鍵點計算手指伸直/彎曲狀態（對旋轉與距離不變，作為 Baseline / Fallback）
     * 支援 5 種普攻 (POINT / PEACE / OK / THUMB / SHAKA) + FIST (護盾) + PALM (大招)
     */
    _classifySingleHandRule(lm) {
        const wrist = lm[0];
        const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        const palmScale = dist(wrist, lm[9]) || 1e-6;

        // 四根主手指是否伸直
        const isExtended = (tipIdx, pipIdx, mcpIdx) => {
            const dTip = dist(lm[tipIdx], wrist);
            const dPip = dist(lm[pipIdx], wrist);
            const dMcp = dist(lm[mcpIdx], wrist);
            return dTip > dPip * 1.08 && dTip > dMcp * 1.18;
        };

        const indexUp = isExtended(8, 6, 5);
        const middleUp = isExtended(12, 10, 9);
        const ringUp = isExtended(16, 14, 13);
        const pinkyUp = isExtended(20, 18, 17);

        // 大拇指是否張開（指尖遠離小指掌指關節與食指掌指關節）
        const thumbOut =
            dist(lm[4], lm[17]) > dist(lm[3], lm[17]) * 1.14 &&
            dist(lm[4], lm[5]) / palmScale > 0.42;

        // OK 手勢：大拇指指尖與食指指尖相觸成環，且中指／無名指／小指伸直
        const thumbIndexPinch = dist(lm[4], lm[8]) / palmScale < 0.42;
        if (thumbIndexPinch && middleUp && ringUp && pinkyUp) {
            return 'OK';
        }

        const extendedCount = [indexUp, middleUp, ringUp, pinkyUp].filter(Boolean).length;

        // 張掌 PALM（雙手觸發大招）：四指伸直
        if (extendedCount >= 4) {
            return 'PALM';
        }

        // 比 6 SHAKA（旋轉不變：直著比、橫著比、傾斜或左右手皆可通過）
        if (this._isShakaGestureRule(lm)) {
            return 'SHAKA';
        }

        // 剪刀 PEACE：食指與中指伸直，無名指與小指彎曲
        if (indexUp && middleUp && !ringUp && !pinkyUp) {
            return 'PEACE';
        }

        // 單指 POINT：僅食指伸直
        if (indexUp && !middleUp && !ringUp && !pinkyUp) {
            return 'POINT';
        }

        // 比讚 THUMB：四指彎曲且大拇指明顯伸直
        if (extendedCount === 0 && thumbOut) {
            return 'THUMB';
        }

        // 握拳 FIST（Boss 專屬護盾）：四指彎曲且大拇指收起
        if (extendedCount === 0) {
            return 'FIST';
        }

        return null;
    }

    // 在右下/左下角小型預覽窗繪製鏡像攝影機畫面與手部骨架
    _drawPreview(results, landmarksList) {
        if (!this.previewCtx || !this.previewCanvas) return;
        const ctx = this.previewCtx;
        const w = this.previewCanvas.width;
        const h = this.previewCanvas.height;

        ctx.save();
        ctx.clearRect(0, 0, w, h);

        // 鏡像翻轉
        ctx.translate(w, 0);
        ctx.scale(-1, 1);

        if (results.image) {
            ctx.drawImage(results.image, 0, 0, w, h);
        }

        // 繪製骨架連線與關鍵點
        const connections = [
            [0, 1], [1, 2], [2, 3], [3, 4],
            [0, 5], [5, 6], [6, 7], [7, 8],
            [5, 9], [9, 10], [10, 11], [11, 12],
            [9, 13], [13, 14], [14, 15], [15, 16],
            [13, 17], [17, 18], [18, 19], [19, 20],
            [0, 17]
        ];

        for (const lm of landmarksList) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (const [a, b] of connections) {
                ctx.moveTo(lm[a].x * w, lm[a].y * h);
                ctx.lineTo(lm[b].x * w, lm[b].y * h);
            }
            ctx.stroke();

            ctx.fillStyle = '#fde047';
            for (const pt of lm) {
                ctx.beginPath();
                ctx.arc(pt.x * w, pt.y * h, 2.6, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        ctx.restore();
    }
}
