// ==========================================
// 魔法音樂與音效管理器 (Audio Manager - ES6 Module)
// 使用已確認可免費商用之真實音檔素材（Pixabay BGM + 効果音ラボ / 小森平 SFX）
// 支援三段式 BGM（主頁 / 一般關卡 / Boss 戰）、子彈時間降速濾波、連擊與結印音高變化
// 素材來源與授權清單詳見：assets/audio/AUDIO_CREDITS.md
// ==========================================

const AUDIO_BASE_PATH = './assets/audio/';

const BGM_TRACKS = {
    home: { file: 'bgm_home.mp3', gain: 0.36 },
    stage: { file: 'bgm_stage.mp3', gain: 0.34 },
    boss: { file: 'bgm_boss.mp3', gain: 0.38 }
};

const SFX_FILES = {
    bossIntro: 'sfx_boss_intro.mp3',
    bossDefeat: 'sfx_boss_defeat.mp3',
    slash: 'sfx_slash.mp3',
    sealStep: 'sfx_seal_step.mp3',
    sealMistake: 'sfx_seal_mistake.mp3',
    shield: 'sfx_shield.mp3',
    hurt: 'sfx_hurt.mp3',
    bulletTime: 'sfx_bullet_time.mp3',
    inkTick: 'sfx_ink_tick.mp3',
    ultPerfect: 'sfx_ult_perfect.mp3',
    ultGreat: 'sfx_ult_great.mp3',
    ultGood: 'sfx_ult_good.mp3',
    ultFailed: 'sfx_ult_failed.mp3',
    gameOver: 'sfx_game_over.mp3'
};

class AudioManager {
    constructor() {
        this.audioCtx = null;
        this.masterGain = null;
        this.bgmGain = null;
        this.bgmFilter = null;
        this.sfxGain = null;
        this.compressor = null;

        this.isMuted = false;
        this.masterVolume = 0.85;
        this.bgmVolume = 0.75;
        this.sfxVolume = 0.90;

        this.isBulletTime = false;
        this.bgmMode = 'home'; // 'home' | 'stage' | 'boss'
        this._bgmActive = false;

        // HTMLAudioElement 池（串流播放 BGM，免等待大檔完整解碼）
        this._bgmElements = {};
        this._bgmSourcesConnected = {};
        this._bgmTrackGains = {};
        this._activeBgmKey = null;

        // Web Audio AudioBuffer 快取（零延遲複音播放 SFX）+ RMS 自動響度正規化增益
        this._sfxBuffers = new Map();
        this._sfxNormGains = new Map();
        this._sfxLoading = new Map();
        this._preloaded = false;

        this._lastDrawSfxTime = 0;
    }

    initContext() {
        if (!this.audioCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
                this.audioCtx = new AudioCtx();

                // 主輸出柔限壓縮器，避免多軌重疊爆音
                this.compressor = this.audioCtx.createDynamicsCompressor();
                this.compressor.threshold.setValueAtTime(-14, this.audioCtx.currentTime);
                this.compressor.knee.setValueAtTime(18, this.audioCtx.currentTime);
                this.compressor.ratio.setValueAtTime(4, this.audioCtx.currentTime);
                this.compressor.attack.setValueAtTime(0.004, this.audioCtx.currentTime);
                this.compressor.release.setValueAtTime(0.18, this.audioCtx.currentTime);

                this.masterGain = this.audioCtx.createGain();
                this.masterGain.gain.setValueAtTime(
                    this.isMuted ? 0 : this.masterVolume * 0.95,
                    this.audioCtx.currentTime
                );

                // BGM 專屬低通濾波器（子彈時間降頻營造時間膨脹感）
                this.bgmFilter = this.audioCtx.createBiquadFilter();
                this.bgmFilter.type = 'lowpass';
                this.bgmFilter.frequency.setValueAtTime(
                    this.isBulletTime ? 850 : 20000,
                    this.audioCtx.currentTime
                );
                this.bgmFilter.Q.setValueAtTime(0.8, this.audioCtx.currentTime);

                this.bgmGain = this.audioCtx.createGain();
                this.bgmGain.gain.setValueAtTime(this.bgmVolume, this.audioCtx.currentTime);

                this.sfxGain = this.audioCtx.createGain();
                this.sfxGain.gain.setValueAtTime(this.sfxVolume, this.audioCtx.currentTime);

                this.bgmFilter.connect(this.bgmGain);
                this.bgmGain.connect(this.masterGain);
                this.sfxGain.connect(this.masterGain);
                this.masterGain.connect(this.compressor);
                this.compressor.connect(this.audioCtx.destination);
            }
        }

        if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
        }

        if (!this._preloaded && this.audioCtx) {
            this._preloaded = true;
            this._preloadAllSfx();
        }

        // 若 BGM 處於啟用狀態但先前被瀏覽器自動播放政策暫停，嘗試恢復播放
        if (this._bgmActive && !this.isMuted && this._activeBgmKey) {
            const el = this._bgmElements[this._activeBgmKey];
            if (el && el.paused) {
                el.play().catch(() => {});
            }
        }
    }

    _preloadAllSfx() {
        Object.keys(SFX_FILES).forEach((key) => {
            this._loadSfxBuffer(key);
        });
    }

    // Compute RMS normalization gain so every MP3 SFX sits at a uniform perceived loudness
    _computeNormGain(audioBuffer, targetRms = 0.22) {
        try {
            if (!audioBuffer || audioBuffer.numberOfChannels <= 0 || audioBuffer.length <= 0) {
                return 1.0;
            }
            const channels = audioBuffer.numberOfChannels;
            const len = audioBuffer.length;
            const step = Math.max(1, Math.floor(len / 48000));
            let sumSq = 0;
            let count = 0;
            for (let ch = 0; ch < channels; ch++) {
                const data = audioBuffer.getChannelData(ch);
                for (let i = 0; i < len; i += step) {
                    const s = data[i];
                    sumSq += s * s;
                    count++;
                }
            }
            const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
            if (!Number.isFinite(rms) || rms <= 1e-4) return 1.0;
            return Math.max(0.25, Math.min(1.6, targetRms / rms));
        } catch {
            return 1.0;
        }
    }

    _loadSfxBuffer(key) {
        if (this._sfxBuffers.has(key)) {
            return Promise.resolve(this._sfxBuffers.get(key));
        }
        if (this._sfxLoading.has(key)) {
            return this._sfxLoading.get(key);
        }
        const filename = SFX_FILES[key];
        if (!filename || !this.audioCtx) {
            return Promise.resolve(null);
        }

        const url = `${AUDIO_BASE_PATH}${filename}`;
        const promise = fetch(url)
            .then((res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.arrayBuffer();
            })
            .then((arrBuf) => this.audioCtx.decodeAudioData(arrBuf))
            .then((audioBuf) => {
                this._sfxBuffers.set(key, audioBuf);
                this._sfxNormGains.set(key, this._computeNormGain(audioBuf, 0.22));
                this._sfxLoading.delete(key);
                return audioBuf;
            })
            .catch(() => {
                this._sfxLoading.delete(key);
                return null;
            });

        this._sfxLoading.set(key, promise);
        return promise;
    }

    _ensureBgmElement(mode) {
        if (this._bgmElements[mode]) {
            return this._bgmElements[mode];
        }
        const cfg = BGM_TRACKS[mode] || BGM_TRACKS.stage;
        const el = new Audio(`${AUDIO_BASE_PATH}${cfg.file}`);
        el.loop = true;
        el.preload = 'auto';
        el.crossOrigin = 'anonymous';
        // 關閉音高保持，讓子彈時間降速時自然帶出低沉變調效果
        if ('preservesPitch' in el) el.preservesPitch = false;
        if ('mozPreservesPitch' in el) el.mozPreservesPitch = false;
        if ('webkitPreservesPitch' in el) el.webkitPreservesPitch = false;

        this._bgmElements[mode] = el;

        if (this.audioCtx && this.bgmFilter && !this._bgmSourcesConnected[mode]) {
            try {
                const source = this.audioCtx.createMediaElementSource(el);
                const trackGain = this.audioCtx.createGain();
                trackGain.gain.setValueAtTime(cfg.gain, this.audioCtx.currentTime);
                source.connect(trackGain);
                trackGain.connect(this.bgmFilter);
                this._bgmTrackGains[mode] = trackGain;
                this._bgmSourcesConnected[mode] = true;
            } catch {
                // 若環境不允許 MediaElementSource，回退為直接控制 Audio 元素音量
                el.volume = this._getFallbackBgmVolume(mode);
            }
        } else {
            el.volume = this._getFallbackBgmVolume(mode);
        }

        return el;
    }

    _getFallbackBgmVolume(mode) {
        if (this.isMuted) return 0;
        const cfg = BGM_TRACKS[mode] || BGM_TRACKS.stage;
        return Math.max(0, Math.min(1, this.masterVolume * this.bgmVolume * cfg.gain));
    }

    _applyVolumes() {
        if (this.audioCtx) {
            const t = this.audioCtx.currentTime;
            if (this.masterGain) {
                this.masterGain.gain.setTargetAtTime(
                    this.isMuted ? 0 : this.masterVolume * 0.95,
                    t,
                    0.02
                );
            }
            if (this.bgmGain) {
                this.bgmGain.gain.setTargetAtTime(this.bgmVolume, t, 0.02);
            }
            if (this.sfxGain) {
                this.sfxGain.gain.setTargetAtTime(this.sfxVolume, t, 0.02);
            }
        }

        // 若有未接上 Web Audio 的 BGM 元素，同步更新其音量
        Object.keys(this._bgmElements).forEach((mode) => {
            if (!this._bgmSourcesConnected[mode]) {
                this._bgmElements[mode].volume = this._getFallbackBgmVolume(mode);
            }
        });
    }

    setMasterVolume(vol) {
        this.masterVolume = Math.max(0, Math.min(1, Number(vol) || 0));
        if (this.masterVolume > 0 && this.isMuted) {
            this.isMuted = false;
        }
        this._applyVolumes();
    }

    setBgmVolume(vol) {
        this.bgmVolume = Math.max(0, Math.min(1, Number(vol) || 0));
        this._applyVolumes();
    }

    setSfxVolume(vol) {
        this.sfxVolume = Math.max(0, Math.min(1, Number(vol) || 0));
        this._applyVolumes();
    }

    getVolumes() {
        return {
            master: this.masterVolume,
            bgm: this.bgmVolume,
            sfx: this.sfxVolume
        };
    }

    // ------------------------------------------
    // 通用 SFX 播放核心（支援音高、音量與延遲）
    // ------------------------------------------
    _playSfx(key, { volume = 0.8, playbackRate = 1.0, delay = 0 } = {}) {
        if (this.isMuted) return;
        this.initContext();
        if (!this.audioCtx) return;

        const playFromBuffer = (buffer) => {
            if (!buffer || this.isMuted || !this.audioCtx) return;
            const src = this.audioCtx.createBufferSource();
            src.buffer = buffer;
            src.playbackRate.setValueAtTime(
                Math.max(0.25, Math.min(3.0, playbackRate)),
                this.audioCtx.currentTime
            );

            const gain = this.audioCtx.createGain();
            const normGain = this._sfxNormGains.get(key) ?? 1.0;
            const finalGain = Math.max(0, Math.min(1.4, volume * normGain));
            gain.gain.setValueAtTime(finalGain, this.audioCtx.currentTime);

            src.connect(gain);
            gain.connect(this.sfxGain || this.masterGain || this.audioCtx.destination);
            src.start(this.audioCtx.currentTime + Math.max(0, delay));
        };

        const cached = this._sfxBuffers.get(key);
        if (cached) {
            playFromBuffer(cached);
            return;
        }

        // 若尚未完成預載，非同步載入後立即播放
        this._loadSfxBuffer(key).then((buf) => {
            if (buf) {
                playFromBuffer(buf);
            } else {
                // 極端狀況（例如 file:// 封鎖 fetch）回退使用 HTMLAudioElement
                const filename = SFX_FILES[key];
                if (!filename || this.isMuted) return;
                const fallback = new Audio(`${AUDIO_BASE_PATH}${filename}`);
                fallback.volume = Math.max(0, Math.min(1, this.masterVolume * this.sfxVolume * volume));
                fallback.playbackRate = Math.max(0.5, Math.min(2.0, playbackRate));
                fallback.play().catch(() => {});
            }
        });
    }

    // ------------------------------------------
    // BGM 播放與切換控制（home / stage / boss）
    // ------------------------------------------
    startBGM(mode = null) {
        this.initContext();
        const nextMode = BGM_TRACKS[mode] ? mode : (BGM_TRACKS[this.bgmMode] ? this.bgmMode : 'stage');

        // 若已在播放同一首曲目，確保它未處於暫停狀態即可
        if (this._bgmActive && this._activeBgmKey === nextMode) {
            const currentEl = this._bgmElements[nextMode];
            if (currentEl && currentEl.paused && !this.isMuted) {
                currentEl.play().catch(() => {});
            }
            return;
        }

        // 停止其他正在播放的 BGM 曲目
        Object.keys(this._bgmElements).forEach((k) => {
            if (k !== nextMode) {
                const other = this._bgmElements[k];
                other.pause();
                other.currentTime = 0;
            }
        });

        this.bgmMode = nextMode;
        this._activeBgmKey = nextMode;
        this._bgmActive = true;

        const el = this._ensureBgmElement(nextMode);
        el.playbackRate = this.isBulletTime ? 0.62 : 1.0;

        // 柔和淡入，避免切換時突兀爆音
        const trackGain = this._bgmTrackGains[nextMode];
        const targetGain = (BGM_TRACKS[nextMode] || BGM_TRACKS.stage).gain;
        if (trackGain && this.audioCtx) {
            const t = this.audioCtx.currentTime;
            trackGain.gain.cancelScheduledValues(t);
            trackGain.gain.setValueAtTime(0.001, t);
            trackGain.gain.linearRampToValueAtTime(targetGain, t + 0.45);
        }

        if (!this.isMuted) {
            el.play().catch(() => {});
        }
    }

    startHomeBGM() {
        this.startBGM('home');
    }

    startStageBGM() {
        this.startBGM('stage');
    }

    startBossBGM() {
        this.startBGM('boss');
    }

    getBgmMode() {
        return this.bgmMode;
    }

    stopBGM() {
        this._bgmActive = false;
        Object.keys(this._bgmElements).forEach((k) => {
            const el = this._bgmElements[k];
            el.pause();
            el.currentTime = 0;
        });
    }

    setBulletTime(active) {
        this.isBulletTime = Boolean(active);

        // 即時調整當前 BGM 播放速度與低通濾波器，呈現子彈時間膨脹感
        const activeEl = this._activeBgmKey ? this._bgmElements[this._activeBgmKey] : null;
        if (activeEl) {
            activeEl.playbackRate = this.isBulletTime ? 0.62 : 1.0;
        }
        if (this.bgmFilter && this.audioCtx) {
            const t = this.audioCtx.currentTime;
            this.bgmFilter.frequency.cancelScheduledValues(t);
            this.bgmFilter.frequency.setTargetAtTime(this.isBulletTime ? 850 : 20000, t, 0.08);
        }
    }

    // ------------------------------------------
    // 遊戲事件音效 (SFX)
    // ------------------------------------------

    // Boss 登場轉場音效（魔之鐘塔喪鐘）
    playBossIntroSFX() {
        this._playSfx('bossIntro', { volume: 0.86, playbackRate: 1.0 });
    }

    // Boss 擊敗音效（神聖淨化之光）
    playBossDefeatSFX() {
        this._playSfx('bossDefeat', { volume: 0.88, playbackRate: 1.0 });
    }

    // 普攻魔法彈發射音效（清脆魔力光彈，隨連擊數微升音高，無風聲雜訊）
    playSlashSFX(combo = 1) {
        if (this.isMuted) return;
        this.initContext();
        if (!this.audioCtx) return;

        const output = this.sfxGain || this.masterGain || this.audioCtx.destination;
        const now = this.audioCtx.currentTime;
        const pitchMult = 1 + Math.min(Math.max(0, combo - 1), 10) * 0.035;

        // 1. 清脆魔力光彈滑音（triangle 快速上揚再收束）
        const boltOsc = this.audioCtx.createOscillator();
        const boltGain = this.audioCtx.createGain();
        boltOsc.type = 'triangle';
        boltOsc.frequency.setValueAtTime(660 * pitchMult, now);
        boltOsc.frequency.exponentialRampToValueAtTime(1320 * pitchMult, now + 0.045);
        boltOsc.frequency.exponentialRampToValueAtTime(520 * pitchMult, now + 0.16);

        boltGain.gain.setValueAtTime(0.0001, now);
        boltGain.gain.linearRampToValueAtTime(0.30, now + 0.01);
        boltGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

        boltOsc.connect(boltGain);
        boltGain.connect(output);
        boltOsc.start(now);
        boltOsc.stop(now + 0.19);

        // 2. 魔法星光泛音（高頻 sine 輕盈點綴）
        const sparkOsc = this.audioCtx.createOscillator();
        const sparkGain = this.audioCtx.createGain();
        sparkOsc.type = 'sine';
        sparkOsc.frequency.setValueAtTime(1318.5 * pitchMult, now + 0.015);
        sparkOsc.frequency.exponentialRampToValueAtTime(1760 * pitchMult, now + 0.11);

        sparkGain.gain.setValueAtTime(0.0001, now + 0.015);
        sparkGain.gain.linearRampToValueAtTime(0.14, now + 0.028);
        sparkGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

        sparkOsc.connect(sparkGain);
        sparkGain.connect(output);
        sparkOsc.start(now + 0.015);
        sparkOsc.stop(now + 0.17);
    }

    // 結印單步成功：清脆魔法水晶鈴聲（Web Audio 合成，隨步驟遞升音階）
    playSealStepSFX(stepIndex = 0) {
        if (this.isMuted) return;
        this.initContext();
        if (!this.audioCtx) return;

        const scale = [880.0, 1046.5, 1318.51, 1567.98]; // A5, C6, E6, G6
        const idx = Math.min(Math.max(0, stepIndex), scale.length - 1);
        const baseFreq = scale[idx];

        // 主晶體鐘聲（清亮基頻）
        this._playSynthTone(baseFreq, 'sine', 0.28, 0.28, 0);
        // 高八度清脆泛音
        this._playSynthTone(baseFreq * 2, 'triangle', 0.16, 0.11, 0.004);
        // 尾韻星光微響（延遲高頻泛音）
        this._playSynthTone(baseFreq * 3, 'sine', 0.14, 0.06, 0.028);
    }

    // 結印比錯歸零音效
    playSealMistakeSFX() {
        this._playSfx('sealMistake', { volume: 0.68, playbackRate: 0.95 });
    }

    // 結界護盾 / 蓄力滿音效
    playShieldSFX() {
        this._playSfx('shield', { volume: 0.76, playbackRate: 1.0 });
    }

    // 受傷扣血音效
    playHurtSFX() {
        this._playSfx('hurt', { volume: 0.78, playbackRate: 1.0 });
    }

    // 進入子彈時間（魔法陣展開）
    playBulletTimeEnterSFX() {
        this._playSfx('bulletTime', { volume: 0.78, playbackRate: 0.96 });
    }

    // 滑鼠描繪魔法墨水的微光粒子音（節流觸發，隨進度升調）
    playInkTickSFX(progress = 0.5) {
        if (this.isMuted) return;
        const now = performance.now();
        if (now - this._lastDrawSfxTime < 75) return;
        this._lastDrawSfxTime = now;
        const clamped = Math.min(1, Math.max(0, progress));
        this._playSfx('inkTick', { volume: 0.38, playbackRate: 0.88 + clamped * 0.5 });
    }

    // 大招結算四階評級音效
    playUltResultSFX(grade) {
        if (grade === 'PERFECT') {
            this._playSfx('ultPerfect', { volume: 0.88, playbackRate: 1.0 });
        } else if (grade === 'GREAT') {
            this._playSfx('ultGreat', { volume: 0.82, playbackRate: 1.0 });
        } else if (grade === 'GOOD') {
            this._playSfx('ultGood', { volume: 0.78, playbackRate: 1.0 });
        } else {
            this._playSfx('ultFailed', { volume: 0.76, playbackRate: 1.0 });
        }
    }

    // 遊戲結束音效
    playGameOverSFX() {
        this._playSfx('gameOver', { volume: 0.82, playbackRate: 1.0 });
    }

    // 輕量原生合成音（用於保留第一版乾淨的 UI 互動音效）
    _playSynthTone(freq, type = 'triangle', duration = 0.2, gainValue = 0.08, delay = 0) {
        if (!this.audioCtx || this.isMuted) return;
        const output = this.sfxGain || this.masterGain || this.audioCtx.destination;
        const now = this.audioCtx.currentTime + delay;
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(Math.max(20, freq), now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(gainValue, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(gain);
        gain.connect(output);

        osc.start(now);
        osc.stop(now + duration + 0.02);
    }

    // UI 互動音效（還原第一版原生 Web Audio 輕柔音色，已重新平衡響度）
    playUiHover() {
        if (!this.audioCtx || this.audioCtx.state !== 'running' || this.isMuted) return;
        this._playSynthTone(587.33, 'sine', 0.08, 0.08);
    }

    playUiConfirm() {
        this.initContext();
        if (this.isMuted) return;
        this._playSynthTone(523.25, 'triangle', 0.16, 0.15, 0);
        this._playSynthTone(783.99, 'sine', 0.24, 0.12, 0.045);
    }

    playUiBack() {
        this.initContext();
        if (this.isMuted) return;
        this._playSynthTone(392.0, 'sine', 0.16, 0.12, 0);
        this._playSynthTone(293.66, 'sine', 0.2, 0.10, 0.04);
    }

    toggleMute() {
        this.initContext();
        this.isMuted = !this.isMuted;
        this._applyVolumes();

        const activeEl = this._activeBgmKey ? this._bgmElements[this._activeBgmKey] : null;
        if (this.isMuted) {
            if (activeEl && !activeEl.paused) {
                activeEl.pause();
            }
        } else if (this._bgmActive) {
            if (activeEl) {
                activeEl.play().catch(() => {});
            } else {
                this.startBGM(this.bgmMode);
            }
        }
        return this.isMuted;
    }

    getMuted() {
        return this.isMuted;
    }
}

export const audioManager = new AudioManager();
export default audioManager;
