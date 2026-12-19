// ==========================================
// 遊戲核心引擎與渲染器 (js/game.js)
// 管理：素材自動白底去背載入器 + 向量 Fallback、時間縮放 (timeScale)、
// 幽靈波次與普攻 QTE、子彈時間符咒描繪渲染與四階大招結算特效
// ==========================================

import { GESTURES, GESTURE_IDS } from './gesture.js?v=6';
import {
    pickRandomSpellTemplate,
    projectTemplateToScreen,
    evaluateSpellDrawing,
    loadSpellMlpModel,
    SpellStrokeCollector
} from './spell_ai.js?v=4';
import { audioManager } from './audio.js?v=5';
import { t } from './i18n.js?v=4';

export const GAME_STATES = {
    MENU: 'MENU',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    ULT_CASTING: 'ULT_CASTING',
    STAGE_CLEAR: 'STAGE_CLEAR',
    VICTORY: 'VICTORY',
    GAMEOVER: 'GAMEOVER'
};

export const STAGE_PHASES = {
    SCROLLING_STAGE: 'SCROLLING_STAGE',
    BOSS_TRANSITION: 'BOSS_TRANSITION',
    BOSS_STAGE: 'BOSS_STAGE'
};

export const ASSETS = {
    scrollingBg: 'assets/corridor-stage1.jpg?v=1',
    scrollingBgs: [
        'assets/corridor-stage1.jpg?v=1',
        'assets/corridor-stage2.jpg?v=1',
        'assets/corridor-stage3.jpg?v=1'
    ],
    bossBg: 'assets/bg.png?v=3',
    cat: 'assets/cat.png?v=3',
    // Magic cat multi-frame animation sprites (auto white flood-fill removal)
    catFrames: {
        runSheet: 'assets/cat-run-sheet.jpg?v=1',
        stand: 'assets/2D_game_character_sprite_of_b561153d.jpg?v=1',
        step: 'assets/2D_game_character_sprite_of_35b929c6.jpg?v=1',
        runA: 'assets/2D_game_character_sprite_of_3ab23cc2.jpg?v=1',
        runB: 'assets/2D_game_character_sprite_of_7f0b291a.jpg?v=1',
        passA: 'assets/2D_game_character_sprite_of_8c45868f.jpg?v=1',
        contactB: 'assets/2D_game_character_sprite_of_e30b116c.jpg?v=1',
        strideB: 'assets/2D_game_character_sprite_of_a1b92493.jpg?v=1',
        passB: 'assets/2D_game_character_sprite_of_6e1b28e8.jpg?v=1',
        cast: 'assets/cat-cast-v2.png?v=1'
    },
    ghost: 'assets/Ghostly_spirit_sprite_illustration_181de65a (1).jpg?v=1',
    // Three cohesive storybook ghost archetypes: [0] Wisp, [1] Trickster, [2] Ward Spirit
    ghostVariants: [
        'assets/Ghostly_spirit_sprite_illustration_181de65a (1).jpg?v=1',
        'assets/Ghostly_spirit_sprite_illustration_b46ceec6 (1).jpg?v=1',
        'assets/ghost-ward-v2.png?v=1'
    ],
    bossWardWraith: 'assets/boss-ward-wraith-v2.png?v=1',
    bossPhantomWeaver: 'assets/boss-phantom-weaver-v2.png?v=1',
    bossSoulWarden: 'assets/boss-soul-warden-v2.png?v=1',
    bossFrames: {
        WARD_WRAITH: {
            idle: ['assets/boss-ward-wraith-v2.png?v=1']
        },
        PHANTOM_WEAVER: {
            idle: ['assets/boss-phantom-weaver-v2.png?v=1']
        },
        SOUL_WARDEN: {
            idle: ['assets/boss-soul-warden-v2.png?v=1']
        }
    }
};

const SCROLL_MAX_SPEED = 145; // px/s when advancing between waves
const BOSS_TRANSITION_DURATION = 1.2; // seconds for atmospheric transition
const BOSS_SHIELD_COST = 0; // Cooldown-based Parry Shield (no Ult cost)
const BOSS_SHIELD_COOLDOWN = 2.6; // seconds between shield activations
const BOSS_SHIELD_DURATION = 1.35; // seconds active parry window

// Three cohesive storybook ghost archetypes
const GHOST_ARCHETYPES = {
    wisp: {
        id: 'wisp',
        variantIndex: 0,
        speedMult: 1.16,
        sealCount: 1,
        size: 92,
        radius: 35,
        bobSpeed: 4.8,
        bobAmp: 5.5,
        weaveAmp: 0,
        weaveSpeed: 0,
        ultGain: 10,
        points: 100,
        burstColor: '#67e8f9',
        auraColor: 'rgba(103, 232, 249, 0.35)'
    },
    trickster: {
        id: 'trickster',
        variantIndex: 1,
        speedMult: 0.94,
        sealCount: 2,
        size: 102,
        radius: 38,
        bobSpeed: 4.2,
        bobAmp: 4.8,
        weaveAmp: 22,
        weaveSpeed: 2.6,
        ultGain: 13,
        points: 160,
        burstColor: '#d8b4fe',
        auraColor: 'rgba(192, 132, 252, 0.38)'
    },
    ward: {
        id: 'ward',
        variantIndex: 2,
        speedMult: 0.72,
        sealCount: 3,
        size: 118,
        radius: 44,
        bobSpeed: 3.3,
        bobAmp: 4.0,
        weaveAmp: 0,
        weaveSpeed: 0,
        ultGain: 16,
        points: 240,
        burstColor: '#e6b65c',
        auraColor: 'rgba(230, 182, 92, 0.42)'
    }
};

export const STAGES = [
    {
        id: 1,
        name: 'Moonlit Cloister',
        skySplitRatio: 0.375,
        sealLength: 2,
        bossSealLength: 3,
        targetKills: 26,
        wavePlan: [
            ['wisp', 'wisp', 'wisp', 'wisp', 'wisp'],
            ['wisp', 'wisp', 'wisp', 'wisp', 'trickster', 'trickster'],
            ['wisp', 'wisp', 'trickster', 'trickster', 'wisp', 'wisp', 'ward'],
            ['wisp', 'trickster', 'wisp', 'trickster', 'ward', 'wisp', 'trickster', 'wisp']
        ],
        scrollingWaves: [5, 6, 7, 8],
        spawnInterval: 0.72,
        baseSpeed: 54,
        tint: 'rgba(19, 14, 28, 0.16)',
        bossTint: 'rgba(30, 18, 38, 0.38)',
        bossEmberColor: '#e6b65c',
        elite: {
            type: 'WARD_WRAITH',
            name: 'Ward Wraith',
            hp: 4,
            radius: 74,
            speedMult: 0.68,
            ringColor: '#e6b65c',
            points: 520,
            mechanic: 'ward'
        }
    },
    {
        id: 2,
        name: 'Forbidden Archive',
        skySplitRatio: 0,
        sealLength: 3,
        bossSealLength: 3,
        targetKills: 30,
        wavePlan: [
            ['wisp', 'wisp', 'wisp', 'wisp', 'trickster', 'trickster'],
            ['wisp', 'wisp', 'trickster', 'trickster', 'ward', 'wisp', 'trickster'],
            ['trickster', 'trickster', 'wisp', 'wisp', 'ward', 'wisp', 'trickster', 'wisp'],
            ['ward', 'trickster', 'wisp', 'wisp', 'ward', 'trickster', 'wisp', 'trickster', 'wisp']
        ],
        scrollingWaves: [6, 7, 8, 9],
        spawnInterval: 0.68,
        baseSpeed: 60,
        tint: 'rgba(14, 22, 38, 0.22)',
        bossTint: 'rgba(12, 28, 44, 0.44)',
        bossEmberColor: '#7fd8e8',
        elite: {
            type: 'PHANTOM_WEAVER',
            name: 'Phantom Weaver',
            hp: 5,
            radius: 78,
            speedMult: 0.74,
            ringColor: '#7fd8e8',
            points: 680,
            mechanic: 'twin_volley'
        }
    },
    {
        id: 3,
        name: 'Bell Tower Spire',
        skySplitRatio: 0.365,
        sealLength: 3,
        bossSealLength: 4,
        targetKills: 34,
        wavePlan: [
            ['wisp', 'wisp', 'trickster', 'trickster', 'wisp', 'wisp', 'ward'],
            ['trickster', 'wisp', 'wisp', 'trickster', 'ward', 'wisp', 'trickster', 'wisp'],
            ['ward', 'wisp', 'trickster', 'ward', 'wisp', 'trickster', 'wisp', 'wisp', 'trickster'],
            ['ward', 'trickster', 'wisp', 'wisp', 'trickster', 'ward', 'wisp', 'wisp', 'trickster', 'ward']
        ],
        scrollingWaves: [7, 8, 9, 10],
        spawnInterval: 0.62,
        baseSpeed: 64,
        tint: 'rgba(30, 14, 22, 0.22)',
        bossTint: 'rgba(42, 14, 22, 0.46)',
        bossEmberColor: '#e87a6b',
        elite: {
            type: 'SOUL_WARDEN',
            name: 'Soul Warden',
            hp: 6,
            radius: 82,
            speedMult: 0.64,
            ringColor: '#e87a6b',
            points: 900,
            mechanic: 'summon_chant'
        }
    }
];

const BULLET_TIME_SCALE = 0.08;
const ULT_DURATION_SEC = 3.5;

/**
 * 載入圖片，並透過邊緣泛洪 (Edge Flood-Fill) 去除外部純白背景，
 * 同時完整保留角色內部的高光（例如魔杖水晶與幽靈雙眼）
 */
function loadImageWithChromaKey(src, removeWhiteBg = false) {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            if (!removeWhiteBg) {
                resolve(img);
                return;
            }
            try {
                const w = img.naturalWidth || img.width;
                const h = img.naturalHeight || img.height;
                const offscreen = document.createElement('canvas');
                offscreen.width = w;
                offscreen.height = h;
                const octx = offscreen.getContext('2d', { willReadFrequently: true });
                octx.drawImage(img, 0, 0);

                const imgData = octx.getImageData(0, 0, w, h);
                const d = imgData.data;
                const total = w * h;
                const visited = new Uint8Array(total);
                const queue = new Int32Array(total);
                let head = 0;
                let tail = 0;

                const isNearWhite = (idx) => {
                    const p = idx * 4;
                    const r = d[p];
                    const g = d[p + 1];
                    const b = d[p + 2];
                    const maxC = Math.max(r, g, b);
                    const minC = Math.min(r, g, b);
                    return r > 232 && g > 232 && b > 232 && (maxC - minC) < 22;
                };

                const pushIfBg = (x, y) => {
                    const idx = y * w + x;
                    if (!visited[idx] && isNearWhite(idx)) {
                        visited[idx] = 1;
                        queue[tail++] = idx;
                    }
                };

                for (let x = 0; x < w; x++) {
                    pushIfBg(x, 0);
                    pushIfBg(x, h - 1);
                }
                for (let y = 1; y < h - 1; y++) {
                    pushIfBg(0, y);
                    pushIfBg(w - 1, y);
                }

                while (head < tail) {
                    const idx = queue[head++];
                    d[idx * 4 + 3] = 0;
                    const x = idx % w;
                    const y = (idx - x) / w;
                    if (x > 0) pushIfBg(x - 1, y);
                    if (x < w - 1) pushIfBg(x + 1, y);
                    if (y > 0) pushIfBg(x, y - 1);
                    if (y < h - 1) pushIfBg(x, y + 1);
                }

                // 邊緣柔化羽化（僅針對緊鄰透明背景的淺灰白像素）
                for (let y = 1; y < h - 1; y++) {
                    for (let x = 1; x < w - 1; x++) {
                        const idx = y * w + x;
                        if (visited[idx]) continue;
                        if (
                            visited[idx - 1] || visited[idx + 1] ||
                            visited[idx - w] || visited[idx + w]
                        ) {
                            const p = idx * 4;
                            const r = d[p];
                            const g = d[p + 1];
                            const b = d[p + 2];
                            const avg = (r + g + b) / 3;
                            const sat = Math.max(r, g, b) - Math.min(r, g, b);
                            if (avg > 205 && sat < 24) {
                                const factor = Math.max(0, Math.min(1, (242 - avg) / 37));
                                d[p + 3] = Math.round(d[p + 3] * factor);
                            }
                        }
                    }
                }

                octx.putImageData(imgData, 0, 0);
                resolve(offscreen);
            } catch (err) {
                console.warn(`[Assets] Chroma key failed for ${src}, using original image:`, err);
                resolve(img);
            }
        };
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

/**
 * 將去背後的角色精靈圖依實際不透明像素邊界進行等比例校準，
 * 讓所有動作幀的「腳底著地基線」與「水平重心」完全一致，消除換幀抖動。
 */
function normalizeSpriteToBaseline(sourceCanvas, targetHeightRatio = 0.84, baselineRatio = 0.92) {
    if (!sourceCanvas || !sourceCanvas.getContext) return sourceCanvas;
    try {
        const w = sourceCanvas.width;
        const h = sourceCanvas.height;
        const sctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
        const { data } = sctx.getImageData(0, 0, w, h);

        let minX = w;
        let maxX = -1;
        let minY = h;
        let maxY = -1;

        for (let y = 0; y < h; y++) {
            const rowOffset = y * w;
            for (let x = 0; x < w; x++) {
                if (data[(rowOffset + x) * 4 + 3] > 28) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (maxX <= minX || maxY <= minY) return sourceCanvas;

        const cropW = maxX - minX + 1;
        const cropH = maxY - minY + 1;
        const targetH = h * targetHeightRatio;
        const scale = Math.min(targetH / cropH, (w * 0.9) / cropW);
        const drawW = cropW * scale;
        const drawH = cropH * scale;
        const drawX = (w - drawW) * 0.5;
        const drawY = h * baselineRatio - drawH;

        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        const octx = out.getContext('2d');
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(sourceCanvas, minX, minY, cropW, cropH, drawX, drawY, drawW, drawH);
        return out;
    } catch (_) {
        return sourceCanvas;
    }
}

/**
 * 將 4x2 連貫跑步精靈表（去背後）以「統一縮放比例 + 水平重心對齊 + 保留原圖自然高低起伏」
 * 切片成 8 張對齊的畫布，避免單張獨立正規化導致頭部忽大忽小或吃掉騰空高度。
 */
function sliceRunSpriteSheet(
    sheetCanvas,
    outSize = 384,
    targetHeightRatio = 0.84,
    baselineRatio = 0.92
) {
    if (!sheetCanvas || !sheetCanvas.getContext) return [];
    try {
        const w = sheetCanvas.width;
        const h = sheetCanvas.height;
        const sctx = sheetCanvas.getContext('2d', { willReadFrequently: true });
        const { data } = sctx.getImageData(0, 0, w, h);

        // 依實測純白間隙比例切分（避免邊緣魔杖星光被誤切）
        const colSplits = [0, 348 / 1344, 682 / 1344, 1008 / 1344, 1].map((r) => Math.round(r * w));
        const rowSplits = [0, 376 / 756, 1].map((r) => Math.round(r * h));

        const cells = [];
        // Slice only Row 0 (4 crisp distinct frames) to avoid near-duplicate jitter from Row 1
        for (let row = 0; row < 1; row++) {
            const y0 = rowSplits[row];
            const y1 = rowSplits[row + 1];
            for (let col = 0; col < 4; col++) {
                const x0 = colSplits[col];
                const x1 = colSplits[col + 1];

                let minX = x1;
                let maxX = x0 - 1;
                let minY = y1;
                let maxY = y0 - 1;
                let sumX = 0;
                let count = 0;

                for (let y = y0; y < y1; y++) {
                    const rowOffset = y * w;
                    for (let x = x0; x < x1; x++) {
                        if (data[(rowOffset + x) * 4 + 3] > 28) {
                            if (x < minX) minX = x;
                            if (x > maxX) maxX = x;
                            if (y < minY) minY = y;
                            if (y > maxY) maxY = y;
                            sumX += x;
                            count++;
                        }
                    }
                }

                if (count > 0 && maxX > minX && maxY > minY) {
                    cells.push({
                        row,
                        col,
                        minX,
                        maxX,
                        minY,
                        maxY,
                        cropW: maxX - minX + 1,
                        cropH: maxY - minY + 1,
                        centroidX: sumX / count
                    });
                }
            }
        }

        if (cells.length === 0) return [];

        const rowGroundY = [0, 0];
        for (const c of cells) {
            if (c.maxY > rowGroundY[c.row]) rowGroundY[c.row] = c.maxY;
        }

        const maxH = Math.max(...cells.map((c) => c.cropH));
        const maxW = Math.max(...cells.map((c) => c.cropW));
        const scale = Math.min((outSize * targetHeightRatio) / maxH, (outSize * 0.94) / maxW);

        return cells.map((c) => {
            const out = document.createElement('canvas');
            out.width = outSize;
            out.height = outSize;
            const octx = out.getContext('2d');
            octx.imageSmoothingEnabled = true;
            octx.imageSmoothingQuality = 'high';

            const drawW = c.cropW * scale;
            const drawH = c.cropH * scale;
            const rawX = outSize * 0.5 - (c.centroidX - c.minX) * scale;
            const drawX = Math.max(2, Math.min(outSize - drawW - 2, rawX));
            const drawY = outSize * baselineRatio - (rowGroundY[c.row] - c.minY) * scale;

            octx.drawImage(sheetCanvas, c.minX, c.minY, c.cropW, c.cropH, drawX, drawY, drawW, drawH);
            return out;
        });
    } catch (_) {
        return [];
    }
}

/**
 * 將橫向捲軸背景圖轉換為「左右完全無縫」的單向循環畫布：
 * 擷取最右側約 8% 寬度，以 smoothstep 羽化重疊融合至左側，
 * 讓 x = 0 與 x = width 像素完全連續，消除接縫與鏡像對稱感。
 */
function makeSeamlessHorizontalCanvas(img, blendRatio = 0.08) {
    if (!img || !img.width || !img.height) return img;
    try {
        const w = img.width;
        const h = img.height;
        const blendW = Math.max(16, Math.min(Math.floor(w * 0.2), Math.round(w * blendRatio)));
        const tileW = w - blendW;
        if (tileW <= 64) return img;

        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = w;
        srcCanvas.height = h;
        const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
        sctx.drawImage(img, 0, 0, w, h);

        const leftData = sctx.getImageData(0, 0, blendW, h);
        const rightData = sctx.getImageData(tileW, 0, blendW, h);
        const ld = leftData.data;
        const rd = rightData.data;

        for (let y = 0; y < h; y++) {
            const rowOff = y * blendW;
            for (let x = 0; x < blendW; x++) {
                const u = x / blendW;
                const t = u * u * (3 - 2 * u); // smoothstep: 0 at x=0 (matches right edge), 1 at x=blendW
                const invT = 1 - t;
                const p = (rowOff + x) * 4;
                ld[p] = Math.round(rd[p] * invT + ld[p] * t);
                ld[p + 1] = Math.round(rd[p + 1] * invT + ld[p + 1] * t);
                ld[p + 2] = Math.round(rd[p + 2] * invT + ld[p + 2] * t);
                ld[p + 3] = 255;
            }
        }

        const out = document.createElement('canvas');
        out.width = tileW;
        out.height = h;
        const octx = out.getContext('2d');
        octx.drawImage(srcCanvas, 0, 0, tileW, h, 0, 0, tileW, h);
        octx.putImageData(leftData, 0, 0);
        return out;
    } catch (_) {
        return img;
    }
}

export class MagicCatGame {
    constructor(canvas, callbacks = {}) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.callbacks = callbacks;

        this.state = GAME_STATES.MENU;
        this._pausedFromState = null;
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);

        // 時間縮放係數（1.0 正常 / 0.08 極致慢放）
        this.timeScale = 1.0;
        this.worldTime = 0;
        this.realTime = 0;
        this._lastFrameTime = 0;
        this._rafId = null;

        // 遊戲數值
        this.score = 0;
        this.bestScore = Number(localStorage.getItem('magic_cat_best_score') || 0);
        this.hp = 5;
        this.maxHp = 5;
        this.combo = 0;
        this.maxCombo = 0;
        this.stageIndex = 0;
        this.wave = 1;
        this.kills = 0;
        this.stageSpawned = 0;
        this.stageKills = 0;
        this.stageTargetKills = STAGES[0].targetKills;
        this.stageWaveIndex = 0;
        this.stageTotalWaves = (STAGES[0].scrollingWaves || []).length || 3;
        this.ultCharge = 0; // 0 ~ 100
        this._ultReadyNotified = false;

        // 實體集合
        this.ghosts = [];
        this.projectiles = [];
        this.bossProjectiles = [];
        this.worldParticles = [];   // 受 timeScale 影響的世界粒子
        this.fxParticles = [];      // 受 realDt 影響的大招/墨水/衝擊波特效
        this.shockwaves = [];
        this.lightnings = [];
        this.floatingTexts = [];
        this.stars = [];

        // 生成計時器
        this.spawnTimer = 1.0;
        this.catRecoil = 0;
        this.catCastGlow = 0;
        this.catFacingRight = true;
        this.shieldTimer = 0;
        this.shieldCooldown = 0;
        this.shieldFlash = 0;
        this.shieldWarningTimer = 0;
        this.hitstopTimer = 0;
        this.lastDetectedGesture = null;
        this.lastDetectedGestureTimer = 0;
        this._flashCanvas = document.createElement('canvas');
        this._flashCtx = this._flashCanvas.getContext('2d');
        this.catAnim = {
            pose: 'idle',
            currentFrame: null,
            prevFrame: null,
            currentFlip: false,
            prevFlip: false,
            blend: 1,
            blendDuration: 0.08,
            castTimer: 0,
            lastStepIndex: -1
        };
        this.screenShake = 0;
        this.screenShakeEnabled = true;
        this.damageFlash = 0;

        // 普攻結印手勢序列（顯示於魔法貓正下方，Wave 1-2 為 2 個，Wave 3+ 為 3 個）
        this.sealSequence = [];
        this.sealProgress = 0;
        this.sealShake = 0;
        this.sealCompleteFlash = 0;
        this._lastMatchedGesture = null;
        this._lastMatchTime = 0;

        // 大招子彈時間狀態（使用真實時間 realDt）
        this.ultTimeLeft = 0;
        this.ultDuration = ULT_DURATION_SEC;
        this.ultTimerStarted = false;
        this.activeTemplate = null;
        this.lastTemplateId = null;
        this.projectedRune = null;
        this.strokeCollector = new SpellStrokeCollector();
        this.mousePos = { x: 0, y: 0 };

        // 兩階段關卡架構狀態 (SCROLLING_STAGE -> BOSS_TRANSITION -> BOSS_STAGE)
        this.stagePhase = STAGE_PHASES.SCROLLING_STAGE;
        this.scrollState = 'ADVANCING'; // 'ADVANCING' | 'ENGAGED'
        this.scrollX = 0;
        this.scrollSpeed = 0;
        this.walkCycle = 0;
        this.bossTransitionTimer = 0;
        this.bossTransitionSwapped = false;
        this.bossBannerAlpha = 0;
        this.boss = null;
        this.bossDefeated = false;
        this.stageClearPending = false;
        this.stageClearDelayTimer = 0;

        // 美術素材（若未放入則為 null，自動走向量 Fallback）
        this.assets = {
            scrollingBg: null,
            bossBg: null,
            bg: null,
            cat: null,
            catFrames: null,
            ghost: null,
            ghostVariants: [],
            bosses: {},
            loaded: false
        };

        this._initStars();
        this._resize();
        this._bindEvents();
        this._loadAssets();
    }

    async _loadBossAnimSets(baseBosses) {
        const sets = {};
        const entries = Object.entries(ASSETS.bossFrames || {});
        await Promise.all(
            entries.map(async ([key, cfg]) => {
                const baseImg = baseBosses[key] || null;
                const extraIdle = cfg.idle?.[1]
                    ? await loadImageWithChromaKey(cfg.idle[1], false)
                    : null;
                const windupImg = cfg.windup
                    ? await loadImageWithChromaKey(cfg.windup, false)
                    : null;
                const attackImg = cfg.attack
                    ? await loadImageWithChromaKey(cfg.attack, false)
                    : null;
                sets[key] = {
                    idle: [baseImg, extraIdle].filter(Boolean),
                    windup: windupImg || baseImg,
                    attack: attackImg || windupImg || baseImg
                };
            })
        );
        return sets;
    }

    async _loadAssets() {
        const cf = ASSETS.catFrames || {};
        const sbgs = ASSETS.scrollingBgs || [ASSETS.scrollingBg];
        const [
            scrollingBg1,
            scrollingBg2,
            scrollingBg3,
            bossBg,
            cat,
            catRunSheet,
            catStand,
            catStep,
            catRunA,
            catRunB,
            catPassA,
            catContactB,
            catStrideB,
            catPassB,
            catCast,
            ghost,
            ghostAlt1,
            ghostAlt2,
            bossWardWraith,
            bossPhantomWeaver,
            bossSoulWarden
        ] = await Promise.all([
            sbgs[0] ? loadImageWithChromaKey(sbgs[0], false) : Promise.resolve(null),
            sbgs[1] ? loadImageWithChromaKey(sbgs[1], false) : Promise.resolve(null),
            sbgs[2] ? loadImageWithChromaKey(sbgs[2], false) : Promise.resolve(null),
            loadImageWithChromaKey(ASSETS.bossBg, false),
            loadImageWithChromaKey(ASSETS.cat, true),
            cf.runSheet ? loadImageWithChromaKey(cf.runSheet, true) : Promise.resolve(null),
            cf.stand ? loadImageWithChromaKey(cf.stand, true) : Promise.resolve(null),
            cf.step ? loadImageWithChromaKey(cf.step, true) : Promise.resolve(null),
            cf.runA ? loadImageWithChromaKey(cf.runA, true) : Promise.resolve(null),
            cf.runB ? loadImageWithChromaKey(cf.runB, true) : Promise.resolve(null),
            cf.passA ? loadImageWithChromaKey(cf.passA, true) : Promise.resolve(null),
            cf.contactB ? loadImageWithChromaKey(cf.contactB, true) : Promise.resolve(null),
            cf.strideB ? loadImageWithChromaKey(cf.strideB, true) : Promise.resolve(null),
            cf.passB ? loadImageWithChromaKey(cf.passB, true) : Promise.resolve(null),
            cf.cast ? loadImageWithChromaKey(cf.cast, true) : Promise.resolve(null),
            ASSETS.ghostVariants?.[0]
                ? loadImageWithChromaKey(ASSETS.ghostVariants[0], true)
                : Promise.resolve(null),
            ASSETS.ghostVariants?.[1]
                ? loadImageWithChromaKey(ASSETS.ghostVariants[1], true)
                : Promise.resolve(null),
            ASSETS.ghostVariants?.[2]
                ? loadImageWithChromaKey(ASSETS.ghostVariants[2], true)
                : Promise.resolve(null),
            loadImageWithChromaKey(ASSETS.bossWardWraith, true),
            loadImageWithChromaKey(ASSETS.bossPhantomWeaver, true),
            loadImageWithChromaKey(ASSETS.bossSoulWarden, true)
        ]);
        // 背景載入自訓 28x28 大招符咒 MLP 權重（載入失敗會自動退回純幾何評分）
        loadSpellMlpModel('./model/spell_mlp.json');
        const baseBosses = {
            WARD_WRAITH: bossWardWraith,
            PHANTOM_WEAVER: bossPhantomWeaver,
            SOUL_WARDEN: bossSoulWarden
        };
        const bossAnimSets = await this._loadBossAnimSets(baseBosses);
        const ghostVariants = [ghost, ghostAlt1, ghostAlt2];
        const seamlessBgs = [scrollingBg1, scrollingBg2, scrollingBg3].map((img) =>
            img ? makeSeamlessHorizontalCanvas(img, 0.08) : null
        );
        const fallbackScrolling = seamlessBgs[0] || bossBg;
        this.assets = {
            scrollingBg: fallbackScrolling,
            scrollingBgs: seamlessBgs.map((img) => img || fallbackScrolling),
            bossBg,
            bg: bossBg,
            cat: normalizeSpriteToBaseline(cat),
            catFrames: {
                runSheet: sliceRunSpriteSheet(catRunSheet),
                stand: normalizeSpriteToBaseline(catStand),
                step: normalizeSpriteToBaseline(catStep),
                runA: normalizeSpriteToBaseline(catRunA),
                runB: normalizeSpriteToBaseline(catRunB),
                passA: normalizeSpriteToBaseline(catPassA),
                contactB: normalizeSpriteToBaseline(catContactB),
                strideB: normalizeSpriteToBaseline(catStrideB),
                passB: normalizeSpriteToBaseline(catPassB),
                cast: normalizeSpriteToBaseline(catCast)
            },
            ghost,
            ghostVariants,
            bosses: baseBosses,
            bossAnimSets,
            loaded: true
        };
    }

    _initStars() {
        this.stars = Array.from({ length: 75 }, () => ({
            x: Math.random(),
            y: Math.random(),
            r: 0.7 + Math.random() * 1.9,
            phase: Math.random() * Math.PI * 2,
            speed: 0.8 + Math.random() * 1.8
        }));
    }

    _resize() {
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        this.canvas.width = Math.floor(this.width * this.dpr);
        this.canvas.height = Math.floor(this.height * this.dpr);
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

        if (this.state === GAME_STATES.ULT_CASTING && this.activeTemplate) {
            const runeSize = Math.min(this.width, this.height) * 0.48;
            this.projectedRune = projectTemplateToScreen(
                this.activeTemplate,
                this.width / 2,
                this.height / 2,
                runeSize
            );
        }
    }

    _bindEvents() {
        window.addEventListener('resize', () => this._resize());

        // 右鍵啟動大招（阻止瀏覽器預設右鍵選單）
        this.canvas.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (this.state === GAME_STATES.PLAYING) {
                this.tryTriggerUltimate('mouse_right');
            }
        });

        const getPoint = (e) => {
            const rect = this.canvas.getBoundingClientRect();
            return { x: e.clientX - rect.left, y: e.clientY - rect.top };
        };

        // 滑鼠左鍵描繪符咒
        this.canvas.addEventListener('pointerdown', (e) => {
            if (e.button === 2) return;
            const pt = getPoint(e);
            this.mousePos = pt;
            if (this.state === GAME_STATES.ULT_CASTING) {
                this.canvas.setPointerCapture(e.pointerId);
                this.ultTimerStarted = true;
                this.strokeCollector.begin(pt.x, pt.y);
                this._spawnInkSpark(pt.x, pt.y, 4);
                audioManager.playInkTickSFX(0.1);
                this._emitHud();
            }
        });

        this.canvas.addEventListener('pointermove', (e) => {
            const pt = getPoint(e);
            this.mousePos = pt;
            if (this.state === GAME_STATES.ULT_CASTING && this.strokeCollector.isDrawing) {
                if (this.strokeCollector.add(pt.x, pt.y)) {
                    this._spawnInkSpark(pt.x, pt.y, 2);
                    const progress = Math.min(1, this.strokeCollector.points.length / 65);
                    audioManager.playInkTickSFX(progress);
                }
            }
        });

        const finishStroke = () => {
            if (this.state === GAME_STATES.ULT_CASTING && this.strokeCollector.isDrawing) {
                this.strokeCollector.end();
                this._resolveUltimate();
            }
        };

        this.canvas.addEventListener('pointerup', finishStroke);
        this.canvas.addEventListener('pointercancel', finishStroke);
    }

    startLoop() {
        if (this._rafId) cancelAnimationFrame(this._rafId);
        this._lastFrameTime = performance.now();
        const loop = (now) => {
            const realDt = Math.min(0.05, Math.max(0.001, (now - this._lastFrameTime) / 1000));
            this._lastFrameTime = now;
            this._update(realDt);
            this._render();
            this._rafId = requestAnimationFrame(loop);
        };
        this._rafId = requestAnimationFrame(loop);
    }

    getCurrentStage() {
        return STAGES[this.stageIndex] || STAGES[0];
    }

    isScrollingLayout() {
        if (this.state === GAME_STATES.MENU) return false;
        return (
            this.stagePhase === STAGE_PHASES.SCROLLING_STAGE ||
            (this.stagePhase === STAGE_PHASES.BOSS_TRANSITION && !this.bossTransitionSwapped)
        );
    }

    getCatAnchor() {
        // Grounded squarely on the stone walkway in the center of the arena
        const walkwayY = Math.min(Math.round(this.height * 0.855) - 68, this.height - 96);
        return {
            x: Math.round(this.width * 0.5),
            y: walkwayY
        };
    }

    getCatWandTip() {
        const { x: cx, y: cy } = this.getCatAnchor();
        const dir = this.catFacingRight === false ? -1 : 1;
        const pose = this.catAnim?.pose || 'idle';
        if (pose === 'cast' && this.assets.catFrames?.cast) {
            return { x: cx + 52 * dir, y: cy - 30 };
        }
        return {
            x: cx + 48 * dir,
            y: cy - 32
        };
    }

    _getPrimaryTarget() {
        const { x: cx, y: cy } = this.getCatAnchor();
        let target = null;
        let minDist = Infinity;

        for (const g of this.ghosts) {
            if (g.dead) continue;
            if (g.hp - g.incomingDamage <= 0) continue;
            const d = Math.hypot(g.x - cx, g.y - cy);
            if (d < minDist) {
                minDist = d;
                target = g;
            }
        }
        return target;
    }

    startNewGame(startStageIndex = 0) {
        this.score = 0;
        this.hp = this.maxHp;
        this.combo = 0;
        this.maxCombo = 0;
        this.kills = 0;
        this.ultCharge = 0;
        this._ultReadyNotified = false;

        this.startStage(startStageIndex, true);
    }

    startStage(stageIndex, isFreshRun = false) {
        this.stageIndex = Math.max(0, Math.min(STAGES.length - 1, stageIndex));
        const stage = this.getCurrentStage();
        this.wave = stage.id;
        this.stageSpawned = 0;
        this.stageKills = 0;
        this.stageTargetKills = stage.targetKills;
        this.stageWaveIndex = 0;
        this.stageTotalWaves = (stage.scrollingWaves || []).length || 3;

        // 進入關卡時預設從橫向推進階段 (SCROLLING_STAGE) 開始
        this.stagePhase = STAGE_PHASES.SCROLLING_STAGE;
        this.scrollState = 'ADVANCING';
        this.scrollX = 0;
        this.scrollSpeed = SCROLL_MAX_SPEED;
        this.walkCycle = 0;
        if (this.catAnim) {
            this.catAnim.castTimer = 0;
        }
        this.bossTransitionTimer = 0;
        this.bossTransitionSwapped = false;
        this.bossBannerAlpha = 0;
        this.boss = null;
        this.bossDefeated = false;
        this.stageClearPending = false;
        this.stageClearDelayTimer = 0;

        this.ghosts = [];
        this.projectiles = [];
        this.bossProjectiles = [];
        this.worldParticles = [];
        this.fxParticles = [];
        this.shockwaves = [];
        this.lightnings = [];
        this.floatingTexts = [];

        this.timeScale = 1.0;
        this.spawnTimer = 0.75;
        this.screenShake = 0;
        this.damageFlash = 0;
        this.shieldTimer = 0;
        this.shieldCooldown = 0;
        this.shieldFlash = 0;
        this.shieldWarningTimer = 0;
        this.hitstopTimer = 0;
        this.lastDetectedGesture = null;
        this.lastDetectedGestureTimer = 0;
        this.sealShake = 0;
        this.sealCompleteFlash = 0;
        this._lastMatchedGesture = null;
        this._lastMatchTime = 0;
        this._generateSealSequence();
        this.ultTimerStarted = false;
        this.strokeCollector.reset();

        this._pausedFromState = null;
        this._setState(GAME_STATES.PLAYING);
        audioManager.setBulletTime(false);
        audioManager.startStageBGM();

        const bannerText = `Stage ${stage.id} · ${stage.name}`;
        this._addFloatingText(this.width / 2, this.height * 0.22, bannerText, '#e6b65c', 24);
        if (!isFreshRun) {
            this.ultCharge = Math.min(100, this.ultCharge + 15);
        }
        this._emitHud();
    }

    advanceToNextStage() {
        if (this.stageIndex + 1 < STAGES.length) {
            this.startStage(this.stageIndex + 1, false);
        }
    }

    // Generate a seal sequence of `count` gestures with no consecutive duplicates
    _generateSealList(count, forcedFirst = null) {
        const basePool = GESTURE_IDS;
        const seq = [];
        for (let i = 0; i < count; i++) {
            if (i === 0 && forcedFirst && basePool.includes(forcedFirst)) {
                seq.push(forcedFirst);
                continue;
            }
            const forbidden = i > 0 ? seq[i - 1] : null;
            const pool = basePool.filter((id) => id !== forbidden);
            seq.push(pool[Math.floor(Math.random() * pool.length)]);
        }
        return seq;
    }

    _generateSealSequence() {
        const seq = this._generateSealList(this.getCurrentStage().sealLength || 2, null);
        this.sealSequence = seq;
        this.sealProgress = 0;
    }

    returnToMenu() {
        this._pausedFromState = null;
        this.stageClearPending = false;
        this.stageClearDelayTimer = 0;
        this.timeScale = 1.0;
        this.ultTimerStarted = false;
        this.strokeCollector.reset();
        audioManager.setBulletTime(false);
        audioManager.startHomeBGM();
        this._setState(GAME_STATES.MENU);
    }

    pauseGame() {
        if (this.state !== GAME_STATES.PLAYING && this.state !== GAME_STATES.ULT_CASTING) {
            return false;
        }
        this._pausedFromState = this.state;
        audioManager.stopBGM();
        this._setState(GAME_STATES.PAUSED);
        return true;
    }

    resumeGame() {
        if (this.state !== GAME_STATES.PAUSED) {
            return false;
        }
        const prevState = this._pausedFromState || GAME_STATES.PLAYING;
        this._pausedFromState = null;
        if (this.stagePhase === STAGE_PHASES.BOSS_STAGE) {
            audioManager.startBossBGM();
        } else if (this.stagePhase === STAGE_PHASES.SCROLLING_STAGE) {
            audioManager.startStageBGM();
        }
        this._setState(prevState);
        this._emitHud();
        return true;
    }

    togglePause() {
        if (this.state === GAME_STATES.PAUSED) {
            return this.resumeGame();
        }
        return this.pauseGame();
    }

    _setState(nextState) {
        this.state = nextState;
        if (this.callbacks.onStateChange) {
            this.callbacks.onStateChange(nextState);
        }
    }

    _emitHud() {
        if (this.callbacks.onHudUpdate) {
            const stage = this.getCurrentStage();
            const activeBoss = this.boss && !this.boss.dead
                ? {
                    name: this.boss.eliteName || stage.elite.name,
                    hp: this.boss.hp,
                    maxHp: this.boss.maxHp,
                    ringColor: this.boss.ringColor || '#d4ae62'
                }
                : null;
            this.callbacks.onHudUpdate({
                score: this.score,
                bestScore: this.bestScore,
                hp: this.hp,
                maxHp: this.maxHp,
                combo: this.combo,
                wave: stage.id,
                stage,
                stagePhase: this.stagePhase,
                scrollState: this.scrollState,
                stageKills: this.stageKills,
                stageTargetKills: this.stageTargetKills,
                stageWaveIndex: this.stageWaveIndex,
                stageTotalWaves: this.stageTotalWaves,
                boss: activeBoss,
                bossApproaching: this.stagePhase === STAGE_PHASES.BOSS_TRANSITION,
                ultCharge: Math.min(100, Math.round(this.ultCharge)),
                ultReady: this.ultCharge >= 100,
                ultTimeLeft: this.ultTimeLeft,
                ultDuration: this.ultDuration,
                ultTimerStarted: this.ultTimerStarted,
                activeTemplate: this.activeTemplate
            });
        }
    }

    // Receive hand-sign gesture input: matches ALL on-screen enemies sharing the leading seal!
    handleGestureInput(gestureId, source = 'webcam') {
        if (this.state !== GAME_STATES.PLAYING) return;
        if (this.stagePhase === STAGE_PHASES.BOSS_TRANSITION) return;

        const now = performance.now();

        // Both Fists (FIST) activates the cooldown-based Parry Shield in Boss stage
        if (gestureId === 'FIST') {
            if (this.stagePhase === STAGE_PHASES.BOSS_STAGE) {
                this.tryActivateShield(source);
            }
            return;
        }
        if (!GESTURE_IDS.includes(gestureId)) return;

        // Webcam brief debounce to prevent double-firing the same held gesture
        if (source === 'webcam' && gestureId === this._lastMatchedGesture && now - this._lastMatchTime < 420) {
            return;
        }

        this.lastDetectedGesture = gestureId;
        this.lastDetectedGestureTimer = 0.85;

        // Find all alive on-screen enemies whose active leading seal (or Boss chant seal) matches
        const matches = [];
        for (const g of this.ghosts) {
            if (g.dead) continue;
            if (g.x < -28 || g.x > this.width + 28 || g.y < -28 || g.y > this.height + 28) continue;

            if (g.isBoss && g.chantActive && Array.isArray(g.chantSeals)) {
                const pendingIdx = g.chantPendingIndex ?? g.chantIndex ?? 0;
                if (pendingIdx < g.chantSeals.length && g.chantSeals[pendingIdx] === gestureId) {
                    matches.push({ enemy: g, isChant: true });
                }
                continue;
            }

            if (Array.isArray(g.seals) && g.seals.length > 0) {
                const pendingIdx = g.sealPendingIndex ?? g.sealIndex ?? 0;
                if (pendingIdx < g.seals.length && g.seals[pendingIdx] === gestureId) {
                    matches.push({ enemy: g, isChant: false });
                }
            }
        }

        if (matches.length === 0) {
            if (source !== 'webcam') {
                this.sealShake = 0.22;
                audioManager.playSealMistakeSFX();
            }
            return;
        }

        this._lastMatchedGesture = gestureId;
        this._lastMatchTime = now;

        // Flip Cat toward the primary target hit
        const { x: catCx } = this.getCatAnchor();
        if (matches[0]?.enemy) {
            this.catFacingRight = matches[0].enemy.x >= catCx;
        }
        const wand = this.getCatWandTip();
        const gestureMeta = GESTURES[gestureId] || GESTURES.POINT;

        this.catCastGlow = 0.36;
        this.catRecoil = 1;
        if (this.catAnim) {
            this.catAnim.castTimer = 0.30;
        }

        this.combo += matches.length;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        audioManager.playSealStepSFX(Math.min(2, matches.length - 1));
        audioManager.playSlashSFX(this.combo);

        for (const m of matches) {
            const target = m.enemy;
            if (m.isChant) {
                target.chantPendingIndex = (target.chantPendingIndex ?? target.chantIndex ?? 0) + 1;
            } else {
                target.sealPendingIndex = (target.sealPendingIndex ?? target.sealIndex ?? 0) + 1;
            }
            const boltColor = m.isChant ? '#fb7185' : (gestureMeta.color || '#6EE7F9');
            // Instant Magic Cat Academy energy beam on multi-hits for unmistakable visual punch
            if (matches.length >= 2) {
                this._spawnLightning(wand.x, wand.y, target.x, target.y, boltColor);
            }
            this.projectiles.push({
                x: wand.x,
                y: wand.y,
                target,
                isChantHit: m.isChant,
                color: boltColor,
                accentColor: gestureMeta.color || '#e6b65c',
                speed: 1850,
                trail: []
            });
        }

        // Reward simultaneous multi-hit chains!
        if (matches.length >= 2) {
            const { x: cx, y: cy } = this.getCatAnchor();
            const bonus = (matches.length - 1) * 40;
            this.score += bonus;
            this.ultCharge = Math.min(100, this.ultCharge + 5);
            this._addFloatingText(
                cx + 90,
                cy - 96,
                `CHAIN x${matches.length}! +${bonus}`,
                '#f6d57a',
                21
            );
        }

        this._emitHud();
    }

    // Legacy single-target fire wrapper kept for safety
    _fireBasicAttack(lastGestureId) {
        this.handleGestureInput(lastGestureId, 'manual');
    }

    // Cooldown-based Parry Shield (0% Ult cost) triggered by Both Fists or Space in Boss stage
    tryActivateShield(source = 'webcam') {
        if (this.state !== GAME_STATES.PLAYING) return false;
        if (this.stagePhase !== STAGE_PHASES.BOSS_STAGE) return false;
        if (this.shieldTimer > 0.25) return false;

        const { x: cx, y: cy } = this.getCatAnchor();
        if (this.shieldCooldown > 0) {
            if (this.shieldWarningTimer <= 0) {
                this.shieldWarningTimer = 0.65;
                this._addFloatingText(
                    cx,
                    cy - 90,
                    `Shield Recharging (${this.shieldCooldown.toFixed(1)}s)`,
                    '#e2d9c3',
                    15
                );
            }
            return false;
        }

        this.shieldTimer = BOSS_SHIELD_DURATION;
        this.shieldCooldown = BOSS_SHIELD_COOLDOWN;
        this.shieldFlash = 1.0;
        this.catCastGlow = 0.45;
        this.catRecoil = 0.6;
        if (this.catAnim) {
            this.catAnim.castTimer = 0.28;
        }
        this.shockwaves.push({
            x: cx,
            y: cy,
            r: 28,
            maxR: 112,
            color: '#6EE7F9',
            alpha: 0.9,
            lineWidth: 5
        });
        this._spawnBurst(cx, cy, '#6EE7F9', 16, false);
        audioManager.playShieldSFX();
        this._emitHud();
        return true;
    }

    // 嘗試啟動大招（雙手張開 / 右鍵）
    tryTriggerUltimate() {
        if (this.state !== GAME_STATES.PLAYING) return false;
        if (this.stagePhase === STAGE_PHASES.BOSS_TRANSITION) return false;
        if (this.ultCharge < 100) return false;

        this.activeTemplate = pickRandomSpellTemplate(this.lastTemplateId);
        this.lastTemplateId = this.activeTemplate.id;

        const runeSize = Math.min(this.width, this.height) * 0.48;
        this.projectedRune = projectTemplateToScreen(
            this.activeTemplate,
            this.width / 2,
            this.height / 2,
            runeSize
        );

        this.timeScale = BULLET_TIME_SCALE;
        this.ultTimeLeft = this.ultDuration;
        this.ultTimerStarted = false;
        this.strokeCollector.reset();

        audioManager.setBulletTime(true);
        audioManager.playBulletTimeEnterSFX();

        this._setState(GAME_STATES.ULT_CASTING);
        this._emitHud();
        return true;
    }

    // 結算大招符咒描繪
    _resolveUltimate() {
        if (this.state !== GAME_STATES.ULT_CASTING) return;

        const userPoints = this.strokeCollector.points;
        const result = evaluateSpellDrawing(userPoints, this.activeTemplate);
        const { grade, score } = result;
        const { x: cx, y: cy } = this.getCatAnchor();

        // 恢復正常時間流速與清空蓄力
        this.timeScale = 1.0;
        this.ultCharge = 0;
        this._ultReadyNotified = false;
        this.ultTimerStarted = false;
        this.strokeCollector.reset();
        this.catCastGlow = 0.65;
        this.catRecoil = 1;
        if (this.catAnim) {
            this.catAnim.castTimer = 0.55;
        }

        audioManager.setBulletTime(false);
        audioManager.playUltResultSFX(grade.id);

        let defeatedCount = 0;

        if (grade.id === 'PERFECT') {
            // 完美 (>=88%)：金色閃電全螢幕秒殺普通怪，對 Boss 造成重創 + 高分 + 回 1 血
            this.screenShake = 18;
            this.shockwaves.push({ x: cx, y: cy, r: 20, maxR: Math.max(this.width, this.height), color: '#fde047', alpha: 1, lineWidth: 12 });
            for (const g of this.ghosts) {
                if (g.dead) continue;
                this._spawnLightning(cx, cy - 20, g.x, g.y, '#fde047');
                if (g.isBoss && g.hp > 3) {
                    g.hp -= 3;
                    this._knockbackGhost(g, 220);
                    this._spawnBurst(g.x, g.y, '#fde047', 26, true);
                    this._addFloatingText(g.x, g.y - 38, '-3 HP CRIT!', '#fde047', 20);
                    this._onEliteDamaged(g);
                } else {
                    this._killGhost(g, 150, false);
                    defeatedCount++;
                }
            }
            this.score += 500 + defeatedCount * 40;
            if (this.hp < this.maxHp) {
                this.hp = Math.min(this.maxHp, this.hp + 1);
                this._addFloatingText(cx, cy - 95, t('floatHeal'), '#4ade80', 22);
            }
            this._addFloatingText(cx, cy - 65, '+500 PERFECT BONUS!', '#fde047', 24);
        } else if (grade.id === 'GREAT') {
            // 大成功 (70%~87%)：紫紅衝擊波消滅所有普通幽靈，重創 Boss/菁英
            this.screenShake = 13;
            this.shockwaves.push({ x: cx, y: cy, r: 20, maxR: Math.max(this.width, this.height) * 0.85, color: '#f472b6', alpha: 1, lineWidth: 10 });
            for (const g of this.ghosts) {
                if (g.dead) continue;
                if ((g.isElite || g.isBoss) && g.hp > 2) {
                    g.hp = Math.max(1, g.hp - 2);
                    this._knockbackGhost(g, 240);
                    this._spawnBurst(g.x, g.y, '#f472b6', 18, true);
                    this._addFloatingText(g.x, g.y - 30, t('floatCrit'), '#f472b6', 18);
                    this._onEliteDamaged(g);
                } else {
                    this._killGhost(g, 110, false);
                    defeatedCount++;
                }
            }
            this.score += 220;
        } else if (grade.id === 'GOOD') {
            // 成功 (50%~69%)：青藍魔法震盪清除周圍大範圍並擊退/傷害 Boss
            this.screenShake = 8;
            const clearRadius = Math.min(this.width, this.height) * 0.42;
            this.shockwaves.push({ x: cx, y: cy, r: 20, maxR: clearRadius, color: '#38bdf8', alpha: 1, lineWidth: 8 });
            for (const g of this.ghosts) {
                if (g.dead) continue;
                const d = Math.hypot(g.x - cx, g.y - cy);
                if (g.isBoss) {
                    if (g.hp > 1) {
                        g.hp -= 1;
                        this._knockbackGhost(g, 190);
                        this._spawnBurst(g.x, g.y, '#38bdf8', 16, true);
                    } else {
                        this._killGhost(g, g.points || 400, false);
                        defeatedCount++;
                    }
                } else if (d <= clearRadius && !g.isElite) {
                    this._killGhost(g, 90, false);
                    defeatedCount++;
                } else {
                    this._knockbackGhost(g, 200);
                }
            }
            this.score += 100;
        } else {
            // 失敗 (<50%)：符咒碎裂紫煙與微弱推力
            this.screenShake = 6;
            this._spawnBurst(cx, cy, '#94a3b8', 34, true);
            this._spawnBurst(cx, cy, '#312e81', 22, true);
            for (const g of this.ghosts) {
                if (!g.dead) {
                    this._knockbackGhost(g, 85);
                }
            }
        }

        if (this.score > this.bestScore) {
            this.bestScore = this.score;
            localStorage.setItem('magic_cat_best_score', String(this.bestScore));
        }

        this._pausedFromState = null;
        this._setState(GAME_STATES.PLAYING);
        this._emitHud();

        if (this.callbacks.onUltResolved) {
            this.callbacks.onUltResolved({ ...result, defeatedCount });
        }

        this._checkStageClear();
    }

    _knockbackGhost(g, pushDist) {
        if (this.isScrollingLayout()) {
            g.x = Math.min(this.width - 40, g.x + pushDist);
            return;
        }
        const { x: cx, y: cy } = this.getCatAnchor();
        const ang = Math.atan2(g.y - cy, g.x - cx);
        g.x = Math.max(64, Math.min(this.width - 64, g.x + Math.cos(ang) * pushDist));
        g.y = Math.max(96, Math.min(this.height - 96, g.y + Math.sin(ang) * pushDist));
    }

    _killGhost(g, basePoints = 100, grantUltCharge = true) {
        if (g.dead) return;
        g.dead = true;
        this.kills++;

        if (g.isBoss) {
            this.bossDefeated = true;
            this.boss = null;
            this.screenShake = 16;
            audioManager.stopBGM();
            audioManager.playBossDefeatSFX();
            this.shockwaves.push({
                x: g.x,
                y: g.y,
                r: 20,
                maxR: 320,
                color: g.ringColor || '#d4ae62',
                alpha: 1,
                lineWidth: 10
            });
            // 擊敗 Boss 時一併清除場上殘餘召喚物
            for (const other of this.ghosts) {
                if (!other.dead && other !== g) {
                    other.dead = true;
                    this._spawnBurst(other.x, other.y, '#94a3b8', 12, false);
                }
            }
        } else if (!g.isSummon && this.stagePhase === STAGE_PHASES.SCROLLING_STAGE) {
            this.stageKills = Math.min(this.stageTargetKills, this.stageKills + 1);
        }

        const earned = ((g.isElite || g.isBoss) && g.points ? g.points : basePoints) + Math.min(this.combo, 20) * 10;
        this.score += earned;
        if (this.score > this.bestScore) {
            this.bestScore = this.score;
            localStorage.setItem('magic_cat_best_score', String(this.bestScore));
        }

        if (grantUltCharge) {
            const gain = g.isBoss ? 30 : g.isElite ? 24 : (g.ultGain || 12);
            this.ultCharge = Math.min(100, this.ultCharge + gain);
            if (this.ultCharge >= 100 && !this._ultReadyNotified) {
                this._ultReadyNotified = true;
                audioManager.playShieldSFX();
                this._addFloatingText(this.width / 2, this.height / 2 - 110, t('floatUltReady'), '#d4ae62', 20);
            }
        }

        if (g.isHealer && this.hp < this.maxHp) {
            this.hp = Math.min(this.maxHp, this.hp + 1);
            this._addFloatingText(g.x, g.y - 34, '+1 HP', '#fb7185', 22);
        }

        const burstColor = g.isHealer
            ? '#fb7185'
            : (g.isElite || g.isBoss)
                ? (g.ringColor || '#d4ae62')
                : (g.burstColor || '#94a3b8');
        this._spawnBurst(g.x, g.y, burstColor, g.isBoss ? 40 : g.isElite ? 26 : 16, g.isBoss);
        this._addFloatingText(g.x, g.y - 16, `+${earned}`, '#d4ae62', g.isBoss ? 22 : 17);
    }

    _beginBossTransition() {
        if (this.stagePhase !== STAGE_PHASES.SCROLLING_STAGE) return;
        this.stagePhase = STAGE_PHASES.BOSS_TRANSITION;
        this.bossTransitionTimer = 0;
        this.bossTransitionSwapped = false;
        this.bossBannerAlpha = 1;
        this.scrollState = 'ENGAGED';
        this.projectiles = [];
        this.bossProjectiles = [];
        this.shieldTimer = 0;
        this.shieldFlash = 0;
        audioManager.stopBGM();
        audioManager.playBossIntroSFX();
        this._emitHud();
    }

    _enterBossStage() {
        this.bossTransitionSwapped = true;
        this.stagePhase = STAGE_PHASES.BOSS_STAGE;
        this.scrollSpeed = 0;
        this.scrollState = 'ENGAGED';
        this.ghosts = [];
        this.projectiles = [];
        this.bossProjectiles = [];
        this.worldParticles = [];
        this.shieldTimer = 0;
        this.shieldCooldown = 0;
        this.shieldFlash = 0;
        this._spawnStageBoss();
        audioManager.startBossBGM();
        this._emitHud();
    }

    _checkStageClear() {
        if (this.state !== GAME_STATES.PLAYING) return;

        // 階段 A：推進波次配額完成 → 觸發 1.2s Boss 轉場進入靜態圓形平台 Boss 戰
        if (this.stagePhase === STAGE_PHASES.SCROLLING_STAGE) {
            if (this.stageSpawned < this.stageTargetKills) return;
            const anyAlive = this.ghosts.some((g) => !g.dead);
            if (anyAlive) return;
            this._beginBossTransition();
            return;
        }

        // 階段 B：Boss 戰中，必須擊敗 Stage Boss 才算通關（先停留 0.9s 讓淨化特效與勝利音效播完）
        if (this.stagePhase !== STAGE_PHASES.BOSS_STAGE) return;
        if (!this.bossDefeated) return;
        const anyAlive = this.ghosts.some((g) => !g.dead);
        if (anyAlive) return;

        if (!this.stageClearPending) {
            this.stageClearPending = true;
            this.stageClearDelayTimer = 0.9;
            return;
        }
        if (this.stageClearDelayTimer > 0) {
            return;
        }
        this.stageClearPending = false;

        const stage = this.getCurrentStage();
        const isFinalStage = this.stageIndex >= STAGES.length - 1;

        this.timeScale = 1.0;
        audioManager.setBulletTime(false);
        audioManager.stopBGM();

        if (isFinalStage) {
            this._setState(GAME_STATES.VICTORY);
            if (this.callbacks.onGameOver) {
                this.callbacks.onGameOver({
                    victory: true,
                    score: this.score,
                    bestScore: this.bestScore,
                    wave: stage.id,
                    stage,
                    kills: this.kills,
                    maxCombo: this.maxCombo
                });
            }
        } else {
            const healed = this.hp < this.maxHp ? 1 : 0;
            this.hp = Math.min(this.maxHp, this.hp + healed);
            this._setState(GAME_STATES.STAGE_CLEAR);
            this._emitHud();
            if (this.callbacks.onStageClear) {
                this.callbacks.onStageClear({
                    stage,
                    nextStage: STAGES[this.stageIndex + 1],
                    score: this.score,
                    bestScore: this.bestScore,
                    hp: this.hp,
                    maxHp: this.maxHp,
                    healed,
                    maxCombo: this.maxCombo
                });
            }
        }
    }

    _pickRandomGhostVariant(archetypeId = 'wisp') {
        const meta = GHOST_ARCHETYPES[archetypeId] || GHOST_ARCHETYPES.wisp;
        return {
            index: meta.variantIndex,
            meta
        };
    }

    // Choreographed multi-direction formations clamped cleanly above the walkway floor
    _getFormationSpawns(formation, count, w, h, cx, cy) {
        const pts = [];
        const padX = 52;
        const minTopY = 128;
        const maxBotY = Math.max(minTopY + 120, cy + 12);

        if (formation === 'pincer') {
            // Symmetrical left & right columns converging inward (classic Magic Cat Academy!)
            const rows = Math.ceil(count / 2);
            const spanY = Math.max(160, maxBotY - minTopY - 24);
            for (let i = 0; i < count; i++) {
                const isLeft = i % 2 === 0;
                const row = Math.floor(i / 2);
                const t = rows > 1 ? row / (rows - 1) : 0.5;
                const y = minTopY + 12 + t * spanY;
                const stagger = row * 28;
                const x = isLeft ? (-padX - stagger) : (w + padX + stagger);
                pts.push({ x, y, pairKey: row });
            }
        } else if (formation === 'surround') {
            // Upper-arc & side 180°+ ambush converging on the grounded center Cat
            const angles = [
                Math.PI * 0.96, Math.PI * 0.04,       // Left, Right along walkway
                -Math.PI * 0.82, -Math.PI * 0.18,     // Upper-left, Upper-right
                -Math.PI * 0.64, -Math.PI * 0.36,     // High left, High right
                Math.PI * 0.90, Math.PI * 0.10,       // Mid-low left, Mid-low right
                -Math.PI * 0.72, -Math.PI * 0.28      // Far upper-left, Far upper-right
            ];
            const rx = w * 0.54;
            const ry = h * 0.50;
            for (let i = 0; i < count; i++) {
                const ang = angles[i % angles.length] + (Math.random() - 0.5) * 0.10;
                const ring = Math.floor(i / angles.length) * 58;
                const x = cx + Math.cos(ang) * (rx + ring);
                const y = Math.max(minTopY, Math.min(maxBotY, cy + Math.sin(ang) * (ry + ring)));
                pts.push({ x, y, pairKey: Math.floor(i / 2) });
            }
        } else if (formation === 'cross') {
            // Diagonal upper X-formation + walkway flankers
            const spots = [
                { x: -padX, y: minTopY + 12 },
                { x: w + padX, y: minTopY + 12 },
                { x: -padX, y: maxBotY - 12 },
                { x: w + padX, y: maxBotY - 12 },
                { x: -padX - 44, y: (minTopY + maxBotY) * 0.52 },
                { x: w + padX + 44, y: (minTopY + maxBotY) * 0.52 },
                { x: w * 0.18, y: minTopY - 18 },
                { x: w * 0.82, y: minTopY - 18 },
                { x: w * 0.28, y: minTopY - 30 },
                { x: w * 0.72, y: minTopY - 30 }
            ];
            for (let i = 0; i < count; i++) {
                const s = spots[i % spots.length];
                pts.push({ x: s.x, y: s.y, pairKey: Math.floor(i / 2) });
            }
        } else {
            // wave_rush: staggered multi-angle ambush from left, right, and upper-sides
            for (let i = 0; i < count; i++) {
                const side = i % 3;
                const distJitter = (i * 22) % 90;
                let x = -padX;
                let y = cy;
                if (side === 0) {
                    x = -padX - distJitter;
                    y = minTopY + Math.random() * (maxBotY - minTopY);
                } else if (side === 1) {
                    x = w + padX + distJitter;
                    y = minTopY + Math.random() * (maxBotY - minTopY);
                } else {
                    x = Math.random() < 0.5 ? w * (0.08 + Math.random() * 0.26) : w * (0.66 + Math.random() * 0.26);
                    y = minTopY - 18 - distJitter * 0.3;
                }
                pts.push({ x, y, pairKey: Math.floor(i / 2) });
            }
        }
        return pts;
    }

    _spawnScrollingWave() {
        const stage = this.getCurrentStage();
        const remaining = stage.targetKills - this.stageSpawned;
        if (remaining <= 0) return;

        const plan = stage.wavePlan || [];
        const waveIdx = this.stageWaveIndex;
        const waveTypes = plan[waveIdx] || ['wisp', 'wisp', 'wisp', 'wisp', 'trickster'];
        const waveSize = Math.min(remaining, waveTypes.length);
        this.stageWaveIndex = Math.min(this.stageTotalWaves, this.stageWaveIndex + 1);

        const { x: cx, y: cy } = this.getCatAnchor();
        const formations = ['pincer', 'surround', 'cross', 'wave_rush'];
        const formation = formations[waveIdx % formations.length];
        const spawns = this._getFormationSpawns(formation, waveSize, this.width, this.height, cx, cy);

        // Assign shared leading gestures to symmetrical pairs for satisfying multi-hit chains!
        const pairGestures = new Map();
        const allowHealer = this.hp < this.maxHp && waveIdx >= 1 && Math.random() < 0.35;
        const healerIndex = allowHealer ? Math.floor(Math.random() * waveSize) : -1;

        for (let i = 0; i < waveSize; i++) {
            this.stageSpawned++;
            const archetypeId = waveTypes[i] || 'wisp';
            const variant = this._pickRandomGhostVariant(archetypeId);
            const meta = variant.meta;
            const spawn = spawns[i];
            const isHealer = i === healerIndex;

            if (!pairGestures.has(spawn.pairKey)) {
                pairGestures.set(
                    spawn.pairKey,
                    GESTURE_IDS[Math.floor(Math.random() * GESTURE_IDS.length)]
                );
            }
            const forcedFirst = pairGestures.get(spawn.pairKey);
            const sealCount = isHealer ? 2 : meta.sealCount;
            const seals = this._generateSealList(sealCount, forcedFirst);
            const baseSpeed = stage.baseSpeed * (0.94 + Math.random() * 0.12) * meta.speedMult;

            this.ghosts.push({
                x: spawn.x,
                y: spawn.y,
                walkwayY: spawn.y,
                archetypeId: isHealer ? 'healer' : meta.id,
                isHealer,
                radius: meta.radius,
                speed: baseSpeed,
                baseSpeed,
                speedBoostTimer: 0,
                isElite: false,
                isBoss: false,
                isSummon: false,
                variantIndex: variant.index,
                spriteSize: meta.size,
                bobSpeed: meta.bobSpeed,
                bobAmp: meta.bobAmp,
                weaveAmp: meta.weaveAmp || 0,
                weaveSpeed: meta.weaveSpeed || 0,
                ultGain: meta.ultGain || 10,
                points: isHealer ? 220 : (meta.points || 100),
                glowColor: isHealer ? 'rgba(251, 113, 133, 0.5)' : meta.auraColor,
                burstColor: isHealer ? '#fb7185' : meta.burstColor,
                seals,
                sealIndex: 0,
                sealPendingIndex: 0,
                hitFlash: 0,
                hitSquash: 0,
                hp: sealCount,
                maxHp: sealCount,
                incomingDamage: 0,
                bobPhase: Math.random() * Math.PI * 2,
                dead: false
            });
        }

        const isFinalWave = this.stageWaveIndex >= this.stageTotalWaves;
        const waveLabel = isFinalWave
            ? `Final Wave ${this.stageWaveIndex} / ${this.stageTotalWaves}`
            : `Wave ${this.stageWaveIndex} / ${this.stageTotalWaves}`;
        this._addFloatingText(this.width / 2, this.height * 0.20, waveLabel, isFinalWave ? '#e6b65c' : '#7fd8e8', 20);
        this._emitHud();
    }

    _spawnStageBoss() {
        const stage = this.getCurrentStage();
        const eCfg = stage.elite;
        const bossSpeed = stage.baseSpeed * eCfg.speedMult;
        const bossSeals = this._generateSealList(stage.bossSealLength || 3);

        const { y: catY } = this.getCatAnchor();
        const bossHomeY = Math.min(catY - 175, Math.max(255, Math.round(this.height * 0.38)));

        const bossEntity = {
            x: Math.round(this.width * 0.5),
            y: bossHomeY,
            homeX: Math.round(this.width * 0.5),
            homeY: bossHomeY,
            radius: eCfg.radius,
            speed: bossSpeed,
            baseSpeed: bossSpeed,
            speedBoostTimer: 0,
            isElite: true,
            isBoss: true,
            isSummon: false,
            eliteType: eCfg.type,
            eliteName: eCfg.name,
            mechanic: eCfg.mechanic,
            ringColor: eCfg.ringColor,
            points: eCfg.points,
            summoned: false,
            seals: bossSeals,
            sealIndex: 0,
            sealPendingIndex: 0,
            chantActive: false,
            chantSeals: [],
            chantIndex: 0,
            chantPendingIndex: 0,
            chantTimer: 0,
            chantDuration: 3.8,
            attackCount: 0,
            volleyQueue: [],
            hp: eCfg.hp,
            maxHp: eCfg.hp,
            incomingDamage: 0,
            bobPhase: 0,
            animState: 'idle', // 'idle' | 'windup' | 'attack' | 'recover' | 'chant'
            animTimer: 0,
            attackCooldown: 2.4,
            hitFlash: 0,
            hitSquash: 0,
            currentFrame: null,
            prevFrame: null,
            frameBlend: 1,
            ambientParticleTimer: 0,
            afterimages: [],
            dead: false
        };

        this.boss = bossEntity;
        this.ghosts.push(bossEntity);
        this.shockwaves.push({
            x: bossEntity.x,
            y: bossEntity.y,
            r: 18,
            maxR: 220,
            color: eCfg.ringColor || '#e6b65c',
            alpha: 0.9,
            lineWidth: 6
        });
    }

    _spawnEscortMinions(warden) {
        const { y: catY } = this.getCatAnchor();
        const stage = this.getCurrentStage();
        // Summon flanking wisps from BOTH left and right sides
        for (const side of [-1, 1]) {
            const mx = side < 0 ? 72 : this.width - 72;
            const my = Math.max(150, Math.min(this.height - 96, catY + (Math.random() - 0.5) * 140));
            const variant = this._pickRandomGhostVariant('wisp');
            const meta = variant.meta;
            this._spawnBurst(mx, my, '#e87a6b', 12, false);
            this.ghosts.push({
                x: mx,
                y: my,
                walkwayY: my,
                archetypeId: 'wisp',
                radius: meta.radius,
                speed: stage.baseSpeed * 1.12 * meta.speedMult,
                baseSpeed: stage.baseSpeed * 1.12 * meta.speedMult,
                speedBoostTimer: 0,
                isElite: false,
                isBoss: false,
                isSummon: true,
                variantIndex: variant.index,
                spriteSize: Math.round(meta.size * 0.92),
                bobSpeed: meta.bobSpeed,
                bobAmp: meta.bobAmp,
                weaveAmp: 0,
                weaveSpeed: 0,
                ultGain: 8,
                points: 80,
                glowColor: meta.auraColor,
                burstColor: '#e87a6b',
                seals: this._generateSealList(1),
                sealIndex: 0,
                sealPendingIndex: 0,
                hitFlash: 0,
                hitSquash: 0,
                hp: 1,
                maxHp: 1,
                incomingDamage: 0,
                bobPhase: Math.random() * Math.PI * 2,
                dead: false
            });
        }
    }

    _onEliteDamaged(g) {
        if (g.isBoss) {
            g.hitFlash = 0.24;
            g.hitSquash = 1.0;
            // Refresh boss head-mounted seals after taking damage
            const stage = this.getCurrentStage();
            g.seals = this._generateSealList(stage.bossSealLength || 3);
            g.sealIndex = 0;
            g.sealPendingIndex = 0;
            g.attackCooldown = Math.max(g.attackCooldown || 0, 1.5);
        }
        if (g.mechanic === 'twin_volley') {
            // Phantom Weaver dashes vertically with cyan afterimages when hit
            g.afterimages = g.afterimages || [];
            g.afterimages.push({ x: g.x, y: g.y, alpha: 0.72 });
            if (g.afterimages.length > 5) g.afterimages.shift();
            this._spawnBurst(g.x, g.y, g.ringColor, 14, false);
            const targetY = g.y < this.height * 0.45 ? this.height * 0.62 : this.height * 0.36;
            g.homeY = targetY;
            g.y = targetY;
            g.speedBoostTimer = 1.4;
        }
    }

    _spawnBurst(x, y, color, count = 14, useRealTime = false) {
        const targetArr = useRealTime ? this.fxParticles : this.worldParticles;
        for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 60 + Math.random() * 240;
            targetArr.push({
                x,
                y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                life: 0.45 + Math.random() * 0.4,
                maxLife: 0.85,
                size: 2.5 + Math.random() * 4.5,
                color
            });
        }
    }

    _spawnInkSpark(x, y, count = 4) {
        const sparkPalette = ['#ffffff', '#fff4b8', '#fde047', '#7dd3fc', '#e9d5ff'];
        for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 30 + Math.random() * 115;
            this.fxParticles.push({
                x: x + (Math.random() - 0.5) * 8,
                y: y + (Math.random() - 0.5) * 8,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd + 18,
                life: 0.42 + Math.random() * 0.36,
                maxLife: 0.78,
                size: 2.2 + Math.random() * 3.8,
                color: sparkPalette[Math.floor(Math.random() * sparkPalette.length)]
            });
        }
    }

    _spawnLightning(x1, y1, x2, y2, color = '#fde047') {
        const segments = 7;
        const pts = [{ x: x1, y: y1 }];
        for (let i = 1; i < segments; i++) {
            const t = i / segments;
            const jitter = 28;
            pts.push({
                x: x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
                y: y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter
            });
        }
        pts.push({ x: x2, y: y2 });
        this.lightnings.push({ pts, color, life: 0.42, maxLife: 0.42 });
    }

    _addFloatingText(x, y, text, color = '#fff', size = 18) {
        this.floatingTexts.push({ x, y, text, color, size, life: 1.0, maxLife: 1.0 });
    }

    _update(realDt) {
        if (this.state === GAME_STATES.PAUSED) {
            return;
        }

        this.realTime += realDt;

        // Victory / Stage-clear beat countdown (uses realDt so particles & SFX finish naturally)
        if (this.stageClearPending) {
            this.stageClearDelayTimer = Math.max(0, this.stageClearDelayTimer - realDt);
        }

        // Hitstop impact freeze: pause world simulation for 40–65ms while keeping shake & FX alive
        let worldDt = realDt * this.timeScale;
        if (this.hitstopTimer > 0) {
            this.hitstopTimer = Math.max(0, this.hitstopTimer - realDt);
            worldDt = 0;
        }
        this.worldTime += worldDt;

        // Decay shake, flashes & gesture badge in real time
        this.screenShake = Math.max(0, this.screenShake - realDt * 42);
        this.damageFlash = Math.max(0, this.damageFlash - realDt * 2.4);
        this.catCastGlow = Math.max(0, this.catCastGlow - realDt * 1.4);
        this.catRecoil = Math.max(0, this.catRecoil - realDt * 5.5);
        this.shieldTimer = Math.max(0, this.shieldTimer - worldDt);
        this.shieldCooldown = Math.max(0, this.shieldCooldown - worldDt);
        this.shieldFlash = Math.max(0, this.shieldFlash - realDt * 2.8);
        this.shieldWarningTimer = Math.max(0, this.shieldWarningTimer - realDt);
        this.lastDetectedGestureTimer = Math.max(0, this.lastDetectedGestureTimer - realDt);
        this._updateCatAnimation(realDt);
        this.sealShake = Math.max(0, this.sealShake - realDt);
        this.sealCompleteFlash = Math.max(0, this.sealCompleteFlash - realDt);

        // 大招結算特效與墨水粒子（永遠使用 realDt，慢放時依舊流暢）
        this._updateParticles(this.fxParticles, realDt);
        this._updateShockwaves(realDt);
        this._updateLightnings(realDt);
        this._updateFloatingTexts(realDt);

        if (this.state !== GAME_STATES.PLAYING && this.state !== GAME_STATES.ULT_CASTING) {
            return;
        }

        // 大招子彈時間倒數計時器（開始描繪後才以真實時間 realDt 倒數，不受 timeScale 影響）
        if (this.state === GAME_STATES.ULT_CASTING && this.ultTimerStarted) {
            this.ultTimeLeft -= realDt;
            this._emitHud();
            if (this.ultTimeLeft <= 0) {
                this.ultTimeLeft = 0;
                this._resolveUltimate();
                return;
            }
        }

        // 以下世界邏輯嚴格使用 worldDt = realDt * timeScale
        this._updateParticles(this.worldParticles, worldDt);

        // Boss 轉場狀態機（1.2s 深夜靛藍跨場淡入淡出）
        if (this.stagePhase === STAGE_PHASES.BOSS_TRANSITION) {
            this.bossTransitionTimer += realDt;
            this.scrollSpeed = Math.max(0, this.scrollSpeed - realDt * 480);
            this.scrollX += this.scrollSpeed * worldDt;

            if (!this.bossTransitionSwapped && this.bossTransitionTimer >= BOSS_TRANSITION_DURATION * 0.5) {
                this._enterBossStage();
                // 保持在 BOSS_TRANSITION 狀態直到淡出結束，讓轉場幕平滑揭開
                this.stagePhase = STAGE_PHASES.BOSS_TRANSITION;
            }

            if (this.bossTransitionTimer >= BOSS_TRANSITION_DURATION) {
                this.stagePhase = STAGE_PHASES.BOSS_STAGE;
                this.bossBannerAlpha = 0;
                this._emitHud();
            }
            return;
        }

        const stage = this.getCurrentStage();
        const { x: cx, y: cy } = this.getCatAnchor();

        // Stage A: Grounded stand-and-fight during wave -> Cat runs forward along scrolling corridor between waves!
        if (this.stagePhase === STAGE_PHASES.SCROLLING_STAGE) {
            const anyAlive = this.ghosts.some((g) => !g.dead);
            this.scrollState = anyAlive ? 'ENGAGED' : 'ADVANCING';

            if (!anyAlive && this.stageSpawned < stage.targetKills) {
                this.catFacingRight = true;
            }

            const targetSpeed = (!anyAlive && this.stageSpawned < stage.targetKills)
                ? SCROLL_MAX_SPEED
                : 0;
            const blend = 1 - Math.exp(-(targetSpeed > 0 ? 5.0 : 9.0) * worldDt);
            this.scrollSpeed += (targetSpeed - this.scrollSpeed) * blend;
            if (Math.abs(this.scrollSpeed) < 0.8 && targetSpeed === 0) {
                this.scrollSpeed = 0;
            }
            this.scrollX += this.scrollSpeed * worldDt;
            this.walkCycle += worldDt * Math.max(0, this.scrollSpeed / SCROLL_MAX_SPEED);

            // Walk forward along the corridor for ~1.65s between waves
            if (!anyAlive && this.stageSpawned < stage.targetKills) {
                this.spawnTimer -= worldDt;
                if (this.spawnTimer <= 0) {
                    this._spawnScrollingWave();
                    this.spawnTimer = 1.65;
                }
            }
        } else {
            this.scrollSpeed = 0;
            this.scrollState = 'ENGAGED';
        }

        // 魔杖水晶尖端飄散冰藍星塵粒子 (#6EE7F9)（推進步行時呈現向左後方拖尾效果）
        const walkRatio = this.isScrollingLayout() ? Math.min(1, this.scrollSpeed / SCROLL_MAX_SPEED) : 0;
        this._wandSparkleTimer = (this._wandSparkleTimer || 0) - realDt;
        if (this._wandSparkleTimer <= 0) {
            this._wandSparkleTimer = walkRatio > 0.2 ? (0.048 + Math.random() * 0.045) : (0.11 + Math.random() * 0.1);
            const wand = this.getCatWandTip();
            const wandX = wand.x + (Math.random() - 0.5) * 12;
            const wandY = wand.y + (Math.random() - 0.5) * 12;
            this.worldParticles.push({
                x: wandX,
                y: wandY,
                vx: -this.scrollSpeed * 0.72 + (Math.random() - 0.5) * 26,
                vy: -16 - Math.random() * 24,
                size: (walkRatio > 0.2 ? 1.9 : 1.6) + Math.random() * 2.2,
                color: Math.random() < 0.82 ? '#6EE7F9' : '#F3EFE6',
                life: 0.52 + Math.random() * 0.42,
                maxLife: 0.94
            });
        }

        const catHitRadius = 58;

        // Update ghosts / Boss movement, hit flash/squash & animation state machine
        for (const g of this.ghosts) {
            if (g.dead) continue;
            g.bobPhase += worldDt * (g.isBoss ? 2.4 : (g.bobSpeed || 4.5));
            g.hitFlash = Math.max(0, (g.hitFlash || 0) - realDt);
            g.hitSquash = Math.max(0, (g.hitSquash || 0) - realDt * 4.5);
            if (g.isBoss) {
                this._updateBossAnimation(g, worldDt);
            }
            if (g.speedBoostTimer > 0) {
                g.speedBoostTimer = Math.max(0, g.speedBoostTimer - worldDt);
                g.speed = g.baseSpeed * 1.3;
            } else if (g.baseSpeed) {
                g.speed = g.baseSpeed;
            }

            if (g.isBoss) {
                // Boss orbits gracefully in the upper arc above the centered Cat
                g.hoverPhase = (g.hoverPhase || 0) + worldDt * (g.animState === 'windup' || g.animState === 'chant' ? 0.35 : 0.85);
                const swayX = Math.min(260, this.width * 0.28);
                const targetX = this.width * 0.5 + Math.sin(g.hoverPhase * 0.9) * swayX;
                const targetY = Math.min(cy - 175, Math.max(255, Math.round(this.height * 0.38))) + Math.sin(g.hoverPhase * 1.6) * 12;
                const followBlend = 1 - Math.exp(-3.2 * worldDt);
                g.x += (targetX - g.x) * followBlend;
                g.y += (targetY - g.y) * followBlend;
            } else {
                // All 360° ghosts converge smoothly toward the centered Cat (with perpendicular weave for Tricksters)
                const dx = cx - g.x;
                const dy = cy - g.y;
                const d = Math.hypot(dx, dy) || 1;
                const nx = dx / d;
                const ny = dy / d;
                const weaveVel = g.weaveAmp
                    ? Math.cos(this.worldTime * (g.weaveSpeed || 2.6) + g.bobPhase) * g.weaveAmp * 1.4
                    : 0;
                g.x += (nx * g.speed - ny * weaveVel) * worldDt;
                g.y += (ny * g.speed + nx * weaveVel) * worldDt;
            }

            const d = Math.hypot(cx - g.x, cy - g.y);

            // 幽靈或 Boss 撞擊魔法貓
            if (d < catHitRadius + g.radius * 0.55) {
                if (g.isBoss) {
                    // Boss 撞擊後彈回安全外圈，不會自毀，玩家仍需擊敗 Boss
                    const reboundAng = Math.atan2(g.y - cy, g.x - cx);
                    const reboundDist = Math.min(this.width, this.height) * 0.38;
                    g.x = Math.max(80, Math.min(this.width - 80, cx + Math.cos(reboundAng) * reboundDist));
                    g.y = Math.max(110, Math.min(this.height - 120, cy + Math.sin(reboundAng) * reboundDist));
                } else {
                    g.dead = true;
                    if (!g.isSummon && this.stagePhase === STAGE_PHASES.SCROLLING_STAGE) {
                        this.stageKills = Math.min(this.stageTargetKills, this.stageKills + 1);
                    }
                }
                this.hp = Math.max(0, this.hp - 1);
                this.combo = 0;
                this.screenShake = 14;
                this.damageFlash = 0.65;
                audioManager.playHurtSFX();
                this._spawnBurst(g.x, g.y, '#d46a6a', 20, true);
                this._addFloatingText(cx, cy - 75, '-1 HP', '#d46a6a', 24);
                this._emitHud();

                if (this.hp <= 0) {
                    this.timeScale = 1.0;
                    audioManager.setBulletTime(false);
                    audioManager.stopBGM();
                    audioManager.playGameOverSFX();
                    this._setState(GAME_STATES.GAMEOVER);
                    if (this.callbacks.onGameOver) {
                        this.callbacks.onGameOver({
                            victory: false,
                            score: this.score,
                            bestScore: this.bestScore,
                            wave: stage.id,
                            stage,
                            kills: this.kills,
                            maxCombo: this.maxCombo
                        });
                    }
                    return;
                }
            }
        }

        // Update homing magic bolts fired at head-mounted seals
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            const t = p.target;
            p.trail.push({ x: p.x, y: p.y });
            if (p.trail.length > 9) p.trail.shift();

            if (!t || t.dead) {
                this.projectiles.splice(i, 1);
                continue;
            }

            const dx = t.x - p.x;
            const dy = t.y - p.y;
            const d = Math.hypot(dx, dy);
            const step = p.speed * worldDt;

            if (d <= step + t.radius * 0.6) {
                if (p.isChantHit && t.isBoss && t.chantActive) {
                    t.chantIndex = (t.chantIndex ?? 0) + 1;
                    t.hitFlash = 0.16;
                    t.hitSquash = 0.7;
                    this._spawnBurst(t.x, t.y, '#fb7185', 10, false);
                    if (t.chantIndex >= t.chantSeals.length) {
                        // Chant interrupted! Stun & damage Boss
                        t.chantActive = false;
                        t.chantSeals = [];
                        t.chantIndex = 0;
                        t.chantPendingIndex = 0;
                        t.animState = 'recover';
                        t.animTimer = 0;
                        t.hp = Math.max(0, t.hp - 1);
                        this.ultCharge = Math.min(100, this.ultCharge + 16);
                        this.hitstopTimer = 0.065;
                        this.screenShake = Math.max(this.screenShake, 12);
                        this._addFloatingText(t.x, t.y - t.radius - 28, 'INTERRUPTED! -1 HP', '#fde047', 20);
                        if (t.hp <= 0) {
                            this._killGhost(t, t.points || 900, true);
                        } else {
                            this._onEliteDamaged(t);
                        }
                    }
                } else if (Array.isArray(t.seals) && t.seals.length > 0) {
                    t.sealIndex = (t.sealIndex ?? 0) + 1;
                    t.hitFlash = 0.18;
                    t.hitSquash = 1.0;

                    if (t.sealIndex >= t.seals.length) {
                        if (t.isBoss) {
                            t.hp = Math.max(0, t.hp - 1);
                            this.ultCharge = Math.min(100, this.ultCharge + 14);
                            this.hitstopTimer = 0.06;
                            this.screenShake = Math.max(this.screenShake, 10);
                            this._spawnBurst(t.x, t.y, t.ringColor || p.color, 18, false);
                            if (t.hp <= 0) {
                                this._killGhost(t, t.points || 520, true);
                            } else {
                                this._addFloatingText(t.x, t.y - t.radius - 22, '-1 HP', '#f6d57a', 20);
                                this._onEliteDamaged(t);
                            }
                        } else {
                            this.hitstopTimer = Math.max(this.hitstopTimer, 0.038);
                            this.screenShake = Math.max(this.screenShake, 5);
                            this._killGhost(t, t.points || 100, true);
                        }
                    } else {
                        // Intermediate seal broken — snappy knockback + hit-flash
                        this._knockbackGhost(t, 44);
                        this._spawnBurst(t.x, t.y, p.color, 10, false);
                    }
                } else {
                    t.hp = Math.max(0, t.hp - 1);
                    if (t.hp <= 0) {
                        this._killGhost(t, t.points || 100, true);
                    }
                }
                this._emitHud();
                this.projectiles.splice(i, 1);
            } else {
                p.x += (dx / d) * step;
                p.y += (dy / d) * step;
            }
        }

        // 更新 Boss 遠距離魔法彈（命中護盾則格擋反震，未開盾則造成傷害）
        if (this._updateBossProjectiles(worldDt, cx, cy, catHitRadius)) {
            return;
        }

        // 清理已消滅幽靈並檢查關卡通關
        this.ghosts = this.ghosts.filter((g) => !g.dead);
        this._checkStageClear();
    }

    _fireBossRangedAttack(boss, customSpeedMult = 1.0) {
        const { x: cx, y: cy } = this.getCatAnchor();
        const stage = this.getCurrentStage();
        const originX = boss.x - boss.radius * 0.48;
        const originY = boss.y + boss.radius * 0.1;
        const dx = cx - originX;
        const dy = cy - originY;
        const baseAng = Math.atan2(dy, dx);
        const speed = (310 + stage.id * 24) * customSpeedMult;

        const color = boss.eliteType === 'SOUL_WARDEN'
            ? '#e87a6b'
            : boss.eliteType === 'PHANTOM_WEAVER'
                ? '#7fd8e8'
                : '#e6b65c';
        const coreColor = '#fffaf0';

        this.bossProjectiles.push({
            x: originX,
            y: originY,
            vx: Math.cos(baseAng) * speed,
            vy: Math.sin(baseAng) * speed,
            radius: 17,
            color,
            coreColor,
            reflected: false,
            targetBoss: boss,
            spin: 0,
            trail: []
        });
    }

    _updateBossProjectiles(worldDt, cx, cy, catHitRadius) {
        const shieldRadius = 86;
        for (let i = this.bossProjectiles.length - 1; i >= 0; i--) {
            const orb = this.bossProjectiles[i];
            orb.trail.push({ x: orb.x, y: orb.y });
            if (orb.trail.length > 11) orb.trail.shift();

            orb.x += orb.vx * worldDt;
            orb.y += orb.vy * worldDt;
            orb.spin += worldDt * (orb.reflected ? 14 : 7);

            // Remove if off-screen
            if (orb.x < -80 || orb.x > this.width + 80 || orb.y < -80 || orb.y > this.height + 80) {
                this.bossProjectiles.splice(i, 1);
                continue;
            }

            // 0. Reflected parry bolt homing straight back into the Boss!
            if (orb.reflected) {
                const boss = orb.targetBoss || this.boss;
                if (!boss || boss.dead) {
                    this.bossProjectiles.splice(i, 1);
                    continue;
                }
                const bx = boss.x - orb.x;
                const by = boss.y - orb.y;
                const bd = Math.hypot(bx, by);
                if (bd <= boss.radius + orb.radius) {
                    this.bossProjectiles.splice(i, 1);
                    boss.hp = Math.max(0, boss.hp - 1);
                    boss.hitFlash = 0.28;
                    boss.hitSquash = 1.0;
                    this.hitstopTimer = 0.065;
                    this.screenShake = Math.max(this.screenShake, 14);
                    this.ultCharge = Math.min(100, this.ultCharge + 18);
                    this.score += 180;
                    this.shockwaves.push({
                        x: boss.x,
                        y: boss.y,
                        r: 18,
                        maxR: 150,
                        color: '#fde047',
                        alpha: 0.95,
                        lineWidth: 7
                    });
                    this._spawnBurst(boss.x, boss.y, '#fde047', 24, true);
                    this._addFloatingText(boss.x, boss.y - boss.radius - 26, 'PARRY! -1 HP', '#fde047', 22);
                    audioManager.playSlashSFX(this.combo + 3);
                    if (boss.hp <= 0) {
                        this._killGhost(boss, boss.points || 520, true);
                    } else {
                        this._onEliteDamaged(boss);
                    }
                    this._emitHud();
                    continue;
                }
                const spd = 1150;
                orb.vx = (bx / bd) * spd;
                orb.vy = (by / bd) * spd;
                continue;
            }

            const dist = Math.hypot(cx - orb.x, cy - orb.y);

            // 1. Active Parry Shield reflects the orb straight back at the Boss!
            if (this.shieldTimer > 0 && dist <= shieldRadius + orb.radius) {
                const boss = orb.targetBoss || this.boss;
                orb.reflected = true;
                orb.color = '#fde047';
                orb.coreColor = '#ffffff';
                if (boss && !boss.dead) {
                    const bx = boss.x - orb.x;
                    const by = boss.y - orb.y;
                    const bd = Math.hypot(bx, by) || 1;
                    orb.vx = (bx / bd) * 1150;
                    orb.vy = (by / bd) * 1150;
                } else {
                    orb.vx = -orb.vx * 2.2;
                    orb.vy = -orb.vy * 2.2;
                }
                this.shieldFlash = 1.0;
                this.hitstopTimer = 0.04;
                this.screenShake = Math.max(this.screenShake, 8);
                this.score += 50;
                if (this.score > this.bestScore) {
                    this.bestScore = this.score;
                    localStorage.setItem('magic_cat_best_score', String(this.bestScore));
                }
                this.shockwaves.push({
                    x: orb.x,
                    y: orb.y,
                    r: 12,
                    maxR: 96,
                    color: '#6EE7F9',
                    alpha: 0.95,
                    lineWidth: 6
                });
                this._spawnBurst(orb.x, orb.y, '#6EE7F9', 20, true);
                this._addFloatingText(cx, cy - 96, 'DEFLECT!', '#6EE7F9', 20);
                audioManager.playShieldSFX();
                this._emitHud();
                continue;
            }

            // 2. Hit the cat (no shield)
            if (dist <= catHitRadius + orb.radius * 0.65) {
                this.bossProjectiles.splice(i, 1);
                this.hp = Math.max(0, this.hp - 1);
                this.combo = 0;
                this.screenShake = 14;
                this.damageFlash = 0.65;
                audioManager.playHurtSFX();
                this._spawnBurst(orb.x, orb.y, '#d46a6a', 22, true);
                this._addFloatingText(cx, cy - 75, '-1 HP', '#d46a6a', 24);
                this._emitHud();

                if (this.hp <= 0) {
                    const stage = this.getCurrentStage();
                    this.timeScale = 1.0;
                    audioManager.setBulletTime(false);
                    audioManager.stopBGM();
                    audioManager.playGameOverSFX();
                    this._setState(GAME_STATES.GAMEOVER);
                    if (this.callbacks.onGameOver) {
                        this.callbacks.onGameOver({
                            victory: false,
                            score: this.score,
                            bestScore: this.bestScore,
                            wave: stage.id,
                            stage,
                            kills: this.kills,
                            maxCombo: this.maxCombo
                        });
                    }
                    return true;
                }
            }
        }
        return false;
    }

    _updateBossAnimation(g, dt) {
        g.animTimer = (g.animTimer || 0) + dt;
        g.hitFlash = Math.max(0, (g.hitFlash || 0) - dt);
        g.frameBlend = 1;

        // Process staggered volley queue (Phantom Weaver twin-orb volley)
        if (g.volleyQueue && g.volleyQueue.length > 0) {
            for (let i = g.volleyQueue.length - 1; i >= 0; i--) {
                g.volleyQueue[i].delay -= dt;
                if (g.volleyQueue[i].delay <= 0) {
                    const mult = g.volleyQueue[i].speedMult || 1.0;
                    g.volleyQueue.splice(i, 1);
                    if (this.stagePhase === STAGE_PHASES.BOSS_STAGE && this.state === GAME_STATES.PLAYING) {
                        this._fireBossRangedAttack(g, mult);
                    }
                }
            }
        }

        // Decay afterimages
        if (g.afterimages && g.afterimages.length > 0) {
            for (let i = g.afterimages.length - 1; i >= 0; i--) {
                g.afterimages[i].alpha -= dt * 2.4;
                if (g.afterimages[i].alpha <= 0) g.afterimages.splice(i, 1);
            }
        }

        // Boss ambient embers
        g.ambientParticleTimer = (g.ambientParticleTimer || 0) - dt;
        if (g.ambientParticleTimer <= 0) {
            g.ambientParticleTimer = g.animState === 'windup' || g.animState === 'chant' ? 0.045 : 0.14;
            const ang = Math.random() * Math.PI * 2;
            const dist = g.animState === 'windup' || g.animState === 'chant' ? g.radius * 1.45 : g.radius * (0.65 + Math.random() * 0.6);
            const px = g.x + Math.cos(ang) * dist;
            const py = g.y + Math.sin(ang) * dist;
            const pColor = g.eliteType === 'SOUL_WARDEN'
                ? '#e87a6b'
                : g.eliteType === 'PHANTOM_WEAVER'
                    ? '#7fd8e8'
                    : '#e6b65c';
            this.worldParticles.push({
                x: px,
                y: py,
                vx: g.animState === 'windup' || g.animState === 'chant' ? -Math.cos(ang) * 115 : (Math.random() - 0.5) * 24,
                vy: g.animState === 'windup' || g.animState === 'chant' ? -Math.sin(ang) * 115 : -22 - Math.random() * 24,
                size: g.animState === 'windup' || g.animState === 'chant' ? 2.6 + Math.random() * 2.2 : 1.8 + Math.random() * 2.0,
                color: pColor,
                life: 0.45 + Math.random() * 0.35,
                maxLife: 0.8
            });
        }

        // State machine: idle -> windup (1.05s clear telegraph) / chant (Soul Warden) -> attack -> recover -> idle
        if (g.animState === 'idle') {
            g.attackCooldown = (g.attackCooldown ?? 2.4) - dt;
            if (g.attackCooldown <= 0) {
                g.attackCount = (g.attackCount || 0) + 1;
                if (g.mechanic === 'summon_chant' && g.attackCount % 2 === 0 && this.ghosts.filter((e) => !e.dead && !e.isBoss).length < 2) {
                    g.animState = 'chant';
                    g.animTimer = 0;
                    g.chantActive = true;
                    g.chantTimer = g.chantDuration || 3.8;
                    g.chantSeals = this._generateSealList(3);
                    g.chantIndex = 0;
                    g.chantPendingIndex = 0;
                    audioManager.playSealStepSFX(0);
                } else {
                    g.animState = 'windup';
                    g.animTimer = 0;
                    audioManager.playSealStepSFX(0);
                }
            }
        } else if (g.animState === 'chant') {
            g.chantTimer = (g.chantTimer ?? 3.8) - dt;
            if (!g.chantActive) {
                g.animState = 'recover';
                g.animTimer = 0;
            } else if (g.chantTimer <= 0) {
                g.chantActive = false;
                g.chantSeals = [];
                g.chantIndex = 0;
                g.chantPendingIndex = 0;
                g.animState = 'attack';
                g.animTimer = 0;
                this._spawnEscortMinions(g);
                this.shockwaves.push({ x: g.x, y: g.y, r: 18, maxR: 165, color: '#e87a6b', alpha: 0.9, lineWidth: 5 });
            }
        } else if (g.animState === 'windup') {
            if (g.animTimer >= 1.05) {
                g.animState = 'attack';
                g.animTimer = 0;
                const fxColor = g.ringColor || '#e6b65c';
                this.shockwaves.push({
                    x: g.x,
                    y: g.y,
                    r: g.radius * 0.45,
                    maxR: g.radius * 2.1,
                    color: fxColor,
                    alpha: 0.8,
                    lineWidth: 4.5
                });
                this._spawnBurst(g.x, g.y, fxColor, 14, false);
                if (this.stagePhase === STAGE_PHASES.BOSS_STAGE && this.state === GAME_STATES.PLAYING) {
                    if (g.mechanic === 'twin_volley') {
                        // Phantom Weaver: 2 staggered orbs (both parriable in one shield window!)
                        this._fireBossRangedAttack(g, 0.98);
                        g.volleyQueue = g.volleyQueue || [];
                        g.volleyQueue.push({ delay: 0.42, speedMult: 1.02 });
                    } else if (g.mechanic === 'summon_chant') {
                        this._fireBossRangedAttack(g, 1.12);
                    } else {
                        this._fireBossRangedAttack(g, 0.96);
                    }
                }
            }
        } else if (g.animState === 'attack') {
            if (g.animTimer >= 0.42) {
                g.animState = 'recover';
                g.animTimer = 0;
            }
        } else if (g.animState === 'recover') {
            if (g.animTimer >= 0.35) {
                g.animState = 'idle';
                g.animTimer = 0;
                g.attackCooldown = g.mechanic === 'twin_volley'
                    ? 2.8 + Math.random() * 0.8
                    : 2.5 + Math.random() * 0.9;
            }
        }

        const animSet = this.assets.bossAnimSets?.[g.eliteType];
        if (animSet && animSet.idle?.[0]) {
            g.currentFrame = animSet.idle[0];
        }
    }

    _updateParticles(list, dt) {
        for (let i = list.length - 1; i >= 0; i--) {
            const p = list[i];
            p.life -= dt;
            if (p.life <= 0) {
                list.splice(i, 1);
                continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= Math.pow(0.25, dt);
            p.vy *= Math.pow(0.25, dt);
        }
    }

    _updateShockwaves(dt) {
        for (let i = this.shockwaves.length - 1; i >= 0; i--) {
            const sw = this.shockwaves[i];
            sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 8.5) + 220 * dt;
            sw.alpha -= dt * 1.9;
            if (sw.alpha <= 0 || sw.r >= sw.maxR) {
                this.shockwaves.splice(i, 1);
            }
        }
    }

    _updateLightnings(dt) {
        for (let i = this.lightnings.length - 1; i >= 0; i--) {
            this.lightnings[i].life -= dt;
            if (this.lightnings[i].life <= 0) {
                this.lightnings.splice(i, 1);
            }
        }
    }

    _updateFloatingTexts(dt) {
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            const ft = this.floatingTexts[i];
            ft.life -= dt;
            ft.y -= 42 * dt;
            if (ft.life <= 0) {
                this.floatingTexts.splice(i, 1);
            }
        }
    }

    // ==========================================
    // 畫面渲染系統
    // ==========================================
    _render() {
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;
        const screenCx = w / 2;
        const screenCy = h / 2;
        const { x: catX, y: catY } = this.getCatAnchor();

        ctx.save();

        // 螢幕震動偏移
        if (this.screenShakeEnabled !== false && this.screenShake > 0.5) {
            const sx = (Math.random() - 0.5) * this.screenShake;
            const sy = (Math.random() - 0.5) * this.screenShake;
            ctx.translate(sx, sy);
        }

        // 1. 背景層（SCROLLING_STAGE 橫向捲軸視差 / BOSS_STAGE 靜態圓形石台）
        this._renderBackground(ctx, w, h, screenCx, screenCy);

        // 2. 中央石板透視魔法陣底座（僅於靜態圓形競技場 BOSS_STAGE 顯示）
        if (!this.isScrollingLayout()) {
            this._renderMagicCircleBase(ctx, catX, catY);
        }

        // 3. 魔法貓（SCROLLING_STAGE 靠左面向右步行 / BOSS_STAGE 站立於圓形石陣中心）
        this._renderMagicCat(ctx, catX, catY);
        this._renderCatShield(ctx, catX, catY);

        // 3.5 普攻手勢結印序列（雙細線繪本符文列，位於魔法貓腳下）
        if (
            this.stagePhase !== STAGE_PHASES.BOSS_TRANSITION &&
            (this.state === GAME_STATES.PLAYING ||
                (this.state === GAME_STATES.PAUSED && this._pausedFromState === GAME_STATES.PLAYING))
        ) {
            this._renderSpellSealBar(ctx, catX, catY);
        }

        // 4. 幽靈波次 / 關卡 Boss
        const primaryTarget = this._getPrimaryTarget();
        for (const g of this.ghosts) {
            this._renderGhost(ctx, g, g === primaryTarget);
        }

        // 5. 魔法彈、Boss 遠程彈幕與世界粒子
        this._renderProjectiles(ctx);
        this._renderBossProjectiles(ctx);
        this._renderParticles(ctx, this.worldParticles);

        // 6. 大招子彈時間覆蓋層：發光參考符咒輪廓 + 玩家金色魔法墨水
        if (
            this.state === GAME_STATES.ULT_CASTING ||
            (this.state === GAME_STATES.PAUSED && this._pausedFromState === GAME_STATES.ULT_CASTING)
        ) {
            this._renderUltimateOverlay(ctx, screenCx, screenCy);
        }

        // 7. 結算衝擊波、閃電、真實時間特效粒子、漂浮文字
        this._renderShockwaves(ctx);
        this._renderLightnings(ctx);
        this._renderParticles(ctx, this.fxParticles);
        this._renderFloatingTexts(ctx);

        // 8. 受傷莓紅邊框閃爍
        if (this.damageFlash > 0.01) {
            ctx.fillStyle = `rgba(251, 113, 133, ${this.damageFlash * 0.30})`;
            ctx.fillRect(0, 0, w, h);
        }

        // 9. Boss 轉場 1.2s 深夜靛藍跨場淡入淡出與無框襯線橫幅 (──◇ BOSS APPROACHING ◇──)
        if (this.stagePhase === STAGE_PHASES.BOSS_TRANSITION) {
            this._renderBossTransitionOverlay(ctx, w, h);
        }

        ctx.restore();
    }

    _renderBackground(ctx, w, h, cx, cy) {
        this._renderScrollingBackground(ctx, w, h, cx, cy);

        // Same-stage Boss arena: deepen atmosphere smoothly inside the same corridor
        if (!this.isScrollingLayout()) {
            const stage = this.getCurrentStage();
            ctx.fillStyle = stage.bossTint || 'rgba(20, 14, 28, 0.36)';
            ctx.fillRect(0, 0, w, h);

            const bossGlow = ctx.createRadialGradient(
                w * 0.76,
                h * 0.48,
                30,
                w * 0.76,
                h * 0.48,
                Math.max(w, h) * 0.55
            );
            const ember = stage.bossEmberColor || '#e6b65c';
            bossGlow.addColorStop(0, `${ember}26`);
            bossGlow.addColorStop(0.55, `${ember}0d`);
            bossGlow.addColorStop(1, 'rgba(12, 8, 18, 0.42)');
            ctx.fillStyle = bossGlow;
            ctx.fillRect(0, 0, w, h);
        }
    }

    _renderScrollingBackground(ctx, w, h, cx, cy) {
        const stage = this.getCurrentStage();
        const img =
            this.assets.scrollingBgs?.[this.stageIndex] ||
            this.assets.scrollingBg ||
            this.assets.bossBg;
        if (img) {
            // Seamless horizontal parallax corridor scrolling (sky 0.25x, stone walkway 1.0x)
            const imgRatio = img.width / img.height;
            const bgH = h;
            const bgW = Math.max(w, Math.round(bgH * imgRatio));
            const skySplitRatio = stage.skySplitRatio ?? 0.36;
            const skySplitY = skySplitRatio > 0 ? Math.round(h * skySplitRatio) : 0;

            const drawSeamlessTiles = (scrollOffset, clipY, clipH) => {
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, clipY, w, clipH);
                ctx.clip();

                const subX = ((scrollOffset % bgW) + bgW) % bgW;
                const tilesNeeded = Math.ceil(w / bgW) + 2;

                for (let i = -1; i < tilesNeeded; i++) {
                    const drawX = Math.floor(i * bgW - subX);
                    ctx.drawImage(img, drawX, 0, bgW + 1, bgH);
                }
                ctx.restore();
            };

            if (skySplitY > 0) {
                drawSeamlessTiles(this.scrollX * 0.25, 0, skySplitY + 10);
                drawSeamlessTiles(this.scrollX, skySplitY, h - skySplitY);

                const horizonMist = ctx.createLinearGradient(0, skySplitY - 18, 0, skySplitY + 22);
                horizonMist.addColorStop(0, 'rgba(13, 18, 36, 0)');
                horizonMist.addColorStop(0.5, 'rgba(13, 18, 36, 0.20)');
                horizonMist.addColorStop(1, 'rgba(13, 18, 36, 0)');
                ctx.fillStyle = horizonMist;
                ctx.fillRect(0, skySplitY - 18, w, 40);

                for (const s of this.stars) {
                    if (s.y > skySplitRatio - 0.02) continue;
                    const sx = (((s.x * w - this.scrollX * 0.16) % w) + w) % w;
                    const sy = s.y * h;
                    const alpha = 0.20 + 0.40 * (0.5 + 0.5 * Math.sin(this.worldTime * s.speed + s.phase));
                    ctx.fillStyle = `rgba(246, 236, 215, ${alpha.toFixed(2)})`;
                    ctx.beginPath();
                    ctx.arc(sx, sy, s.r * 0.85, 0, Math.PI * 2);
                    ctx.fill();
                }
            } else {
                drawSeamlessTiles(this.scrollX, 0, h);
            }

            // Soft floating candle & starlight motes
            for (let i = 0; i < this.stars.length; i += 3) {
                const s = this.stars[i];
                const sx = (((s.x * w * 1.4 - this.scrollX * 0.55) % w) + w) % w;
                const sy = (0.14 + s.y * 0.66) * h + Math.sin(this.worldTime * (1.2 + s.speed * 0.4) + s.phase) * 7;
                const pulse = 0.5 + 0.5 * Math.sin(this.worldTime * (1.8 + s.speed) + s.phase);
                const isWarmCandle = i % 2 === 0;
                const alpha = (isWarmCandle ? 0.16 : 0.12) + pulse * 0.24;
                const radius = (isWarmCandle ? 2.1 : 1.5) + pulse * 1.0;
                ctx.fillStyle = isWarmCandle
                    ? `rgba(255, 224, 150, ${alpha.toFixed(2)})`
                    : `rgba(147, 226, 255, ${alpha.toFixed(2)})`;
                ctx.beginPath();
                ctx.arc(sx, sy, radius, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.fillStyle = 'rgba(14, 12, 24, 0.22)';
            ctx.fillRect(0, 0, w, h);

            if (stage.tint) {
                ctx.fillStyle = stage.tint;
                ctx.fillRect(0, 0, w, h);
            }
            const scrim = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.18, cx, cy, Math.max(w, h) * 0.78);
            scrim.addColorStop(0, 'rgba(14, 12, 24, 0.02)');
            scrim.addColorStop(0.62, 'rgba(14, 12, 24, 0.22)');
            scrim.addColorStop(1, 'rgba(10, 8, 18, 0.52)');
            ctx.fillStyle = scrim;
            ctx.fillRect(0, 0, w, h);
            return;
        }

        // 程式化橫向月夜石廊 Fallback
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#0b0e1e');
        grad.addColorStop(0.55, '#17133a');
        grad.addColorStop(1, '#1c1a2e');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        for (const s of this.stars) {
            const sx = (((s.x * w - this.scrollX * 0.2) % w) + w) % w;
            const alpha = 0.28 + 0.55 * (0.5 + 0.5 * Math.sin(this.worldTime * s.speed + s.phase));
            ctx.fillStyle = `rgba(255, 244, 184, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(sx, s.y * h * 0.55, s.r, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    _renderBossTransitionOverlay(ctx, w, h) {
        const progress = Math.max(0, Math.min(1, this.bossTransitionTimer / BOSS_TRANSITION_DURATION));
        // 0 -> 0.5 淡入至深夜靛藍不透明，0.5 -> 1.0 平滑淡出揭開圓形 Boss 競技場
        const fadeAlpha = progress < 0.5
            ? Math.sin((progress / 0.5) * (Math.PI / 2))
            : Math.cos(((progress - 0.5) / 0.5) * (Math.PI / 2));

        ctx.save();
        ctx.fillStyle = `rgba(21, 17, 30, ${(fadeAlpha * 0.90).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);

        const bannerAlpha = Math.min(1, fadeAlpha * 1.25);
        if (bannerAlpha > 0.02) {
            const stage = this.getCurrentStage();
            ctx.globalAlpha = bannerAlpha;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.shadowColor = 'rgba(16, 11, 24, 0.85)';
            ctx.shadowBlur = 16;

            ctx.font = '600 38px "Fraunces", "Cormorant Garamond", Georgia, serif';
            ctx.fillStyle = '#f6ecd7';
            ctx.fillText(stage.elite ? stage.elite.name : 'Stage Boss', w / 2, h * 0.46);

            ctx.font = 'italic 500 19px "Cormorant Garamond", Georgia, serif';
            ctx.fillStyle = '#e6b65c';
            ctx.fillText(`Guardian of ${stage.name}`, w / 2, h * 0.46 + 42);
        }
        ctx.restore();
    }

    _renderMagicCircleBase(ctx, cx, cy) {
        ctx.save();
        // 平貼於前景石板圓陣地面（透視壓扁）
        ctx.translate(cx, cy + 64);
        ctx.scale(1, 0.38);
        ctx.rotate(this.worldTime * 0.28);

        const r = 104;
        ctx.strokeStyle = this.ultCharge >= 100
            ? 'rgba(251, 191, 36, 0.78)'
            : 'rgba(110, 231, 249, 0.42)';
        ctx.lineWidth = this.ultCharge >= 100 ? 2.8 : 2.0;
        ctx.shadowColor = this.ultCharge >= 100 ? 'rgba(251, 191, 36, 0.55)' : 'rgba(110, 231, 249, 0.45)';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = this.ultCharge >= 100
            ? 'rgba(243, 239, 230, 0.65)'
            : 'rgba(226, 217, 195, 0.34)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, r - 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // 內接六角星魔法光陣
        ctx.strokeStyle = this.ultCharge >= 100
            ? 'rgba(251, 191, 36, 0.48)'
            : 'rgba(110, 231, 249, 0.24)';
        for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            for (let i = 0; i <= 3; i++) {
                const a = (i * Math.PI * 2) / 3 + k * (Math.PI / 3);
                const px = Math.cos(a) * (r - 14);
                const py = Math.sin(a) * (r - 14);
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.stroke();
        }

        ctx.restore();
    }

    _updateCatAnimation(realDt) {
        const anim = this.catAnim;
        if (!anim) return;

        anim.castTimer = Math.max(0, anim.castTimer - realDt);
        if (anim.blendDuration <= 0.001) {
            anim.blend = 1;
        } else {
            anim.blend = Math.min(1, anim.blend + realDt / anim.blendDuration);
        }

        const cf = this.assets.catFrames || {};
        const baseCat = this.assets.cat || null;
        const hasRunSheet = Array.isArray(cf.runSheet) && cf.runSheet.length >= 4;
        const runSheetFps = 9.5;
        const isScrolling = this.isScrollingLayout();
        const walkFactor = isScrolling ? Math.min(1, this.scrollSpeed / SCROLL_MAX_SPEED) : 0;

        // 輕快小跑步踏步節奏：與 8 格雙步循環（每 4 格一步：著地→下壓→通過→騰空）精準同步
        if (isScrolling && walkFactor > 0.22 && this.state === GAME_STATES.PLAYING) {
            const stepIndex = hasRunSheet
                ? Math.floor((this.walkCycle * runSheetFps) / 4)
                : Math.floor((this.walkCycle * Math.PI * 3.5) / Math.PI);
            if (stepIndex !== anim.lastStepIndex) {
                anim.lastStepIndex = stepIndex;
                const { x: cx, y: cy } = this.getCatAnchor();
                for (let i = 0; i < 3; i++) {
                    this.worldParticles.push({
                        x: cx - 10 + (Math.random() - 0.5) * 18,
                        y: cy + 62 + (Math.random() - 0.5) * 6,
                        vx: -this.scrollSpeed * (0.55 + Math.random() * 0.35) - 12,
                        vy: -14 - Math.random() * 22,
                        size: 2.0 + Math.random() * 2.2,
                        color: Math.random() < 0.65 ? '#E2D9C3' : '#94A3B8',
                        life: 0.28 + Math.random() * 0.2,
                        maxLife: 0.48
                    });
                }
                // 跑動時魔杖前端飄散細微星光粒子，強化前進速度感
                const wand = this.getCatWandTip();
                this.worldParticles.push({
                    x: wand.x + (Math.random() - 0.5) * 8,
                    y: wand.y + (Math.random() - 0.5) * 8,
                    vx: -this.scrollSpeed * 0.45 - 10,
                    vy: -8 + (Math.random() - 0.5) * 16,
                    size: 1.8 + Math.random() * 1.6,
                    color: this.ultCharge >= 100 ? '#FDE047' : '#6EE7F9',
                    life: 0.26 + Math.random() * 0.16,
                    maxLife: 0.42
                });
            }
        } else if (walkFactor <= 0.08) {
            anim.lastStepIndex = -1;
        }

        let nextPose = 'idle';
        let nextFrame = baseCat;
        let nextFlip = isScrolling;
        let nextBlendDur = 0.08;

        const isCasting = this.state === GAME_STATES.ULT_CASTING || anim.castTimer > 0;

        if (isCasting && cf.cast) {
            nextPose = 'cast';
            nextFrame = cf.cast;
            nextFlip = this.catFacingRight === false;
            nextBlendDur = 0;
        } else if (isScrolling && walkFactor > 0.08 && hasRunSheet) {
            // 4-frame Row 0 running animation between waves while corridor scrolls!
            const idx = Math.floor(this.walkCycle * runSheetFps) % cf.runSheet.length;
            nextPose = walkFactor > 0.35 ? 'run' : 'walk';
            nextFrame = cf.runSheet[idx];
            nextFlip = false;
            nextBlendDur = 0;
        } else if (baseCat) {
            nextPose = 'idle';
            nextFrame = baseCat;
            // Base cat.png faces left, so flip when facing right
            nextFlip = this.catFacingRight !== false;
            nextBlendDur = 0;
        } else if (cf.stand) {
            nextPose = 'stand';
            nextFrame = cf.stand;
            nextFlip = this.catFacingRight === false;
            nextBlendDur = 0;
        }

        anim.pose = nextPose;
        if (nextFrame && (nextFrame !== anim.currentFrame || nextFlip !== anim.currentFlip)) {
            anim.prevFrame = anim.currentFrame;
            anim.prevFlip = anim.currentFlip;
            anim.currentFrame = nextFrame;
            anim.currentFlip = nextFlip;
            anim.blendDuration = nextBlendDur;
            anim.blend = nextBlendDur <= 0.001 || !anim.prevFrame ? 1 : 0;
        }
    }

    _renderMagicCat(ctx, cx, cy) {
        const isScrolling = this.isScrollingLayout();
        const walkFactor = isScrolling ? Math.min(1, this.scrollSpeed / SCROLL_MAX_SPEED) : 0;
        const hasRunSheet = Array.isArray(this.assets.catFrames?.runSheet) && this.assets.catFrames.runSheet.length >= 8;
        const idleBob = Math.sin(this.worldTime * 2.8) * 2.0;

        let hopLift = 0;
        let squashWave = 0;
        let airborneFactor = 0;
        let forwardLeanRad = 0;

        if (isScrolling && hasRunSheet) {
            // 與 8 格精靈表（4 格/步：0著地、1下壓、2通過、3騰空）相位精準對齊
            // 精靈表本身已含自然上下跳動，這裡疊加柔和前傾與微妙彈性，避免過度彈跳
            const stepAngle = ((this.walkCycle * 12.0) / 4) * Math.PI * 2;
            const downWave = Math.sin(stepAngle); // +1 在下壓幀 (1,5)，-1 在騰空幀 (3,7)
            airborneFactor = Math.max(0, -downWave) * walkFactor;
            hopLift = airborneFactor * 4.0;
            squashWave = downWave * walkFactor;
            forwardLeanRad = (0.095 + Math.cos(stepAngle) * 0.026) * walkFactor;
        } else if (isScrolling) {
            const stridePhase = this.walkCycle * Math.PI * 3.5;
            hopLift = Math.pow(Math.abs(Math.sin(stridePhase)), 0.76) * 9.5 * walkFactor;
            airborneFactor = hopLift / 9.5;
            squashWave = Math.cos(stridePhase * 2) * walkFactor;
            forwardLeanRad = (0.036 + Math.sin(stridePhase) * 0.035) * walkFactor;
        }

        const breathSquash = Math.sin(this.worldTime * 2.8) * 0.018 * (1 - walkFactor);
        const recoilScale = 1 + this.catRecoil * 0.08;
        const squashAmt = hasRunSheet ? 0.036 : 0.055;
        const scaleX = (1 + squashWave * squashAmt - breathSquash) * recoilScale;
        const scaleY = (1 - squashWave * squashAmt + breathSquash) * recoilScale;
        const bobY = idleBob * (1 - walkFactor) - hopLift;

        // 1. 動態接觸陰影（騰空幀微縮變淡、下壓著地幀放大變實）
        const shadowScale = 1 - airborneFactor * 0.22 + Math.max(0, squashWave) * 0.05;
        const shadowAlpha = 1 - airborneFactor * 0.28;
        ctx.save();
        ctx.translate(cx, cy + 68);
        ctx.scale(shadowScale, 0.3 * shadowScale);
        ctx.globalAlpha = shadowAlpha;
        const shadowGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, 64);
        shadowGrad.addColorStop(0, 'rgba(12, 16, 32, 0.68)');
        shadowGrad.addColorStop(0.55, 'rgba(12, 16, 32, 0.36)');
        shadowGrad.addColorStop(1, 'rgba(12, 16, 32, 0)');
        ctx.fillStyle = shadowGrad;
        ctx.beginPath();
        ctx.arc(0, 0, 64, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 以腳底著地點 (cy + 66) 作為壓扁拉伸與前傾軸心，讓腳掌穩固貼地不浮空
        const footPivotY = 66;
        ctx.save();
        ctx.translate(cx, cy + footPivotY + bobY);
        if (forwardLeanRad !== 0) {
            ctx.rotate(forwardLeanRad);
        }
        ctx.scale(scaleX, scaleY);
        ctx.translate(0, -footPivotY);

        // 施法星光微光（冰藍星塵 / 滿能燭火金）
        if (this.catCastGlow > 0.01 || this.ultCharge >= 100) {
            const glowR = 84 + Math.sin(this.realTime * 6) * 6;
            const g = ctx.createRadialGradient(0, 0, 14, 0, 0, glowR);
            g.addColorStop(0, this.ultCharge >= 100 ? 'rgba(251, 191, 36, 0.42)' : 'rgba(110, 231, 249, 0.38)');
            g.addColorStop(1, 'rgba(110, 231, 249, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(0, 0, glowR, 0, Math.PI * 2);
            ctx.fill();
        }

        const anim = this.catAnim;
        const activeFrame = anim?.currentFrame || this.assets.cat;
        if (activeFrame) {
            const size = 160;
            const flipX = Boolean(anim?.currentFlip);
            ctx.save();
            if (flipX) {
                ctx.scale(-1, 1);
            }
            ctx.drawImage(activeFrame, -size / 2, -size / 2, size, size);
            ctx.restore();
            ctx.restore();
            return;
        }

        // 高品質向量魔法黑貓 Fallback
        ctx.scale(1.35, 1.35);
        // 披風 / 身體
        ctx.fillStyle = '#1e1b2e';
        ctx.beginPath();
        ctx.ellipse(0, 18, 25, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        // 尾巴
        ctx.strokeStyle = '#1e1b2e';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(20, 24);
        ctx.quadraticCurveTo(40, 14 + Math.sin(this.worldTime * 5) * 6, 36, -2);
        ctx.stroke();

        // 貓頭
        ctx.fillStyle = '#27233a';
        ctx.beginPath();
        ctx.arc(0, -4, 23, 0, Math.PI * 2);
        ctx.fill();

        // 貓耳
        ctx.beginPath();
        ctx.moveTo(-18, -16);
        ctx.lineTo(-22, -34);
        ctx.lineTo(-5, -24);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(18, -16);
        ctx.lineTo(22, -34);
        ctx.lineTo(5, -24);
        ctx.closePath();
        ctx.fill();

        // 巫師尖帽
        ctx.fillStyle = '#4c1d95';
        ctx.beginPath();
        ctx.ellipse(0, -23, 30, 7, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(-19, -23);
        ctx.lineTo(2, -56);
        ctx.lineTo(19, -23);
        ctx.closePath();
        ctx.fill();

        // 金色帽帶
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-16, -24);
        ctx.lineTo(16, -24);
        ctx.stroke();

        // 發光大眼
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.ellipse(-8, -4, 4.5, 5.5, 0, 0, Math.PI * 2);
        ctx.ellipse(8, -4, 4.5, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.ellipse(-8, -4, 2, 4.2, 0, 0, Math.PI * 2);
        ctx.ellipse(8, -4, 2, 4.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // 魔杖
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(18, 12);
        ctx.lineTo(38, -12);
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(39, -13, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.restore();
    }

    _renderGhost(ctx, g, isPrimaryTarget = false) {
        ctx.save();
        const bobY = Math.sin(g.bobPhase) * (g.bobAmp || 5);
        ctx.translate(g.x, g.y + bobY);

        // 菁英 / Boss 專屬壓迫感暗影氣場與多層魔法法陣
        if (g.isElite || g.isBoss) {
            const ringColor = g.ringColor || '#d4ae62';
            const auraPulse = 1 + Math.sin(this.worldTime * 2.6) * 0.045;
            if (g.isBoss) {
                // 深淵壓迫暗霧底層（襯托龐大頭目輪廓）
                const shadowAuraR = (g.radius + 78) * auraPulse;
                const darkMist = ctx.createRadialGradient(0, 8, g.radius * 0.2, 0, 8, shadowAuraR);
                darkMist.addColorStop(0, 'rgba(6, 8, 16, 0.72)');
                darkMist.addColorStop(0.55, 'rgba(10, 12, 24, 0.42)');
                darkMist.addColorStop(1, 'rgba(10, 12, 24, 0)');
                ctx.fillStyle = darkMist;
                ctx.beginPath();
                ctx.arc(0, 8, shadowAuraR, 0, Math.PI * 2);
                ctx.fill();

                // 頭目專屬威壓色暈（古金 / 幽青 / 緋紅）
                const tintRgb = g.eliteType === 'SOUL_WARDEN'
                    ? '212, 74, 74'
                    : g.eliteType === 'PHANTOM_WEAVER'
                        ? '110, 200, 235'
                        : '212, 174, 98';
                const auraGrad = ctx.createRadialGradient(0, 0, g.radius * 0.28, 0, 0, (g.radius + 54) * auraPulse);
                auraGrad.addColorStop(0, `rgba(${tintRgb}, 0.26)`);
                auraGrad.addColorStop(0.58, `rgba(${tintRgb}, 0.14)`);
                auraGrad.addColorStop(1, `rgba(${tintRgb}, 0)`);
                ctx.fillStyle = auraGrad;
                ctx.beginPath();
                ctx.arc(0, 0, (g.radius + 54) * auraPulse, 0, Math.PI * 2);
                ctx.fill();
            }

            // 內層古法陣細環
            ctx.save();
            ctx.globalAlpha = g.isBoss ? 0.62 : 0.85;
            ctx.strokeStyle = ringColor;
            ctx.lineWidth = g.isBoss ? 1.8 : 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, g.radius + (g.isBoss ? 26 : 7), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();

            if (g.isBoss || g.eliteType === 'PHANTOM_WEAVER' || g.eliteType === 'SOUL_WARDEN') {
                ctx.save();
                ctx.rotate(this.worldTime * (g.eliteType === 'SOUL_WARDEN' ? -0.65 : 0.8));
                ctx.setLineDash(g.isBoss ? [12, 8] : [8, 6]);
                ctx.strokeStyle = g.isBoss
                    ? 'rgba(226, 217, 195, 0.52)'
                    : g.eliteType === 'SOUL_WARDEN'
                        ? 'rgba(212, 174, 98, 0.72)'
                        : 'rgba(124, 168, 201, 0.65)';
                ctx.lineWidth = g.isBoss ? 1.5 : 1.6;
                ctx.beginPath();
                ctx.arc(0, 0, g.radius + (g.isBoss ? 38 : 14), 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
        }

        const bossSprite = g.isBoss && g.currentFrame
            ? g.currentFrame
            : (g.isBoss || g.isElite) && g.eliteType
                ? this.assets.bosses?.[g.eliteType]
                : null;

        // Clear windup telegraphing: converging arcane circle + pulsing target line toward the Cat
        if (g.isBoss && g.animState === 'windup') {
            const { x: catX, y: catY } = this.getCatAnchor();
            const p = Math.min(1, (g.animTimer || 0) / 1.05);
            const ease = 1 - Math.pow(1 - p, 2);
            const originX = -g.radius * 0.48;
            const originY = g.radius * 0.1;

            ctx.save();
            ctx.setLineDash([8, 8]);
            ctx.strokeStyle = g.ringColor || '#e6b65c';
            ctx.globalAlpha = 0.22 + 0.52 * ease;
            ctx.lineWidth = 1.6 + ease * 1.4;
            ctx.beginPath();
            ctx.moveTo(originX, originY);
            ctx.lineTo(catX - g.x, (catY - g.y) - bobY);
            ctx.stroke();
            ctx.setLineDash([]);

            // Converging charge orb at the Boss's weapon/hand
            const chargeR = Math.max(8, 52 * (1 - 0.72 * ease));
            ctx.globalAlpha = 0.4 + 0.55 * ease;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.arc(originX, originY, chargeR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = '#fffaf0';
            ctx.beginPath();
            ctx.arc(originX, originY, 5 + 8 * ease, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Soul Warden interruptible summon chant ring
        if (g.isBoss && g.chantActive) {
            const ratio = Math.max(0, Math.min(1, (g.chantTimer ?? 0) / (g.chantDuration || 3.8)));
            ctx.save();
            ctx.strokeStyle = 'rgba(232, 122, 107, 0.30)';
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.arc(0, 0, g.radius + 42, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = '#fb7185';
            ctx.lineWidth = 6;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(0, 0, g.radius + 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
            ctx.stroke();
            ctx.restore();
        }

        const drawSpriteWithFlash = (img, size, sx = 1, sy = 1, offsetX = 0, offsetY = 0, tilt = 0, flipX = false) => {
            const sq = g.hitSquash || 0;
            const finalSx = sx * (1 + sq * 0.16) * (flipX ? -1 : 1);
            const finalSy = sy * (1 - sq * 0.14);

            ctx.save();
            ctx.translate(offsetX, offsetY);
            ctx.rotate(tilt);
            ctx.scale(finalSx, finalSy);
            ctx.drawImage(img, -size / 2, -size / 2, size, size);

            if (g.hitFlash > 0 && this._flashCanvas && this._flashCtx) {
                const fc = this._flashCanvas;
                const fctx = this._flashCtx;
                if (fc.width !== size || fc.height !== size) {
                    fc.width = size;
                    fc.height = size;
                }
                fctx.clearRect(0, 0, size, size);
                fctx.globalCompositeOperation = 'source-over';
                fctx.drawImage(img, 0, 0, size, size);
                fctx.globalCompositeOperation = 'source-atop';
                fctx.fillStyle = '#fffaf0';
                fctx.fillRect(0, 0, size, size);
                fctx.globalCompositeOperation = 'source-over';

                ctx.globalAlpha = Math.min(0.85, g.hitFlash * 5.2);
                ctx.drawImage(fc, -size / 2, -size / 2, size, size);
                ctx.globalAlpha = 1;
            }
            ctx.restore();
        };

        if (bossSprite) {
            const baseSize = Math.round(g.isBoss ? g.radius * 3.45 : g.radius * 2.8);
            let sx = 1 + Math.sin(this.worldTime * 2.8 + g.bobPhase) * 0.028;
            let sy = 1 - Math.sin(this.worldTime * 2.8 + g.bobPhase) * 0.022;
            let tilt = Math.sin(this.worldTime * 1.7 + g.bobPhase) * 0.032;
            let offsetX = 0;
            let offsetY = 0;

            if (g.isBoss) {
                if (g.animState === 'windup') {
                    const p = Math.min(1, (g.animTimer || 0) / 1.05);
                    const ease = 1 - Math.pow(1 - p, 3);
                    sx = 1 - 0.07 * ease;
                    sy = 1 + 0.07 * ease;
                    offsetY = -10 * ease;
                    offsetX = Math.sin(this.realTime * 48) * 2.2 * ease;
                    tilt = -0.04 * ease;
                } else if (g.animState === 'attack') {
                    const p = Math.min(1, (g.animTimer || 0) / 0.42);
                    const snap = Math.sin(p * Math.PI);
                    sx = 1 + 0.1 * snap;
                    sy = 1 - 0.07 * snap;
                    offsetX = -14 * snap;
                    tilt = -0.06 * snap;
                } else if (g.animState === 'recover') {
                    const p = Math.min(1, (g.animTimer || 0) / 0.35);
                    const rem = 1 - p;
                    sx = 1 + 0.03 * rem;
                    sy = 1 - 0.02 * rem;
                }
            }

            if (g.isBoss && g.afterimages && g.afterimages.length > 0) {
                for (const ai of g.afterimages) {
                    ctx.save();
                    ctx.globalAlpha = Math.max(0, ai.alpha * 0.45);
                    ctx.drawImage(
                        bossSprite,
                        (ai.x - g.x) - baseSize / 2,
                        (ai.y - g.y) - baseSize / 2,
                        baseSize,
                        baseSize
                    );
                    ctx.restore();
                }
            }

            drawSpriteWithFlash(bossSprite, baseSize, sx, sy, offsetX, offsetY, tilt, g.x < this.width * 0.5);
        } else if (this.assets.ghost || this.assets.ghostVariants?.some(Boolean)) {
            const ghostSprite = (g.variantIndex != null && this.assets.ghostVariants?.[g.variantIndex])
                || this.assets.ghost
                || this.assets.ghostVariants.find(Boolean);
            const size = g.spriteSize || 98;
            // Rare Healing Wisp soft pink heart aura
            if (g.isHealer) {
                const auraR = size * 0.62 + Math.sin(this.realTime * 6) * 4;
                const hg = ctx.createRadialGradient(0, 0, 8, 0, 0, auraR);
                hg.addColorStop(0, 'rgba(251, 113, 133, 0.42)');
                hg.addColorStop(1, 'rgba(251, 113, 133, 0)');
                ctx.fillStyle = hg;
                ctx.beginPath();
                ctx.arc(0, 0, auraR, 0, Math.PI * 2);
                ctx.fill();
            }
            // Flip left-side ghosts horizontally so every ghost faces inward toward the center Cat
            const faceRight = g.x < this.width * 0.5;
            drawSpriteWithFlash(ghostSprite, size, 1, 1, 0, 0, 0, faceRight);
        } else {
            // 向量幽靈 Fallback
            const r = g.radius;
            const bodyGrad = ctx.createRadialGradient(-6, -10, 4, 0, 0, r * 1.2);
            if (g.isElite) {
                bodyGrad.addColorStop(0, '#f5d0fe');
                bodyGrad.addColorStop(1, '#7e22ce');
            } else {
                bodyGrad.addColorStop(0, '#f8fafc');
                bodyGrad.addColorStop(1, '#94a3b8');
            }

            ctx.fillStyle = bodyGrad;
            ctx.shadowColor = g.isElite ? 'rgba(192, 132, 252, 0.7)' : 'rgba(148, 163, 184, 0.45)';
            ctx.shadowBlur = 14;

            ctx.beginPath();
            ctx.arc(0, -4, r * 0.88, Math.PI, 0, false);
            ctx.lineTo(r * 0.88, r * 0.78);
            ctx.quadraticCurveTo(r * 0.45, r * 0.42, 0, r * 0.85);
            ctx.quadraticCurveTo(-r * 0.45, r * 0.42, -r * 0.88, r * 0.78);
            ctx.closePath();
            ctx.fill();
            ctx.shadowBlur = 0;

            // 幽靈眼睛
            ctx.fillStyle = g.isElite ? '#fde047' : '#0f172a';
            ctx.beginPath();
            ctx.arc(-r * 0.26, -r * 0.22, r * 0.13, 0, Math.PI * 2);
            ctx.arc(r * 0.26, -r * 0.22, r * 0.13, 0, Math.PI * 2);
            ctx.fill();

            // 菁英皇冠
            if (g.isElite) {
                ctx.fillStyle = '#facc15';
                ctx.beginPath();
                ctx.moveTo(-12, -r - 2);
                ctx.lineTo(-10, -r - 13);
                ctx.lineTo(-3, -r - 6);
                ctx.lineTo(0, -r - 15);
                ctx.lineTo(3, -r - 6);
                ctx.lineTo(10, -r - 13);
                ctx.lineTo(12, -r - 2);
                ctx.closePath();
                ctx.fill();
            }
        }

        // Clean matte storybook hand-sign seals above EVERY enemy (zero neon glow, zero blocking diamonds!)
        if (this.state === GAME_STATES.PLAYING) {
            const activeSeals = (g.isBoss && g.chantActive && g.chantSeals?.length)
                ? g.chantSeals
                : g.seals;
            const activeIdx = (g.isBoss && g.chantActive && g.chantSeals?.length)
                ? (g.chantIndex ?? 0)
                : (g.sealIndex ?? 0);
            const isChant = Boolean(g.isBoss && g.chantActive && g.chantSeals?.length);

            if (Array.isArray(activeSeals) && activeSeals.length > 0 && activeIdx < activeSeals.length) {
                const remainingCount = activeSeals.length - activeIdx;
                const gap = 32;
                const rawIndicatorY = g.isBoss ? -g.radius - 42 : -g.radius - 26;
                // Keep head-mounted seals safely below the top HUD / Boss HP bar on any viewport height
                const minScreenY = 122;
                const indicatorY = Math.max(minScreenY - (g.y + bobY), rawIndicatorY);
                const firstX = -((remainingCount - 1) * gap) / 2;

                ctx.save();
                ctx.shadowBlur = 0;
                for (let k = 0; k < remainingCount; k++) {
                    const sealId = activeSeals[activeIdx + k];
                    const meta = GESTURES[sealId] || GESTURES.POINT;
                    const sx = firstX + k * gap;
                    const isLead = k === 0;
                    const pulse = isLead ? (1 + Math.sin(this.realTime * 6.5) * 0.06) : 1;
                    const symSize = (isLead ? 12.5 : 9.5) * pulse;
                    const pigment = isChant ? '#d96b6b' : (meta.color || '#e6b94c');

                    ctx.save();
                    ctx.globalAlpha = isLead ? 1 : 0.80;
                    // Matte dark ink outline + clean flat gouache pigment (zero neon bloom)
                    this._drawGestureSymbol(ctx, sealId, sx, indicatorY, symSize + 1.0, '#1c1526', true);
                    this._drawGestureSymbol(ctx, sealId, sx, indicatorY, symSize, pigment, false);
                    ctx.restore();
                }
                ctx.restore();
            }
        }

        ctx.restore();
    }

    // Icon-only status badge under the cat (ZERO English text!)
    _renderSpellSealBar(ctx, cx, cy) {
        const baseY = Math.min(this.height - 34, cy + 88);

        ctx.save();
        // Compact circular gesture echo icon only (pulses briefly when a sign is performed)
        if (this.lastDetectedGesture && this.lastDetectedGestureTimer > 0) {
            const meta = GESTURES[this.lastDetectedGesture] || GESTURES.POINT;
            const alpha = Math.min(1, this.lastDetectedGestureTimer * 2.2);
            const pop = 1 + Math.max(0, (this.lastDetectedGestureTimer - 0.65) * 0.9);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(cx, baseY);
            ctx.scale(pop, pop);
            ctx.fillStyle = 'rgba(20, 14, 30, 0.72)';
            ctx.strokeStyle = meta.color;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, 19, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            this._drawGestureSymbol(ctx, this.lastDetectedGesture, 0, 0, 11.5, meta.color, false);
            ctx.restore();
        }

        // Boss stage: pure visual Parry Shield icon + circular cooldown arc (no English words!)
        if (this.stagePhase === STAGE_PHASES.BOSS_STAGE) {
            const sx = cx + (this.lastDetectedGesture && this.lastDetectedGestureTimer > 0 ? 50 : 0);
            const sy = baseY;
            const r = 17;
            const isActive = this.shieldTimer > 0;
            const isCooling = !isActive && this.shieldCooldown > 0;
            const progress = isActive
                ? Math.max(0, Math.min(1, this.shieldTimer / BOSS_SHIELD_DURATION))
                : isCooling
                    ? Math.max(0, Math.min(1, 1 - this.shieldCooldown / BOSS_SHIELD_COOLDOWN))
                    : 1;

            ctx.save();
            ctx.translate(sx, sy);
            ctx.fillStyle = isActive
                ? 'rgba(56, 189, 248, 0.28)'
                : 'rgba(20, 14, 30, 0.70)';
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.fill();

            // Cooldown / active arc
            ctx.strokeStyle = isActive ? '#7fd8e8' : (isCooling ? '#e6b65c' : '#7fd8e8');
            ctx.lineWidth = 2.6;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
            ctx.stroke();

            // Simple crisp shield glyph
            ctx.globalAlpha = isCooling ? 0.45 : 1;
            ctx.strokeStyle = isActive ? '#fffaf0' : '#7fd8e8';
            ctx.lineWidth = 1.9;
            ctx.beginPath();
            ctx.moveTo(0, -7);
            ctx.lineTo(6.5, -4);
            ctx.lineTo(6.5, 1.5);
            ctx.quadraticCurveTo(6.5, 6, 0, 8.5);
            ctx.quadraticCurveTo(-6.5, 6, -6.5, 1.5);
            ctx.lineTo(-6.5, -4);
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
        }

        ctx.restore();
    }

    _drawGestureSymbol(ctx, gestureId, cx, cy, size, color, isOutline = false) {
        ctx.save();
        ctx.translate(cx, cy);
        const s = size / 12;
        ctx.scale(s, s);
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = isOutline ? 4.4 : 2.55;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (gestureId === 'POINT') {
            // Index finger pointing up + folded fist base
            ctx.beginPath();
            ctx.moveTo(-1.5, 2);
            ctx.lineTo(-1.5, -8.5);
            ctx.arc(0, -8.5, 1.5, Math.PI, 0);
            ctx.lineTo(1.5, 2);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(-5.5, 2.5);
            ctx.lineTo(-5.5, 6.5);
            ctx.quadraticCurveTo(-5.5, 9.5, -1, 9.5);
            ctx.lineTo(3, 9.5);
            ctx.quadraticCurveTo(6.5, 9.5, 6.5, 5.5);
            ctx.lineTo(6.5, 2.5);
            ctx.quadraticCurveTo(6.5, 0.5, 4.5, 0.5);
            ctx.lineTo(-3.5, 0.5);
            ctx.quadraticCurveTo(-5.5, 0.5, -5.5, 2.5);
            ctx.closePath();
            ctx.stroke();
        } else if (gestureId === 'PEACE') {
            // V-sign: index & middle fingers up + folded palm
            ctx.beginPath();
            ctx.moveTo(-1.8, 1.5);
            ctx.lineTo(-4.8, -8.5);
            ctx.moveTo(1.8, 1.5);
            ctx.lineTo(4.8, -8.5);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(-5.5, 2.5);
            ctx.lineTo(-5.5, 6.5);
            ctx.quadraticCurveTo(-5.5, 9.5, 0, 9.5);
            ctx.quadraticCurveTo(5.5, 9.5, 5.5, 6.5);
            ctx.lineTo(5.5, 2.5);
            ctx.quadraticCurveTo(5.5, 0.8, 3.5, 0.8);
            ctx.lineTo(-3.5, 0.8);
            ctx.quadraticCurveTo(-5.5, 0.8, -5.5, 2.5);
            ctx.closePath();
            ctx.stroke();
        } else if (gestureId === 'OK') {
            // OK sign: thumb-index circle + 3 extended fingers
            ctx.beginPath();
            ctx.arc(-2.6, 2.2, 3.4, 0, Math.PI * 2);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(0.2, -0.8);
            ctx.lineTo(0.2, -8.8);
            ctx.moveTo(3.2, -0.2);
            ctx.lineTo(4.2, -8.2);
            ctx.moveTo(5.8, 1.2);
            ctx.lineTo(7.6, -5.2);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(-5.4, 4.5);
            ctx.quadraticCurveTo(-4.2, 9.4, 1.2, 9.4);
            ctx.quadraticCurveTo(6.2, 9.4, 6.6, 4.2);
            ctx.stroke();
        } else if (gestureId === 'THUMB') {
            // Thumbs-up: upright thumb + curled fist
            ctx.beginPath();
            ctx.moveTo(-2.2, -0.5);
            ctx.lineTo(-1.8, -7.8);
            ctx.arc(-0.3, -7.8, 1.5, Math.PI, 0);
            ctx.lineTo(1.2, -1.2);
            ctx.stroke();

            ctx.beginPath();
            ctx.roundRect(-5.8, -1.2, 11.6, 10.2, 3.5);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(1.2, 2.2);
            ctx.lineTo(5.8, 2.2);
            ctx.moveTo(1.2, 5.6);
            ctx.lineTo(5.8, 5.6);
            ctx.stroke();
        } else if (gestureId === 'SHAKA') {
            // Shaka (6): thumb & pinky extended outward, middle 3 fingers folded
            ctx.beginPath();
            ctx.moveTo(-4.2, 0.8);
            ctx.lineTo(-9.2, -4.6);
            ctx.moveTo(4.2, 0.8);
            ctx.lineTo(9.2, -4.2);
            ctx.stroke();

            ctx.beginPath();
            ctx.roundRect(-4.6, -1.2, 9.2, 10.2, 3.6);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(-1.5, -1.2);
            ctx.lineTo(-1.5, 3.2);
            ctx.moveTo(1.5, -1.2);
            ctx.lineTo(1.5, 3.2);
            ctx.stroke();
        } else if (gestureId === 'FIST') {
            // Closed fist with knuckle divisions
            ctx.beginPath();
            ctx.roundRect(-7, -4.5, 14, 12.5, 4.5);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-3.5, -4.5);
            ctx.lineTo(-3.5, 0.5);
            ctx.moveTo(0, -4.5);
            ctx.lineTo(0, 0.5);
            ctx.moveTo(3.5, -4.5);
            ctx.lineTo(3.5, 0.5);
            ctx.moveTo(-5.5, 1.5);
            ctx.lineTo(3, 1.5);
            ctx.stroke();
        } else if (gestureId === 'PALM') {
            // Open 5-finger palm
            ctx.beginPath();
            ctx.moveTo(-7.2, 2.5);
            ctx.lineTo(-8.8, -2.5);
            ctx.moveTo(-4.2, 0.5);
            ctx.lineTo(-5.2, -7.8);
            ctx.moveTo(-1, 0);
            ctx.lineTo(-1, -9.2);
            ctx.moveTo(2.4, 0.3);
            ctx.lineTo(3.2, -8.2);
            ctx.moveTo(5.4, 1.8);
            ctx.lineTo(7.2, -4.8);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(-6.2, 2);
            ctx.quadraticCurveTo(-6.5, 9, 0, 9.2);
            ctx.quadraticCurveTo(6.5, 9, 6.2, 2);
            ctx.stroke();
        }

        ctx.restore();
    }

    _renderCatShield(ctx, cx, cy) {
        if (this.shieldTimer <= 0) return;

        const ratio = Math.max(0, Math.min(1, this.shieldTimer / BOSS_SHIELD_DURATION));
        const r = 86 + this.shieldFlash * 8 + Math.sin(this.realTime * 10) * 2.2;
        const alpha = Math.min(1, ratio * 3.5) * (0.72 + this.shieldFlash * 0.28);

        ctx.save();
        ctx.translate(cx, cy - 4);
        ctx.globalAlpha = alpha;

        // 1. 半透明冰藍能量護盾穹頂
        const domeGrad = ctx.createRadialGradient(0, -18, r * 0.12, 0, 0, r);
        domeGrad.addColorStop(0, 'rgba(110, 231, 249, 0.06)');
        domeGrad.addColorStop(0.68, 'rgba(56, 189, 248, 0.18)');
        domeGrad.addColorStop(0.92, 'rgba(110, 231, 249, 0.48)');
        domeGrad.addColorStop(1, 'rgba(254, 240, 138, 0.55)');
        ctx.fillStyle = domeGrad;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();

        // 2. 旋轉符文外環
        ctx.save();
        ctx.rotate(this.realTime * 1.4);
        ctx.strokeStyle = this.shieldFlash > 0.2 ? '#FEF08A' : '#6EE7F9';
        ctx.lineWidth = 2.6 + this.shieldFlash * 2;
        ctx.shadowColor = '#6EE7F9';
        ctx.shadowBlur = 16 + this.shieldFlash * 10;
        ctx.setLineDash([16, 10]);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // 3. 剩餘持續時間圓弧指示
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.stroke();

        ctx.restore();
    }

    _renderBossProjectiles(ctx) {
        for (const orb of this.bossProjectiles) {
            ctx.save();
            // 拖尾光痕
            if (orb.trail.length > 1) {
                for (let i = 1; i < orb.trail.length; i++) {
                    const t = i / orb.trail.length;
                    ctx.strokeStyle = orb.color;
                    ctx.globalAlpha = t * 0.55;
                    ctx.lineWidth = orb.radius * 1.15 * t;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(orb.trail[i - 1].x, orb.trail[i - 1].y);
                    ctx.lineTo(orb.trail[i].x, orb.trail[i].y);
                    ctx.stroke();
                }
            }

            ctx.globalAlpha = 1;
            ctx.translate(orb.x, orb.y);

            // 外圍光暈
            const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, orb.radius * 2.1);
            glow.addColorStop(0, orb.coreColor);
            glow.addColorStop(0.38, orb.color);
            glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(0, 0, orb.radius * 2.1, 0, Math.PI * 2);
            ctx.fill();

            // 旋轉能量符環
            ctx.rotate(orb.spin);
            ctx.strokeStyle = orb.color;
            ctx.lineWidth = 2.2;
            ctx.setLineDash([7, 5]);
            ctx.beginPath();
            ctx.arc(0, 0, orb.radius * 1.18, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);

            // 熾亮核心
            ctx.fillStyle = orb.coreColor;
            ctx.shadowColor = orb.color;
            ctx.shadowBlur = 16;
            ctx.beginPath();
            ctx.arc(0, 0, orb.radius * 0.52, 0, Math.PI * 2);
            ctx.fill();

            ctx.restore();
        }
    }

    _renderProjectiles(ctx) {
        for (const p of this.projectiles) {
            ctx.save();
            if (p.trail.length > 1) {
                ctx.strokeStyle = p.color;
                ctx.lineWidth = 5;
                ctx.lineCap = 'round';
                ctx.globalAlpha = 0.6;
                ctx.beginPath();
                ctx.moveTo(p.trail[0].x, p.trail[0].y);
                for (let i = 1; i < p.trail.length; i++) {
                    ctx.lineTo(p.trail[i].x, p.trail[i].y);
                }
                ctx.stroke();
            }

            ctx.globalAlpha = 1;
            ctx.fillStyle = '#fff9e6';
            ctx.strokeStyle = p.color;
            ctx.lineWidth = 2.6;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
    }

    _renderUltimateOverlay(ctx, cx, cy) {
        if (!this.projectedRune) return;

        const { screenVertices } = this.projectedRune;
        const runeRadius = this.projectedRune.bounds.size * 0.62;

        // 1. 奇異博士風格：緩慢旋轉的多層淡金色幾何魔法陣
        ctx.save();
        ctx.translate(cx, cy);

        // 最外圈順時針旋轉刻度環
        ctx.save();
        ctx.rotate(this.realTime * 0.22);
        ctx.strokeStyle = 'rgba(247, 226, 168, 0.36)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, runeRadius * 1.16, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(232, 195, 108, 0.25)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, runeRadius * 1.08, 0, Math.PI * 2);
        ctx.stroke();

        // 36 道法陣刻度線
        for (let i = 0; i < 36; i++) {
            const a = (i / 36) * Math.PI * 2;
            const r1 = runeRadius * (i % 3 === 0 ? 1.06 : 1.1);
            const r2 = runeRadius * 1.16;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
            ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
            ctx.stroke();
        }
        ctx.restore();

        // 中層逆時針旋轉八芒幾何方陣（兩個交錯正方形）
        ctx.save();
        ctx.rotate(-this.realTime * 0.16);
        const sqHalf = runeRadius * 0.76;
        ctx.strokeStyle = 'rgba(232, 195, 108, 0.30)';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(-sqHalf, -sqHalf, sqHalf * 2, sqHalf * 2);
        ctx.rotate(Math.PI / 4);
        ctx.strokeRect(-sqHalf, -sqHalf, sqHalf * 2, sqHalf * 2);

        // 八個頂點淡金光點
        ctx.fillStyle = 'rgba(255, 244, 207, 0.65)';
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            ctx.beginPath();
            ctx.arc(Math.cos(a) * runeRadius * 1.07, Math.sin(a) * runeRadius * 1.07, 3, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();

        // 內圈順時針虛線魔法環
        ctx.save();
        ctx.rotate(this.realTime * 0.34);
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.38)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([12, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, runeRadius * 0.94, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        ctx.restore();

        // 2. 繪製發光標準符咒輪廓（供玩家描繪參考）
        ctx.save();
        const pulse = 0.74 + 0.26 * Math.sin(this.realTime * 6.5);

        ctx.strokeStyle = `rgba(232, 195, 108, ${0.28 * pulse})`;
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        screenVertices.forEach((v, i) => {
            if (i === 0) ctx.moveTo(v.x, v.y);
            else ctx.lineTo(v.x, v.y);
        });
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 244, 207, ${0.86 * pulse})`;
        ctx.lineWidth = 3.5;
        ctx.setLineDash([10, 8]);
        ctx.shadowColor = '#e8c36c';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        screenVertices.forEach((v, i) => {
            if (i === 0) ctx.moveTo(v.x, v.y);
            else ctx.lineTo(v.x, v.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;

        // 起點脈衝引導光環
        const startPt = screenVertices[0];
        const ringR = 11 + Math.sin(this.realTime * 8) * 4;
        ctx.fillStyle = '#fff4cf';
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(startPt.x, startPt.y, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.strokeStyle = 'rgba(255, 244, 207, 0.82)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(startPt.x, startPt.y, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // 3. Magic Cat Academy 風格：白色高亮核心 + 外層彩色霓虹發光 + 粗細筆鋒變化
        const pts = this.strokeCollector.points;
        if (pts.length > 1) {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            const total = pts.length - 1;
            const segWidths = [];
            for (let i = 0; i < total; i++) {
                const t = i / Math.max(1, total - 1);
                // 起筆與收筆自然收尖，中段飽滿，並依滑鼠速度微調筆鋒粗細
                const taper = Math.sin(Math.min(1, Math.max(0.06, t)) * Math.PI);
                const segDist = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
                const speedFactor = Math.max(0.62, Math.min(1.22, 1.18 - segDist / 48));
                segWidths.push(Math.max(2.6, 10.5 * (0.45 + 0.55 * taper) * speedFactor));
            }

            // 第一層：外層星光魔法流光光暈（水晶青藍 → 薰衣草紫 → 星光金）
            for (let i = 0; i < total; i++) {
                const t = i / Math.max(1, total - 1);
                const hue = (195 + t * 140 + this.realTime * 60) % 360;
                const w = segWidths[i];
                ctx.strokeStyle = `hsla(${hue.toFixed(0)}, 95%, 64%, 0.42)`;
                ctx.shadowColor = `hsl(${hue.toFixed(0)}, 100%, 62%)`;
                ctx.shadowBlur = 24;
                ctx.lineWidth = w * 2.1;
                ctx.beginPath();
                ctx.moveTo(pts[i].x, pts[i].y);
                ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
                ctx.stroke();
            }

            // 第二層：中層飽滿星光筆觸
            for (let i = 0; i < total; i++) {
                const t = i / Math.max(1, total - 1);
                const hue = (195 + t * 140 + this.realTime * 60) % 360;
                const w = segWidths[i];
                ctx.strokeStyle = `hsla(${hue.toFixed(0)}, 100%, 74%, 0.85)`;
                ctx.shadowColor = `hsl(${hue.toFixed(0)}, 100%, 66%)`;
                ctx.shadowBlur = 12;
                ctx.lineWidth = w * 1.05;
                ctx.beginPath();
                ctx.moveTo(pts[i].x, pts[i].y);
                ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
                ctx.stroke();
            }

            // 第三層：純白高亮銳利筆鋒核心
            ctx.shadowColor = '#ffffff';
            ctx.shadowBlur = 6;
            ctx.strokeStyle = '#ffffff';
            for (let i = 0; i < total; i++) {
                ctx.lineWidth = Math.max(1.6, segWidths[i] * 0.44);
                ctx.beginPath();
                ctx.moveTo(pts[i].x, pts[i].y);
                ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
                ctx.stroke();
            }
            ctx.shadowBlur = 0;
        }

        ctx.restore();
    }

    _renderParticles(ctx, list) {
        for (const p of list) {
            const alpha = Math.max(0, p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }

    _renderShockwaves(ctx) {
        for (const sw of this.shockwaves) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, sw.alpha);
            ctx.strokeStyle = sw.color;
            ctx.lineWidth = sw.lineWidth * Math.max(0.2, sw.alpha);
            ctx.shadowColor = sw.color;
            ctx.shadowBlur = 20;
            ctx.beginPath();
            ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
    }

    _renderLightnings(ctx) {
        for (const l of this.lightnings) {
            const alpha = Math.max(0, l.life / l.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = l.color;
            ctx.lineWidth = 4.5;
            ctx.shadowColor = l.color;
            ctx.shadowBlur = 20;
            ctx.beginPath();
            l.pts.forEach((pt, idx) => {
                if (idx === 0) ctx.moveTo(pt.x, pt.y);
                else ctx.lineTo(pt.x, pt.y);
            });
            ctx.stroke();

            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.8;
            ctx.stroke();
            ctx.restore();
        }
    }

    _renderFloatingTexts(ctx) {
        for (const ft of this.floatingTexts) {
            const alpha = Math.max(0, ft.life / ft.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.font = `700 ${ft.size}px "Fraunces", "Cormorant Garamond", Georgia, serif`;
            ctx.textAlign = 'center';
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = 'rgba(16, 10, 40, 0.9)';
            ctx.strokeText(ft.text, ft.x, ft.y);
            ctx.fillStyle = ft.color;
            ctx.shadowColor = 'rgba(16, 10, 40, 0.85)';
            ctx.shadowBlur = 8;
            ctx.fillText(ft.text, ft.x, ft.y);
            ctx.restore();
        }
    }
}
