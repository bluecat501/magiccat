// ==========================================
// 通關結算拍貼室 (js/photobooth.js) — 100% Virtual VTuber Black Cat Studio
// - 絕不顯示真人鏡頭畫面：攝影機僅作為幕後體感追蹤
// - 三檔嚴格綁定專屬背景 + 帽子 + 法杖 + 斗篷 + 特效：
//   1: Apprentice Mage (Moonlit Cloister)
//   2: Starlight Mage (Forbidden Archive Observatory)
//   3: Cat Archmage (Bell Tower Spire Sanctuary)
// - MediaPipe FaceMesh 驅動黑貓頭擺動、歪頭、眨眼與張嘴表情
// - MediaPipe Hands 驅動可愛黑貓爪握住法杖揮舞並噴出魔法星光拖尾
// - 3-2-1 快門倒數、閃光燈與 960x880 魔法紀念卡 PNG 匯出
// ==========================================

import { t } from './i18n.js?v=6';

const STAGE_W = 960;
const STAGE_H = 720;
const CARD_W = 960;
const CARD_H = 880;
const PLAQUE_H = CARD_H - STAGE_H;

const TIER_META = {
    1: {
        id: 1,
        rank: 'B',
        titleKey: 'tier1Title',
        descKey: 'tier1Desc',
        title: 'Apprentice Mage',
        accent: '#d6b47a',
        secondary: '#8fa3c7',
        glow: 'rgba(214, 180, 122, 0.42)',
        badgeClass: 'tier-1',
        slug: 'apprentice-mage',
        plaqueBgTop: '#1d1828',
        plaqueBgBottom: '#130f1b',
        particleColors: ['#f3d28e', '#e5b869', '#a5b9d9']
    },
    2: {
        id: 2,
        rank: 'A',
        titleKey: 'tier2Title',
        descKey: 'tier2Desc',
        title: 'Starlight Mage',
        accent: '#7fd8e8',
        secondary: '#a5b4fc',
        glow: 'rgba(127, 216, 232, 0.5)',
        badgeClass: 'tier-2',
        slug: 'starlight-mage',
        plaqueBgTop: '#162036',
        plaqueBgBottom: '#0e1424',
        particleColors: ['#7fd8e8', '#c7d2fe', '#fef08a', '#ffffff']
    },
    3: {
        id: 3,
        rank: 'S',
        titleKey: 'tier3Title',
        descKey: 'tier3Desc',
        title: 'Cat Archmage',
        accent: '#f6c95e',
        secondary: '#c084fc',
        glow: 'rgba(246, 201, 94, 0.58)',
        badgeClass: 'tier-3',
        slug: 'cat-archmage',
        plaqueBgTop: '#261838',
        plaqueBgBottom: '#140d1e',
        particleColors: ['#f6c95e', '#fef3c7', '#d8b4fe', '#7fd8e8', '#f9a8d4']
    }
};

const BG_ASSET_URLS = {
    1: 'assets/pb-bg-tier1.jpg?v=1',
    2: 'assets/pb-bg-tier2.jpg?v=1',
    3: 'assets/pb-bg-tier3.jpg?v=1'
};

const HAT_ASSET_URLS = {
    1: 'assets/pb-hat-tier1.png?v=1',
    2: 'assets/pb-hat-tier2.png?v=1',
    3: 'assets/pb-hat-tier3.png?v=1'
};

const WAND_ASSET_URLS = {
    1: 'assets/pb-wand-tier1.png?v=1',
    2: 'assets/pb-wand-tier2.png?v=1',
    3: 'assets/pb-wand-tier3.png?v=1'
};

const CAT_HEAD_URL = 'assets/pb-cat-head.png?v=1';
const CAT_PAW_URL = 'assets/pb-cat-paw.png?v=1';

/**
 * 依據通關表現（總分 + 剩餘血量 + 最高連擊）計算 0–100 綜合評分與三檔稱號
 */
export function evaluateVictoryTier(summary = {}) {
    const score = Math.max(0, Number(summary.score) || 0);
    const maxHp = Math.max(1, Number(summary.maxHp) || 5);
    const hp = Math.max(0, Math.min(maxHp, summary.hp ?? maxHp));
    const maxCombo = Math.max(0, Number(summary.maxCombo) || 0);

    const hpPts = (hp / maxHp) * 30;
    const scorePts = Math.min(1, score / 20000) * 45;
    const comboPts = Math.min(1, maxCombo / 25) * 25;
    const computedRating = Math.max(0, Math.min(100, Math.round(hpPts + scorePts + comboPts)));

    const forced = Number(summary.forcedTier);
    let tierId;
    if (forced === 1 || forced === 2 || forced === 3) {
        tierId = forced;
    } else if (computedRating >= 82) {
        tierId = 3;
    } else if (computedRating >= 58) {
        tierId = 2;
    } else {
        tierId = 1;
    }

    const base = TIER_META[tierId];
    return {
        ...base,
        title: t(base.titleKey) || base.title,
        description: t(base.descKey) || '',
        rating: computedRating,
        score,
        hp,
        maxHp,
        maxCombo
    };
}

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function lerp(a, b, alpha) {
    return a + (b - a) * alpha;
}

function lerpAngle(a, b, alpha) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * alpha;
}

function normalizeUprightRoll(angle) {
    let a = angle;
    while (a > Math.PI / 2) a -= Math.PI;
    while (a < -Math.PI / 2) a += Math.PI;
    return clamp(a, -0.78, 0.78);
}

function dist2D(a, b) {
    return Math.hypot((a?.x || 0) - (b?.x || 0), (a?.y || 0) - (b?.y || 0));
}

function loadPlainImage(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

function loadPropSprite(src, { removeInteriorWhite = false } = {}) {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            try {
                const w = img.naturalWidth || img.width;
                const h = img.naturalHeight || img.height;
                const off = document.createElement('canvas');
                off.width = w;
                off.height = h;
                const octx = off.getContext('2d', { willReadFrequently: true });
                octx.drawImage(img, 0, 0);

                const imgData = octx.getImageData(0, 0, w, h);
                const d = imgData.data;
                const total = w * h;
                const visited = new Uint8Array(total);
                const queue = new Int32Array(total);
                let head = 0;
                let tail = 0;

                const isNearWhite = (i, lumThr = 226, satThr = 28) => {
                    const r = d[i];
                    const g = d[i + 1];
                    const b = d[i + 2];
                    const a = d[i + 3];
                    if (a < 10) return true;
                    const max = Math.max(r, g, b);
                    const min = Math.min(r, g, b);
                    return r > lumThr && g > lumThr && b > lumThr && (max - min) < satThr;
                };

                const tryPush = (x, y) => {
                    if (x < 0 || x >= w || y < 0 || y >= h) return;
                    const p = y * w + x;
                    if (visited[p]) return;
                    if (isNearWhite(p * 4, 226, 28)) {
                        visited[p] = 1;
                        queue[tail++] = p;
                    }
                };

                for (let x = 0; x < w; x++) {
                    tryPush(x, 0);
                    tryPush(x, h - 1);
                }
                for (let y = 0; y < h; y++) {
                    tryPush(0, y);
                    tryPush(w - 1, y);
                }
                while (head < tail) {
                    const p = queue[head++];
                    d[p * 4 + 3] = 0;
                    const x = p % w;
                    const y = (p - x) / w;
                    tryPush(x + 1, y);
                    tryPush(x - 1, y);
                    tryPush(x, y + 1);
                    tryPush(x, y - 1);
                }

                if (removeInteriorWhite) {
                    for (let p = 0; p < total; p++) {
                        const i = p * 4;
                        if (d[i + 3] > 0 && isNearWhite(i, 244, 14)) {
                            d[i + 3] = 0;
                        }
                    }
                }

                // 單輪邊緣去白邊（soft edge de-fringe）
                const alphaCopy = new Uint8Array(total);
                for (let p = 0; p < total; p++) alphaCopy[p] = d[p * 4 + 3];

                for (let y = 1; y < h - 1; y++) {
                    for (let x = 1; x < w - 1; x++) {
                        const p = y * w + x;
                        if (alphaCopy[p] === 0) continue;
                        const touchesTrans =
                            alphaCopy[p - 1] === 0 ||
                            alphaCopy[p + 1] === 0 ||
                            alphaCopy[p - w] === 0 ||
                            alphaCopy[p + w] === 0;
                        if (touchesTrans) {
                            const i = p * 4;
                            const r = d[i];
                            const g = d[i + 1];
                            const b = d[i + 2];
                            const max = Math.max(r, g, b);
                            const min = Math.min(r, g, b);
                            if (r > 195 && g > 195 && b > 195 && (max - min) < 34) {
                                d[i + 3] = Math.round(d[i + 3] * 0.25);
                            } else if (r > 165 && g > 165 && b > 165 && (max - min) < 28) {
                                d[i + 3] = Math.round(d[i + 3] * 0.6);
                            }
                        }
                    }
                }

                octx.putImageData(imgData, 0, 0);

                // 自動裁切至非透明最小外接矩形
                let minX = w;
                let minY = h;
                let maxX = -1;
                let maxY = -1;
                for (let y = 0; y < h; y++) {
                    for (let x = 0; x < w; x++) {
                        const a = d[(y * w + x) * 4 + 3];
                        if (a > 24) {
                            if (x < minX) minX = x;
                            if (x > maxX) maxX = x;
                            if (y < minY) minY = y;
                            if (y > maxY) maxY = y;
                        }
                    }
                }
                if (maxX > minX && maxY > minY) {
                    const cw = maxX - minX + 1;
                    const ch = maxY - minY + 1;
                    const cropped = document.createElement('canvas');
                    cropped.width = cw;
                    cropped.height = ch;
                    const cctx = cropped.getContext('2d');
                    cctx.drawImage(off, minX, minY, cw, ch, 0, 0, cw, ch);
                    resolve(cropped);
                    return;
                }
                resolve(off);
            } catch (_) {
                resolve(img);
            }
        };
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

function drawFourPointStar(ctx, x, y, outerR, innerR, rot = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? outerR : innerR;
        const a = (i * Math.PI) / 4;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function drawCrescent(ctx, cx, cy, r, rot = -0.35, color = '#e8f1ff') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0.35 * Math.PI, 1.65 * Math.PI, false);
    ctx.quadraticCurveTo(-r * 0.15, 0, Math.cos(0.35 * Math.PI) * r, Math.sin(0.35 * Math.PI) * r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

export class VictoryPhotoBooth {
    constructor(opts = {}) {
        this.overlay = opts.overlay || null;
        this.canvas = opts.canvas || null;
        this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
        this.previewImg = opts.previewImg || null;
        this.countdownEl = opts.countdownEl || null;
        this.flashEl = opts.flashEl || null;
        this.stageHintEl = opts.stageHintEl || null;
        this.btnEnableCam = opts.btnEnableCam || null;
        this.tierBadgeEl = opts.tierBadgeEl || null;
        this.tierRankEl = opts.tierRankEl || null;
        this.tierTitleEl = opts.tierTitleEl || null;
        this.tierDescEl = opts.tierDescEl || null;
        this.statRatingEl = opts.statRatingEl || null;
        this.statScoreEl = opts.statScoreEl || null;
        this.statHpEl = opts.statHpEl || null;
        this.statComboEl = opts.statComboEl || null;
        this.btnShutter = opts.btnShutter || null;
        this.btnDownload = opts.btnDownload || null;
        this.btnRetake = opts.btnRetake || null;
        this.btnRestart = opts.btnRestart || null;
        this.btnMenu = opts.btnMenu || null;

        this.videoEl = opts.videoEl || null;
        this.recognizer = opts.recognizer || null;
        this.audioManager = opts.audioManager || null;
        this.onRestart = opts.onRestart || (() => {});
        this.onBackMenu = opts.onBackMenu || (() => {});
        this.onEnableCamera = opts.onEnableCamera || (() => {});

        this.isOpen = false;
        this.isCapturing = false;
        this.hasCaptured = false;
        this.capturedDataUrl = null;
        this.tier = evaluateVictoryTier({ hp: 5, maxHp: 5, score: 12000, maxCombo: 15 });

        this._rafId = null;
        this._lastFrameTime = 0;
        this._elapsed = 0;
        this._countdownTimer = null;

        // 幕後追蹤狀態（絕不渲染真人影像）
        this.faceMesh = null;
        this._faceMeshInitAttempted = false;
        this._sendingFaceFrame = false;
        this._latestFaceLandmarks = null;
        this._latestHandLandmarks = [];
        this._lastFaceTime = 0;
        this._lastHandTime = 0;

        // VTuber 平滑姿態
        this._vtuber = {
            offsetX: 0,
            offsetY: 0,
            angle: 0,
            blink: 0,
            mouthOpen: 0
        };
        this._wandPose = {
            x: STAGE_W * 0.72,
            y: STAGE_H * 0.64,
            angle: -1.12,
            length: 215,
            active: false
        };
        this._prevWandTip = null;

        // 粒子與素材
        this._particles = [];
        this._ambientStars = this._createAmbientStars(58);
        this._bgImages = {};
        this._hatSprites = {};
        this._wandSprites = {};
        this._catHeadSprite = null;
        this._catPawSprite = null;
        this._assetsLoaded = false;

        this._bindEvents();
    }

    _createAmbientStars(count) {
        const list = [];
        for (let i = 0; i < count; i++) {
            list.push({
                x: Math.random() * STAGE_W,
                y: Math.random() * STAGE_H,
                r: 0.9 + Math.random() * 2.2,
                phase: Math.random() * Math.PI * 2,
                speed: 0.7 + Math.random() * 1.4,
                driftY: -4 - Math.random() * 11
            });
        }
        return list;
    }

    _bindEvents() {
        if (this.btnShutter) {
            this.btnShutter.addEventListener('click', () => this.startCapture());
        }
        if (this.btnDownload) {
            this.btnDownload.addEventListener('click', () => this.downloadCard());
        }
        if (this.btnRetake) {
            this.btnRetake.addEventListener('click', () => this.retake());
        }
        if (this.btnEnableCam) {
            this.btnEnableCam.addEventListener('click', () => {
                if (this.audioManager) this.audioManager.playUiConfirm();
                this.onEnableCamera();
            });
        }
        if (this.btnRestart) {
            this.btnRestart.addEventListener('click', () => {
                if (this.audioManager) this.audioManager.playUiConfirm();
                this.onRestart();
            });
        }
        if (this.btnMenu) {
            this.btnMenu.addEventListener('click', () => {
                if (this.audioManager) this.audioManager.playUiBack();
                this.onBackMenu();
            });
        }
    }

    _ensureAssets() {
        if (this._assetsLoaded) return;
        this._assetsLoaded = true;

        [1, 2, 3].forEach((tierId) => {
            loadPlainImage(BG_ASSET_URLS[tierId]).then((img) => {
                if (img) this._bgImages[tierId] = img;
            });
            loadPropSprite(HAT_ASSET_URLS[tierId], { removeInteriorWhite: false }).then((img) => {
                if (img) this._hatSprites[tierId] = img;
            });
            loadPropSprite(WAND_ASSET_URLS[tierId], { removeInteriorWhite: tierId >= 2 }).then((img) => {
                if (img) this._wandSprites[tierId] = img;
            });
        });

        loadPropSprite(CAT_HEAD_URL, { removeInteriorWhite: false }).then((img) => {
            if (img) this._catHeadSprite = img;
        });
        loadPropSprite(CAT_PAW_URL, { removeInteriorWhite: false }).then((img) => {
            if (img) this._catPawSprite = img;
        });
    }

    _ensureFaceMesh() {
        if (this._faceMeshInitAttempted || this.faceMesh) return;
        this._faceMeshInitAttempted = true;
        if (!window.FaceMesh) {
            console.info('[PhotoBooth] MediaPipe FaceMesh not loaded; VTuber cat will use gentle idle animation.');
            return;
        }
        try {
            const fm = new window.FaceMesh({
                locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
            });
            fm.setOptions({
                maxNumFaces: 1,
                refineLandmarks: false,
                minDetectionConfidence: 0.55,
                minTrackingConfidence: 0.55
            });
            fm.onResults((results) => {
                const faces = results?.multiFaceLandmarks || [];
                if (faces.length > 0) {
                    this._latestFaceLandmarks = faces[0];
                    this._lastFaceTime = performance.now();
                }
            });
            this.faceMesh = fm;
        } catch (err) {
            console.warn('[PhotoBooth] Failed to initialize FaceMesh:', err);
            this.faceMesh = null;
        }
    }

    setHandLandmarks(landmarksList) {
        this._latestHandLandmarks = Array.isArray(landmarksList) ? landmarksList : [];
        if (this._latestHandLandmarks.length > 0) {
            this._lastHandTime = performance.now();
        }
    }

    _hasLiveCamera() {
        return Boolean(
            this.videoEl &&
            this.videoEl.srcObject &&
            this.videoEl.readyState >= 2 &&
            this.videoEl.videoWidth > 0 &&
            this.videoEl.videoHeight > 0
        );
    }

    open(summary = {}) {
        this.tier = evaluateVictoryTier(summary);
        this.isOpen = true;
        this.isCapturing = false;
        this.hasCaptured = false;
        this.capturedDataUrl = null;
        this._particles = [];
        this._prevWandTip = null;
        this._latestFaceLandmarks = null;
        this._wandPose.active = false;

        this._syncTierUI();
        this._syncCaptureUI();
        this._ensureAssets();

        if (this.overlay) {
            this.overlay.classList.remove('hidden');
            this.overlay.dataset.tier = String(this.tier.id);
        }

        this._ensureFaceMesh();
        if (this.recognizer && typeof this.recognizer.setOnLandmarksUpdate === 'function') {
            this.recognizer.setOnLandmarksUpdate((lms) => this.setHandLandmarks(lms));
        }

        this._lastFrameTime = performance.now();
        if (!this._rafId) {
            const loop = (now) => {
                if (!this.isOpen) return;
                const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrameTime) / 1000));
                this._lastFrameTime = now;
                this._tick(dt, now);
                this._rafId = requestAnimationFrame(loop);
            };
            this._rafId = requestAnimationFrame(loop);
        }
    }

    close() {
        this.isOpen = false;
        this.isCapturing = false;
        this.hasCaptured = false;
        if (this._countdownTimer) {
            clearTimeout(this._countdownTimer);
            this._countdownTimer = null;
        }
        if (this._rafId) {
            cancelAnimationFrame(this._rafId);
            this._rafId = null;
        }
        if (this.recognizer && typeof this.recognizer.setOnLandmarksUpdate === 'function') {
            this.recognizer.setOnLandmarksUpdate(null);
        }
        if (this.countdownEl) {
            this.countdownEl.classList.add('hidden');
            this.countdownEl.textContent = '';
        }
        if (this.overlay) {
            this.overlay.classList.add('hidden');
        }
        this._particles = [];
    }

    _syncTierUI() {
        const tier = this.tier;
        if (this.tierBadgeEl) {
            this.tierBadgeEl.className = `pb-tier-badge ${tier.badgeClass}`;
        }
        if (this.tierRankEl) this.tierRankEl.textContent = tier.rank;
        if (this.tierTitleEl) this.tierTitleEl.textContent = tier.title;
        if (this.tierDescEl) this.tierDescEl.textContent = tier.description;
        if (this.statRatingEl) this.statRatingEl.textContent = `${tier.rating} / 100`;
        if (this.statScoreEl) this.statScoreEl.textContent = tier.score.toLocaleString();
        if (this.statHpEl) this.statHpEl.textContent = `${tier.hp} / ${tier.maxHp}`;
        if (this.statComboEl) this.statComboEl.textContent = String(tier.maxCombo);
    }

    _syncCaptureUI() {
        if (this.previewImg) {
            this.previewImg.classList.toggle('hidden', !this.hasCaptured);
            if (this.hasCaptured && this.capturedDataUrl) {
                this.previewImg.src = this.capturedDataUrl;
            }
        }
        if (this.canvas) {
            this.canvas.classList.toggle('hidden', this.hasCaptured);
        }
        if (this.btnShutter) {
            this.btnShutter.classList.toggle('hidden', this.hasCaptured);
            this.btnShutter.disabled = this.isCapturing;
            const label = this.btnShutter.querySelector('.pb-btn-label');
            if (label) {
                label.textContent = this.isCapturing ? t('boothCapturing') : t('boothTakePhoto');
            }
        }
        if (this.btnDownload) {
            this.btnDownload.classList.toggle('hidden', !this.hasCaptured);
        }
        if (this.btnRetake) {
            this.btnRetake.classList.toggle('hidden', !this.hasCaptured);
        }
    }

    startCapture() {
        if (!this.isOpen || this.isCapturing || this.hasCaptured) return;
        this.isCapturing = true;
        this._syncCaptureUI();

        const runStep = (num) => {
            if (!this.isOpen || !this.isCapturing) return;
            if (num > 0) {
                if (this.countdownEl) {
                    this.countdownEl.textContent = String(num);
                    this.countdownEl.classList.remove('hidden', 'pop');
                    void this.countdownEl.offsetWidth;
                    this.countdownEl.classList.add('pop');
                }
                if (this.audioManager && typeof this.audioManager.playCountdownTickSFX === 'function') {
                    this.audioManager.playCountdownTickSFX(num);
                }
                this._countdownTimer = setTimeout(() => runStep(num - 1), 900);
            } else {
                if (this.countdownEl) {
                    this.countdownEl.classList.add('hidden');
                    this.countdownEl.textContent = '';
                }
                this._snapCommemorativeCard();
            }
        };

        runStep(3);
    }

    _snapCommemorativeCard() {
        if (this.flashEl) {
            this.flashEl.classList.remove('flash-active');
            void this.flashEl.offsetWidth;
            this.flashEl.classList.add('flash-active');
        }
        if (this.audioManager && typeof this.audioManager.playShutterSFX === 'function') {
            this.audioManager.playShutterSFX();
        }

        this._renderFrame(performance.now());

        const card = document.createElement('canvas');
        card.width = CARD_W;
        card.height = CARD_H;
        const cctx = card.getContext('2d');
        const tier = this.tier;

        if (this.canvas) {
            cctx.drawImage(this.canvas, 0, 0, STAGE_W, STAGE_H);
        }

        // 下半部故事書燙金銘牌
        const pGrad = cctx.createLinearGradient(0, STAGE_H, 0, CARD_H);
        pGrad.addColorStop(0, tier.plaqueBgTop);
        pGrad.addColorStop(1, tier.plaqueBgBottom);
        cctx.fillStyle = pGrad;
        cctx.fillRect(0, STAGE_H, CARD_W, PLAQUE_H);

        cctx.strokeStyle = tier.accent;
        cctx.lineWidth = 2;
        cctx.beginPath();
        cctx.moveTo(40, STAGE_H + 1);
        cctx.lineTo(CARD_W - 40, STAGE_H + 1);
        cctx.stroke();
        drawFourPointStar(cctx, CARD_W * 0.5, STAGE_H + 1, 9, 3.2, 0);

        cctx.strokeStyle = 'rgba(246, 236, 215, 0.25)';
        cctx.lineWidth = 3;
        cctx.strokeRect(10, 10, CARD_W - 20, CARD_H - 20);
        cctx.strokeStyle = tier.accent;
        cctx.lineWidth = 1.4;
        cctx.strokeRect(18, 18, CARD_W - 36, CARD_H - 36);

        const bx = 94;
        const by = STAGE_H + PLAQUE_H * 0.52;
        cctx.save();
        cctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        cctx.strokeStyle = tier.accent;
        cctx.lineWidth = 2.6;
        cctx.beginPath();
        cctx.arc(bx, by, 40, 0, Math.PI * 2);
        cctx.fill();
        cctx.stroke();
        cctx.fillStyle = tier.accent;
        cctx.font = '700 42px "Fraunces", Georgia, serif';
        cctx.textAlign = 'center';
        cctx.textBaseline = 'middle';
        cctx.fillText(tier.rank, bx, by + 2);
        cctx.restore();

        cctx.textAlign = 'left';
        cctx.textBaseline = 'alphabetic';
        cctx.fillStyle = 'rgba(246, 236, 215, 0.65)';
        cctx.font = '600 13px "Instrument Sans", sans-serif';
        cctx.fillText('MAGIC CAT DEFENSE  ·  SANCTUARY DEFENDED', 158, STAGE_H + 54);

        cctx.fillStyle = '#f6ecd7';
        cctx.font = '600 42px "Fraunces", Georgia, serif';
        cctx.fillText(tier.title, 158, STAGE_H + 104);

        const nowDate = new Date();
        const dateStr = `${nowDate.getFullYear()}.${String(nowDate.getMonth() + 1).padStart(2, '0')}.${String(nowDate.getDate()).padStart(2, '0')}`;
        cctx.fillStyle = tier.accent;
        cctx.font = '500 14px "JetBrains Mono", monospace';
        cctx.fillText(`${dateStr}  ·  PERFORMANCE ${tier.rating} / 100`, 158, STAGE_H + 132);

        const stats = [
            { label: 'SCORE', value: tier.score.toLocaleString() },
            { label: 'HP', value: `${tier.hp} / ${tier.maxHp}` },
            { label: 'COMBO', value: String(tier.maxCombo) }
        ];
        let sx = CARD_W - 76;
        cctx.textAlign = 'right';
        for (let i = stats.length - 1; i >= 0; i--) {
            const st = stats[i];
            cctx.fillStyle = 'rgba(246, 236, 215, 0.56)';
            cctx.font = '600 11px "Instrument Sans", sans-serif';
            cctx.fillText(st.label, sx, STAGE_H + 66);
            cctx.fillStyle = '#f6ecd7';
            cctx.font = '600 24px "JetBrains Mono", monospace';
            cctx.fillText(st.value, sx, STAGE_H + 102);
            sx -= 126;
        }

        try {
            this.capturedDataUrl = card.toDataURL('image/png');
        } catch (_) {
            this.capturedDataUrl = null;
        }

        this.isCapturing = false;
        this.hasCaptured = true;
        this._syncCaptureUI();
    }

    retake() {
        if (!this.isOpen) return;
        if (this.audioManager) this.audioManager.playUiBack();
        this.hasCaptured = false;
        this.isCapturing = false;
        this.capturedDataUrl = null;
        this._syncCaptureUI();
    }

    downloadCard() {
        if (!this.capturedDataUrl) return;
        if (this.audioManager) this.audioManager.playUiConfirm();
        const a = document.createElement('a');
        a.href = this.capturedDataUrl;
        a.download = `magic-cat-${this.tier.slug}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    _tick(dt, now) {
        this._elapsed += dt;

        const hasCam = this._hasLiveCamera();
        if (this.stageHintEl) {
            this.stageHintEl.textContent = hasCam ? t('boothHintLive') : t('boothHintFallback');
        }
        if (this.btnEnableCam) {
            this.btnEnableCam.classList.toggle('hidden', hasCam);
        }

        // 攝影機僅在幕後送入 FaceMesh 偵測頭部與表情，絕不畫在畫面上
        if (hasCam && this.faceMesh && !this._sendingFaceFrame && !this.hasCaptured) {
            this._sendingFaceFrame = true;
            this.faceMesh
                .send({ image: this.videoEl })
                .catch(() => {})
                .finally(() => {
                    this._sendingFaceFrame = false;
                });
        }

        this._updateVtuberPose(now);
        this._updateWandPose(now);
        this._updateParticles(dt);

        if (!this.hasCaptured) {
            this._renderFrame(now);
        }
    }

    _updateVtuberPose(now) {
        const hasFreshFace = Boolean(this._latestFaceLandmarks && now - this._lastFaceTime < 500);

        if (hasFreshFace) {
            const lm = this._latestFaceLandmarks;
            const targetOffsetX = clamp(((1 - lm[1].x) - 0.5) * 260, -82, 82);
            const targetOffsetY = clamp((lm[1].y - 0.48) * 180, -44, 44);
            const targetAngle = clamp(
                normalizeUprightRoll(
                    Math.atan2(
                        lm[263].y - lm[33].y,
                        (1 - lm[263].x) - (1 - lm[33].x)
                    )
                ),
                -0.38,
                0.38
            );

            // 眨眼偵測 (Eye Aspect Ratio)
            const leftEar = dist2D(lm[159], lm[145]) / Math.max(1e-4, dist2D(lm[33], lm[133]));
            const rightEar = dist2D(lm[386], lm[374]) / Math.max(1e-4, dist2D(lm[362], lm[263]));
            const avgEar = (leftEar + rightEar) * 0.5;
            const targetBlink = clamp((0.27 - avgEar) / (0.27 - 0.21), 0, 1);

            // 張嘴偵測
            const mouthRatio = dist2D(lm[13], lm[14]) / Math.max(1e-4, dist2D(lm[10], lm[152]));
            const targetMouth = clamp((mouthRatio - 0.04) / 0.075, 0, 1);

            this._vtuber.offsetX = lerp(this._vtuber.offsetX, targetOffsetX, 0.26);
            this._vtuber.offsetY = lerp(this._vtuber.offsetY, targetOffsetY, 0.26);
            this._vtuber.angle = lerpAngle(this._vtuber.angle, targetAngle, 0.26);
            this._vtuber.blink = lerp(this._vtuber.blink, targetBlink, 0.35);
            this._vtuber.mouthOpen = lerp(this._vtuber.mouthOpen, targetMouth, 0.32);
        } else {
            // 無臉部或未開鏡頭：可愛待機呼吸、擺頭與定時自動眨眼
            const idleX = Math.sin(this._elapsed * 1.1) * 10;
            const idleY = Math.sin(this._elapsed * 1.7) * 4;
            const idleAngle = Math.sin(this._elapsed * 0.95) * 0.045;
            const cycle = this._elapsed % 3.4;
            const idleBlink = cycle > 3.22 && cycle < 3.36 ? 1 : 0;

            this._vtuber.offsetX = lerp(this._vtuber.offsetX, idleX, 0.14);
            this._vtuber.offsetY = lerp(this._vtuber.offsetY, idleY, 0.14);
            this._vtuber.angle = lerpAngle(this._vtuber.angle, idleAngle, 0.14);
            this._vtuber.blink = lerp(this._vtuber.blink, idleBlink, 0.4);
            this._vtuber.mouthOpen = lerp(this._vtuber.mouthOpen, 0, 0.2);
        }
    }

    _updateWandPose(now) {
        if (this._latestHandLandmarks.length > 0 && now - this._lastHandTime < 400) {
            const hlm = this._latestHandLandmarks[0];
            const wrist = { x: (1 - hlm[0].x) * STAGE_W, y: hlm[0].y * STAGE_H };
            const midMcp = { x: (1 - hlm[9].x) * STAGE_W, y: hlm[9].y * STAGE_H };
            const gx = clamp((wrist.x + midMcp.x) * 0.5, 90, STAGE_W - 90);
            const gy = clamp((wrist.y + midMcp.y) * 0.5, 160, STAGE_H - 70);
            const span = Math.hypot(midMcp.x - wrist.x, midMcp.y - wrist.y);
            const angle = Math.atan2(midMcp.y - wrist.y, midMcp.x - wrist.x);
            const length = clamp(span * 2.5, 185, 275);

            if (!this._wandPose.active) {
                this._wandPose = { x: gx, y: gy, angle, length, active: true };
            } else {
                this._wandPose.x = lerp(this._wandPose.x, gx, 0.34);
                this._wandPose.y = lerp(this._wandPose.y, gy, 0.34);
                this._wandPose.angle = lerpAngle(this._wandPose.angle, angle, 0.34);
                this._wandPose.length = lerp(this._wandPose.length, length, 0.28);
            }
        } else {
            // 待機可愛揮動法杖弧線
            this._wandPose.active = false;
            const tx = STAGE_W * 0.72 + Math.sin(this._elapsed * 1.3) * 14 + this._vtuber.offsetX * 0.2;
            const ty = STAGE_H * 0.65 + Math.sin(this._elapsed * 1.9) * 10;
            const ta = -1.16 + Math.sin(this._elapsed * 1.25) * 0.14;
            this._wandPose.x = lerp(this._wandPose.x, tx, 0.14);
            this._wandPose.y = lerp(this._wandPose.y, ty, 0.14);
            this._wandPose.angle = lerpAngle(this._wandPose.angle, ta, 0.14);
            this._wandPose.length = lerp(this._wandPose.length, 225, 0.14);
        }
    }

    _spawnTipParticles(tipX, tipY, isMovingFast = false) {
        const colors = this.tier.particleColors;
        const count = this.tier.id === 3 ? (isMovingFast ? 4 : 1.1) : this.tier.id === 2 ? (isMovingFast ? 3 : 0.85) : (isMovingFast ? 2 : 0.45);
        const emit = Math.random() < count % 1 ? Math.ceil(count) : Math.floor(count);

        for (let i = 0; i < emit; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 18 + Math.random() * (isMovingFast ? 96 : 42);
            this._particles.push({
                x: tipX + (Math.random() - 0.5) * 12,
                y: tipY + (Math.random() - 0.5) * 12,
                vx: Math.cos(a) * spd,
                vy: Math.sin(a) * spd - 22,
                size: (this.tier.id === 3 ? 4.8 : this.tier.id === 2 ? 3.8 : 2.8) + Math.random() * 3.8,
                life: 0,
                maxLife: 0.48 + Math.random() * 0.55,
                color: colors[Math.floor(Math.random() * colors.length)],
                star: this.tier.id >= 2 || Math.random() < 0.4,
                rot: Math.random() * Math.PI
            });
        }
        if (this._particles.length > 200) {
            this._particles.splice(0, this._particles.length - 200);
        }
    }

    _updateParticles(dt) {
        for (let i = this._particles.length - 1; i >= 0; i--) {
            const p = this._particles[i];
            p.life += dt;
            if (p.life >= p.maxLife) {
                this._particles.splice(i, 1);
                continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy -= 14 * dt;
            p.rot += 2.4 * dt;
        }
    }

    _renderParticles(ctx) {
        ctx.save();
        for (let i = 0; i < this._particles.length; i++) {
            const p = this._particles[i];
            const ratio = 1 - p.life / p.maxLife;
            ctx.globalAlpha = Math.max(0, ratio);
            ctx.fillStyle = p.color;
            if (p.star) {
                drawFourPointStar(ctx, p.x, p.y, p.size * ratio * 1.45, p.size * ratio * 0.42, p.rot);
            } else {
                ctx.beginPath();
                ctx.arc(p.x, p.y, Math.max(0.8, p.size * ratio), 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    }

    _renderAmbientStars(ctx) {
        const tier = this.tier;
        const density = tier.id === 3 ? this._ambientStars.length : tier.id === 2 ? 38 : 20;
        ctx.save();
        for (let i = 0; i < density; i++) {
            const s = this._ambientStars[i];
            const y = ((s.y + this._elapsed * s.driftY) % STAGE_H + STAGE_H) % STAGE_H;
            const twinkle = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(this._elapsed * s.speed + s.phase));
            ctx.globalAlpha = twinkle * (tier.id === 3 ? 0.8 : tier.id === 2 ? 0.62 : 0.42);
            ctx.fillStyle = tier.particleColors[i % tier.particleColors.length];
            if (tier.id >= 2 && i % 3 === 0) {
                drawFourPointStar(ctx, s.x, y, s.r * 2.8, s.r * 0.7, this._elapsed * 0.3 + s.phase);
            } else {
                ctx.beginPath();
                ctx.arc(s.x, y, s.r, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    }

    _renderFrame() {
        const ctx = this.ctx;
        if (!ctx) return;

        const tier = this.tier;
        const { offsetX, offsetY, angle, blink, mouthOpen } = this._vtuber;
        const breath = Math.sin(this._elapsed * 2.1);
        const bob = breath * 4.5;

        ctx.clearRect(0, 0, STAGE_W, STAGE_H);

        // 1. 專屬檔位故事書背景（視差反向微移）
        this._drawTierBackground(ctx, offsetX, offsetY);

        // 2. 漂浮星屑與後方光環
        this._renderAmbientStars(ctx);

        const headCx = STAGE_W * 0.5 + offsetX;
        const headCy = STAGE_H * 0.49 + offsetY + bob;

        if (tier.id === 3) {
            this._drawArchmageHalo(ctx, headCx, headCy + 6, 228);
        } else if (tier.id === 2) {
            ctx.save();
            ctx.translate(headCx, headCy + 8);
            ctx.rotate(-this._elapsed * 0.16);
            ctx.strokeStyle = 'rgba(127, 216, 232, 0.36)';
            ctx.lineWidth = 1.8;
            ctx.setLineDash([8, 10]);
            ctx.beginPath();
            ctx.arc(0, 0, 195, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        // 3. 分層魔法斗篷身體（依檔位升級華麗度）
        this._drawCatCloakBody(ctx, STAGE_W * 0.5 + offsetX * 0.28, STAGE_H * 0.85 + bob * 0.4, 1 + breath * 0.012);

        // 4. Nano Banana 黑貓頭 + 即時表情連動 + 完美隨動帽子
        this._drawVtuberHeadAndHat(ctx, headCx, headCy, angle, blink, mouthOpen);

        // 5. Nano Banana 法杖 + 可愛黑貓爪握柄 + 星光拖尾
        const tip = this._drawTierWand(ctx, this._wandPose.x, this._wandPose.y, this._wandPose.angle, this._wandPose.length);
        this._drawCatPawOnGrip(ctx, this._wandPose.x, this._wandPose.y, this._wandPose.angle);
        const moved = this._prevWandTip ? Math.hypot(tip.x - this._prevWandTip.x, tip.y - this._prevWandTip.y) : 0;
        this._spawnTipParticles(tip.x, tip.y, moved > 6);
        this._prevWandTip = tip;

        // 6. 粒子特效、故事書邊框與稱號水印
        this._renderParticles(ctx);
        this._drawStorybookFrame(ctx);

        ctx.save();
        ctx.textAlign = 'center';
        ctx.fillStyle = tier.accent;
        ctx.shadowColor = 'rgba(10, 6, 18, 0.9)';
        ctx.shadowBlur = 10;
        ctx.font = '600 14px "Instrument Sans", sans-serif';
        ctx.fillText(`RANK ${tier.rank}  ·  ${tier.title.toUpperCase()}`, STAGE_W * 0.5, 52);
        ctx.restore();
    }

    _drawTierBackground(ctx, offsetX, offsetY) {
        const tierId = this.tier.id;
        const bgImg = this._bgImages[tierId];

        if (bgImg) {
            const iw = bgImg.naturalWidth || bgImg.width || STAGE_W;
            const ih = bgImg.naturalHeight || bgImg.height || STAGE_H;
            // 留出視差安全邊距（放大 1.07 倍）
            const scale = Math.max(STAGE_W / iw, STAGE_H / ih) * 1.07;
            const dw = iw * scale;
            const dh = ih * scale;
            const px = clamp(-offsetX * 0.14, -(dw - STAGE_W) * 0.45, (dw - STAGE_W) * 0.45);
            const py = clamp(-offsetY * 0.1, -(dh - STAGE_H) * 0.45, (dh - STAGE_H) * 0.45);
            const dx = (STAGE_W - dw) * 0.5 + px;
            const dy = (STAGE_H - dh) * 0.5 + py;
            ctx.drawImage(bgImg, dx, dy, dw, dh);
        } else {
            const g = ctx.createRadialGradient(STAGE_W * 0.5, STAGE_H * 0.42, 40, STAGE_W * 0.5, STAGE_H * 0.5, STAGE_W * 0.68);
            g.addColorStop(0, tierId === 3 ? '#3a2352' : tierId === 2 ? '#1e3256' : '#2a223b');
            g.addColorStop(1, '#0d0918');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, STAGE_W, STAGE_H);
        }

        // Tier 3 專屬：紫金星穹極光烘托大法師聖殿感
        if (tierId === 3) {
            const aurora = ctx.createRadialGradient(
                STAGE_W * 0.5, STAGE_H * 0.36, 30,
                STAGE_W * 0.5, STAGE_H * 0.42, STAGE_W * 0.58
            );
            aurora.addColorStop(0, 'rgba(246, 201, 94, 0.22)');
            aurora.addColorStop(0.45, 'rgba(139, 92, 246, 0.20)');
            aurora.addColorStop(1, 'rgba(12, 8, 22, 0.18)');
            ctx.fillStyle = aurora;
            ctx.fillRect(0, 0, STAGE_W, STAGE_H);
        }

        // 柔和故事書暗角讓前景黑貓立體跳出
        const vig = ctx.createRadialGradient(
            STAGE_W * 0.5, STAGE_H * 0.48, STAGE_H * 0.24,
            STAGE_W * 0.5, STAGE_H * 0.5, STAGE_W * 0.66
        );
        vig.addColorStop(0, 'rgba(14, 9, 24, 0.04)');
        vig.addColorStop(1, 'rgba(10, 6, 18, 0.58)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    }

    _drawCatCloakBody(ctx, cx, baseY, scaleY = 1) {
        const tierId = this.tier.id;
        ctx.save();
        ctx.translate(cx, baseY);
        ctx.scale(1, scaleY);

        const capeGrad = ctx.createLinearGradient(0, -250, 0, 120);
        if (tierId === 3) {
            capeGrad.addColorStop(0, '#4c1d95');
            capeGrad.addColorStop(0.55, '#2b124c');
            capeGrad.addColorStop(1, '#180a2b');
        } else if (tierId === 2) {
            capeGrad.addColorStop(0, '#23386b');
            capeGrad.addColorStop(0.6, '#142244');
            capeGrad.addColorStop(1, '#0c152b');
        } else {
            capeGrad.addColorStop(0, '#3a3e58');
            capeGrad.addColorStop(0.6, '#232638');
            capeGrad.addColorStop(1, '#151724');
        }

        ctx.shadowColor = 'rgba(8, 5, 16, 0.62)';
        ctx.shadowBlur = 24;

        // 外層披風輪廓
        ctx.beginPath();
        ctx.moveTo(-88, -198);
        ctx.quadraticCurveTo(-195, -135, -225, 120);
        ctx.lineTo(225, 120);
        ctx.quadraticCurveTo(195, -135, 88, -198);
        ctx.closePath();
        ctx.fillStyle = capeGrad;
        ctx.fill();

        ctx.shadowBlur = 0;

        // 披風滾邊
        const trimColor = tierId === 3 ? '#f6c95e' : tierId === 2 ? '#93c5fd' : '#b89d72';
        ctx.strokeStyle = trimColor;
        ctx.lineWidth = tierId === 3 ? 4 : 2.5;
        ctx.beginPath();
        ctx.moveTo(-82, -194);
        ctx.quadraticCurveTo(-182, -128, -210, 120);
        ctx.moveTo(82, -194);
        ctx.quadraticCurveTo(182, -128, 210, 120);
        ctx.stroke();

        // 內層領口陰影（黑貓胸毛）
        ctx.fillStyle = '#1b1721';
        ctx.beginPath();
        ctx.moveTo(-58, -196);
        ctx.quadraticCurveTo(0, -130, 58, -196);
        ctx.lineTo(44, -82);
        ctx.quadraticCurveTo(0, -48, -44, -82);
        ctx.closePath();
        ctx.fill();

        // 領片披肩
        ctx.beginPath();
        ctx.moveTo(-112, -162);
        ctx.quadraticCurveTo(-60, -122, 0, -148);
        ctx.quadraticCurveTo(60, -122, 112, -162);
        ctx.lineTo(84, -206);
        ctx.quadraticCurveTo(0, -172, -84, -206);
        ctx.closePath();
        ctx.fillStyle = capeGrad;
        ctx.fill();
        ctx.lineWidth = tierId === 3 ? 3 : 2;
        ctx.strokeStyle = trimColor;
        ctx.stroke();

        // 胸前扣飾
        if (tierId === 1) {
            ctx.fillStyle = '#d6b47a';
            ctx.strokeStyle = '#6b4e2e';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, -152, 15, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        } else if (tierId === 2) {
            drawCrescent(ctx, 0, -150, 22, -0.45, '#e0f2fe');
            ctx.fillStyle = '#7fd8e8';
            drawFourPointStar(ctx, 8, -154, 8, 2.5, 0);
        } else {
            ctx.fillStyle = '#f6c95e';
            ctx.beginPath();
            ctx.arc(0, -148, 22, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#7fd8e8';
            drawFourPointStar(ctx, 0, -148, 14, 5, 0);
            // 兩側金星紋飾
            ctx.fillStyle = '#fef08a';
            drawFourPointStar(ctx, -108, -76, 9, 2.5, 0.2);
            drawFourPointStar(ctx, 108, -76, 9, 2.5, -0.2);
            drawFourPointStar(ctx, -138, 16, 11, 3, -0.1);
            drawFourPointStar(ctx, 138, 16, 11, 3, 0.1);
        }

        ctx.restore();
    }

    _drawVtuberHeadAndHat(ctx, headCx, headCy, angle, blink, mouthOpen) {
        const headW = 248;
        const headSprite = this._catHeadSprite;
        const aspect = headSprite ? (headSprite.width || 1) / Math.max(1, headSprite.height || 1) : 1.05;
        const headH = headW / aspect;

        ctx.save();
        ctx.translate(headCx, headCy);
        ctx.rotate(angle);

        if (headSprite) {
            ctx.save();
            ctx.shadowColor = 'rgba(8, 5, 16, 0.52)';
            ctx.shadowBlur = 18;
            ctx.drawImage(headSprite, -headW * 0.5, -headH * 0.5, headW, headH);
            ctx.restore();

            // 眨眼動畫遮蓋（溫柔閉眼微笑弧線）
            if (blink > 0.3) {
                const alpha = clamp((blink - 0.3) / 0.45, 0, 1);
                ctx.save();
                ctx.globalAlpha = alpha;
                const eyeY = headH * 0.085;
                const eyeOffsets = [-headW * 0.195, headW * 0.195];
                eyeOffsets.forEach((ex) => {
                    ctx.fillStyle = '#201e23';
                    ctx.beginPath();
                    ctx.ellipse(ex, eyeY, headW * 0.115, headH * 0.095, 0, 0, Math.PI * 2);
                    ctx.fill();

                    ctx.strokeStyle = '#f3d28e';
                    ctx.lineWidth = 4.5;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.arc(ex, eyeY + 4, headW * 0.085, Math.PI * 1.12, Math.PI * 1.88, false);
                    ctx.stroke();
                });
                ctx.restore();
            }

            // 張嘴反應 (:o)
            if (mouthOpen > 0.28) {
                const mScale = clamp((mouthOpen - 0.28) / 0.65, 0.2, 1.15);
                const my = headH * 0.255;
                ctx.save();
                ctx.fillStyle = '#3b1828';
                ctx.beginPath();
                ctx.ellipse(0, my, 16 * mScale, 14 * mScale, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#f48fb1';
                ctx.beginPath();
                ctx.ellipse(0, my + 5 * mScale, 10 * mScale, 6 * mScale, 0, 0, Math.PI);
                ctx.fill();
                ctx.restore();
            }
        } else {
            // 載入中極簡剪影備援
            ctx.fillStyle = '#1b1823';
            ctx.beginPath();
            ctx.ellipse(0, 0, headW * 0.44, headH * 0.42, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        // 帽子直接綁在頭部座標系裡，1:1 跟著貓頭歪斜與移動
        this._drawTierHat(ctx, 0, -headH * 0.28, headW * 0.78, 0);

        ctx.restore();
    }

    _drawArchmageHalo(ctx, cx, cy, r) {
        ctx.save();
        ctx.translate(cx, cy);

        const rg = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.25);
        rg.addColorStop(0, 'rgba(246, 201, 94, 0.30)');
        rg.addColorStop(0.55, 'rgba(192, 132, 252, 0.16)');
        rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.rotate(this._elapsed * 0.24);
        ctx.strokeStyle = 'rgba(246, 201, 94, 0.80)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(246, 201, 94, 0.46)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI * 2) / 12;
            const px = Math.cos(a) * r * 0.94;
            const py = Math.sin(a) * r * 0.94;
            ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#e9d5ff';
            drawFourPointStar(ctx, px, py, i % 2 === 0 ? 8 : 5, 2.2, a);
        }
        ctx.restore();

        ctx.save();
        ctx.rotate(-this._elapsed * 0.18);
        ctx.strokeStyle = 'rgba(246, 201, 94, 0.34)';
        ctx.lineWidth = 1.5;
        for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            for (let i = 0; i < 3; i++) {
                const a = (i * Math.PI * 2) / 3 + (k * Math.PI) / 3;
                const px = Math.cos(a) * r * 0.76;
                const py = Math.sin(a) * r * 0.76;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.stroke();
        }
        ctx.restore();

        ctx.restore();
    }

    _drawTierHat(ctx, x, y, faceW, angle) {
        const tierId = this.tier.id;
        const hatSprite = this._hatSprites[tierId];
        if (hatSprite) {
            const aspect = (hatSprite.width || 1) / Math.max(1, hatSprite.height || 1);
            const drawW = faceW * (tierId === 3 ? 2.15 : tierId === 2 ? 2.02 : 1.9);
            const drawH = drawW / aspect;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(angle);
            ctx.shadowColor = tierId === 3 ? 'rgba(246, 201, 94, 0.35)' : tierId === 2 ? 'rgba(127, 216, 232, 0.28)' : 'rgba(8, 5, 16, 0.55)';
            ctx.shadowBlur = tierId === 3 ? 24 : 16;
            ctx.shadowOffsetY = 8;
            ctx.drawImage(hatSprite, -drawW * 0.5, -drawH * 0.78, drawW, drawH);
            ctx.restore();
        }
    }

    _drawTierWand(ctx, gripX, gripY, angle, length) {
        const tierId = this.tier.id;
        const wandSprite = this._wandSprites[tierId];
        if (wandSprite) {
            const aspect = (wandSprite.width || 1) / Math.max(1, wandSprite.height || 1);
            const wandH = length * (tierId === 3 ? 1.32 : tierId === 2 ? 1.22 : 1.15);
            const wandW = wandH * aspect;
            const gripRatio = tierId === 3 ? 0.72 : tierId === 2 ? 0.76 : 0.78;
            const tipRatio = tierId === 3 ? 0.16 : tierId === 2 ? 0.11 : 0.08;
            const tipDist = wandH * (gripRatio - tipRatio);

            const tipWorld = {
                x: gripX + Math.cos(angle) * tipDist,
                y: gripY + Math.sin(angle) * tipDist
            };

            ctx.save();
            ctx.translate(gripX, gripY);
            ctx.rotate(angle + Math.PI / 2);

            const glowY = -wandH * (gripRatio - tipRatio);
            const glowR = tierId === 3 ? 68 : tierId === 2 ? 48 : 32;
            const pulse = 0.85 + 0.15 * Math.sin(this._elapsed * 3.8);
            const gg = ctx.createRadialGradient(0, glowY, 2, 0, glowY, glowR * pulse);
            if (tierId === 3) {
                gg.addColorStop(0, 'rgba(255, 248, 210, 0.82)');
                gg.addColorStop(0.45, 'rgba(246, 201, 94, 0.36)');
                gg.addColorStop(1, 'rgba(192, 132, 252, 0)');
            } else if (tierId === 2) {
                gg.addColorStop(0, 'rgba(224, 242, 254, 0.74)');
                gg.addColorStop(0.45, 'rgba(127, 216, 232, 0.30)');
                gg.addColorStop(1, 'rgba(127, 216, 232, 0)');
            } else {
                gg.addColorStop(0, 'rgba(254, 230, 138, 0.65)');
                gg.addColorStop(0.5, 'rgba(245, 158, 11, 0.24)');
                gg.addColorStop(1, 'rgba(245, 158, 11, 0)');
            }
            ctx.fillStyle = gg;
            ctx.beginPath();
            ctx.arc(0, glowY, glowR * pulse, 0, Math.PI * 2);
            ctx.fill();

            ctx.shadowColor = 'rgba(8, 5, 16, 0.5)';
            ctx.shadowBlur = 14;
            ctx.drawImage(wandSprite, -wandW * 0.5, -wandH * gripRatio, wandW, wandH);
            ctx.restore();

            return tipWorld;
        }

        return {
            x: gripX + Math.cos(angle) * length * 0.78,
            y: gripY + Math.sin(angle) * length * 0.78
        };
    }

    _drawCatPawOnGrip(ctx, gripX, gripY, angle) {
        const pawSprite = this._catPawSprite;
        if (!pawSprite) return;
        const aspect = (pawSprite.width || 1) / Math.max(1, pawSprite.height || 1);
        const pawW = 86;
        const pawH = pawW / aspect;

        ctx.save();
        ctx.translate(gripX, gripY);
        ctx.rotate(angle + Math.PI * 0.38);
        ctx.shadowColor = 'rgba(8, 5, 16, 0.55)';
        ctx.shadowBlur = 12;
        ctx.drawImage(pawSprite, -pawW * 0.52, -pawH * 0.42, pawW, pawH);
        ctx.restore();
    }

    _drawStorybookFrame(ctx) {
        const tier = this.tier;
        ctx.save();

        ctx.strokeStyle = 'rgba(246, 236, 215, 0.22)';
        ctx.lineWidth = 2;
        ctx.strokeRect(14, 14, STAGE_W - 28, STAGE_H - 28);

        ctx.strokeStyle = tier.accent;
        ctx.globalAlpha = tier.id === 3 ? 0.88 : tier.id === 2 ? 0.72 : 0.52;
        ctx.lineWidth = tier.id === 3 ? 2.4 : 1.6;
        ctx.strokeRect(22, 22, STAGE_W - 44, STAGE_H - 44);

        const corners = [
            [22, 22],
            [STAGE_W - 22, 22],
            [22, STAGE_H - 22],
            [STAGE_W - 22, STAGE_H - 22]
        ];
        ctx.fillStyle = tier.accent;
        ctx.globalAlpha = 0.92;
        corners.forEach(([cx, cy]) => {
            drawFourPointStar(ctx, cx, cy, tier.id === 3 ? 11 : 8, tier.id === 3 ? 3.5 : 2.4, 0);
        });

        ctx.restore();
    }
}
