// ==========================================
// 遊戲狀態機與 UI 控制器 (js/main.js)
// 管理 MENU / PLAYING / ULT_CASTING / GAMEOVER 狀態切換、
// MediaPipe 手勢整合、HUD 圓形蓄力條、子彈時間濾鏡與評級字樣動畫
// ==========================================

import { MagicCatGame, GAME_STATES, STAGE_PHASES, STAGES } from './game.js?v=9';
import { GestureRecognizer, GESTURES, GESTURE_IDS } from './gesture.js?v=6';
import { audioManager } from './audio.js?v=5';
import {
    t,
    getGestureLabel,
    applyDomTranslations
} from './i18n.js?v=6';

const RING_CIRCUMFERENCE = 2 * Math.PI * 50; // r = 50 -> 314.159

const dom = {
    canvas: document.getElementById('game-canvas'),
    hudLayer: document.getElementById('hud-layer'),
    menuOverlay: document.getElementById('menu-overlay'),
    pauseOverlay: document.getElementById('pause-overlay'),
    stageClearOverlay: document.getElementById('stageclear-overlay'),
    gameoverOverlay: document.getElementById('gameover-overlay'),
    bulletTimeOverlay: document.getElementById('bullet-time-overlay'),

    // HUD 元素
    score: document.getElementById('hud-score'),
    wave: document.getElementById('hud-wave'),
    progress: document.getElementById('hud-progress'),
    combo: document.getElementById('hud-combo'),
    hp: document.getElementById('hud-hp'),
    bossHpContainer: document.getElementById('boss-hp-container'),
    bossHpName: document.getElementById('boss-hp-name'),
    bossHpFill: document.getElementById('boss-hp-fill'),
    bossHpValue: document.getElementById('boss-hp-value'),
    camStatus: document.getElementById('cam-status-pill'),
    camStatusText: document.getElementById('cam-status-text'),
    btnPause: document.getElementById('btn-pause'),
    iconPause: document.getElementById('icon-pause'),
    iconPlay: document.getElementById('icon-play'),
    pauseLabel: document.getElementById('pause-label'),
    btnMute: document.getElementById('btn-mute'),
    iconSoundOn: document.getElementById('icon-sound-on'),
    iconSoundOff: document.getElementById('icon-sound-off'),
    muteLabel: document.getElementById('mute-label'),
    gestureChips: Array.from(document.querySelectorAll('#hud-layer .gesture-chip')),

    // 魔力水晶球大招蓄力儀表
    ultGaugeBtn: document.getElementById('ult-gauge-btn'),
    ultOrbFill: document.getElementById('ult-orb-fill'),
    ultPercent: document.getElementById('ult-percent'),
    ultHint: document.getElementById('ult-hint'),

    // 子彈時間橫幅
    ultRuneName: document.getElementById('ult-rune-name'),
    ultTimerFill: document.getElementById('ult-timer-fill'),
    ultTimerText: document.getElementById('ult-timer-text'),

    // 四階評級動畫
    gradeBanner: document.getElementById('grade-banner'),
    gradeTitle: document.getElementById('grade-title'),
    gradeSub: document.getElementById('grade-sub'),
    gradeMetrics: document.getElementById('grade-metrics'),

    // 攝影機預覽
    webcamBox: document.getElementById('webcam-box'),
    webcamVideo: document.getElementById('webcam-video'),
    webcamPreview: document.getElementById('webcam-preview'),

    // 選單、暫停、關卡過場與結算按鈕
    menuHomeView: document.getElementById('menu-home-view'),
    menuStageView: document.getElementById('menu-stage-view'),
    homeNavBtns: Array.from(document.querySelectorAll('#menu-home-view .hk-nav-btn')),
    stageSlots: Array.from(document.querySelectorAll('.hk-stage-slot')),
    pauseNavBtns: Array.from(document.querySelectorAll('#pause-overlay .hk-nav-btn')),
    camtestNavBtns: Array.from(document.querySelectorAll('#camtest-overlay .hk-nav-btn')),
    stageClearNavBtns: Array.from(document.querySelectorAll('#stageclear-overlay .hk-nav-btn')),
    gameoverNavBtns: Array.from(document.querySelectorAll('#gameover-overlay .hk-nav-btn')),
    btnStageBack: document.getElementById('btn-stage-back'),
    btnStart: document.getElementById('btn-start'),
    btnHowto: document.getElementById('btn-howto'),
    btnCamTest: document.getElementById('btn-cam-test'),
    btnSettings: document.getElementById('btn-settings'),
    settingsOverlay: document.getElementById('settings-overlay'),
    settingsNavBtns: Array.from(document.querySelectorAll('#settings-overlay .hk-nav-btn')),
    btnCloseSettings: document.getElementById('btn-close-settings'),
    btnSettingsReset: document.getElementById('btn-settings-reset'),
    btnSettingsDone: document.getElementById('btn-settings-done'),
    settingMasterVol: document.getElementById('setting-master-vol'),
    settingMasterVal: document.getElementById('setting-master-val'),
    settingBgmVol: document.getElementById('setting-bgm-vol'),
    settingBgmVal: document.getElementById('setting-bgm-val'),
    settingSfxVol: document.getElementById('setting-sfx-vol'),
    settingSfxVal: document.getElementById('setting-sfx-val'),
    settingScreenShake: document.getElementById('setting-screen-shake'),
    settingWebcamPreview: document.getElementById('setting-webcam-preview'),
    settingDebugMetrics: document.getElementById('setting-debug-metrics'),
    btnResume: document.getElementById('btn-resume'),
    btnPauseRestart: document.getElementById('btn-pause-restart'),
    btnPauseMenu: document.getElementById('btn-pause-menu'),
    stageClearSub: document.getElementById('stageclear-sub'),
    stageClearScore: document.getElementById('stageclear-score'),
    stageClearNext: document.getElementById('stageclear-next'),
    stageClearNote: document.getElementById('stageclear-note'),
    btnNextStage: document.getElementById('btn-next-stage'),
    btnStageClearMenu: document.getElementById('btn-stageclear-menu'),
    gameoverTitle: document.getElementById('gameover-title'),
    gameoverSub: document.getElementById('gameover-sub'),
    btnRestart: document.getElementById('btn-restart'),
    btnBackMenu: document.getElementById('btn-back-menu'),
    menuBestScore: document.getElementById('menu-best-score'),
    finalScore: document.getElementById('final-score'),
    finalBest: document.getElementById('final-best'),
    finalWave: document.getElementById('final-wave'),
    finalCombo: document.getElementById('final-combo'),

    // 玩法介紹與鏡頭測試彈窗
    howtoOverlay: document.getElementById('howto-overlay'),
    btnCloseHowto: document.getElementById('btn-close-howto'),
    btnHowtoOk: document.getElementById('btn-howto-ok'),
    camtestOverlay: document.getElementById('camtest-overlay'),
    btnCloseCamtest: document.getElementById('btn-close-camtest'),
    btnCamtestDone: document.getElementById('btn-camtest-done'),
    btnCamtestStart: document.getElementById('btn-camtest-start'),
    camtestStatus: document.getElementById('camtest-status'),
    camtestPreview: document.getElementById('camtest-preview'),
    camtestDetected: document.getElementById('camtest-detected'),
    camtestChips: Array.from(document.querySelectorAll('.camtest-chip'))
};

let chipFlashTimer = null;
let testChipFlashTimer = null;
let gradeHideTimer = null;
let isCamTestOpen = false;
let selectedStageIndex = 0;
let menuSubView = 'home'; // 'home' | 'stageSelect'

const UNLOCKED_STAGE_STORAGE_KEY = 'magic_cat_unlocked_stage_v1';

function loadUnlockedStageIndex() {
    try {
        const raw = localStorage.getItem(UNLOCKED_STAGE_STORAGE_KEY);
        const parsed = Number.parseInt(raw, 10);
        if (Number.isFinite(parsed)) {
            return Math.max(0, Math.min(STAGES.length - 1, parsed));
        }
    } catch (_) {
        // ignore storage errors
    }
    return 0;
}

function saveUnlockedStageIndex(idx) {
    try {
        localStorage.setItem(UNLOCKED_STAGE_STORAGE_KEY, String(idx));
    } catch (_) {
        // ignore storage errors
    }
}

let maxUnlockedStageIndex = loadUnlockedStageIndex();

function isStageUnlocked(index) {
    return index >= 0 && index <= maxUnlockedStageIndex;
}

function syncStageSelectLocks() {
    dom.stageSlots.forEach((slot) => {
        const idx = Number(slot.dataset.stageIndex);
        const unlocked = isStageUnlocked(idx);
        slot.classList.toggle('locked', !unlocked);
        slot.setAttribute('aria-disabled', String(!unlocked));
        if (!unlocked) {
            slot.classList.remove('active');
        }
    });
}

function unlockStage(index) {
    const clamped = Math.max(0, Math.min(STAGES.length - 1, index));
    if (clamped > maxUnlockedStageIndex) {
        maxUnlockedStageIndex = clamped;
        saveUnlockedStageIndex(maxUnlockedStageIndex);
        syncStageSelectLocks();
    }
}

function setActiveButtonInGroup(buttons, targetBtn) {
    buttons.forEach((btn) => {
        btn.classList.toggle('active', btn === targetBtn);
    });
}

function bindNavGroupHover(buttons) {
    buttons.forEach((btn) => {
        btn.addEventListener('mouseenter', () => {
            if (!btn.classList.contains('active')) {
                setActiveButtonInGroup(buttons, btn);
                audioManager.playUiHover();
            }
        });
        btn.addEventListener('focus', () => {
            setActiveButtonInGroup(buttons, btn);
        });
    });
}

function setActiveHomeButton(targetBtn) {
    setActiveButtonInGroup(dom.homeNavBtns, targetBtn);
}

function setActiveStageItem(targetEl) {
    dom.stageSlots.forEach((slot) => {
        slot.classList.toggle('active', slot === targetEl);
    });
    if (dom.btnStageBack) {
        dom.btnStageBack.classList.toggle('active', dom.btnStageBack === targetEl);
    }
}

function showMenuHome() {
    menuSubView = 'home';
    dom.menuOverlay.classList.remove('stage-select-active');
    dom.menuStageView.classList.add('hidden');
    dom.menuHomeView.classList.remove('hidden');
    setActiveHomeButton(dom.btnStart);
}

function showStageSelect() {
    menuSubView = 'stageSelect';
    dom.menuOverlay.classList.add('stage-select-active');
    dom.menuHomeView.classList.add('hidden');
    dom.menuStageView.classList.remove('hidden');

    syncStageSelectLocks();
    selectedStageIndex = Math.min(selectedStageIndex, maxUnlockedStageIndex);

    // 重新觸發關卡列表由上而下的淡入動畫
    dom.stageSlots.forEach((slot) => {
        slot.style.animation = 'none';
        void slot.offsetWidth;
        slot.style.animation = '';
    });

    const initialSlot = dom.stageSlots[selectedStageIndex] || dom.stageSlots[0];
    setActiveStageItem(initialSlot);
}

function launchStage(index) {
    if (!isStageUnlocked(index)) {
        audioManager.playUiBack();
        const lockedSlot = dom.stageSlots[index];
        if (lockedSlot) {
            lockedSlot.classList.remove('locked-shake');
            void lockedSlot.offsetWidth;
            lockedSlot.classList.add('locked-shake');
        }
        return;
    }
    selectedStageIndex = Math.max(0, Math.min(STAGES.length - 1, index));
    closeHowto();
    closeCamTest();
    audioManager.playUiConfirm();
    game.startNewGame(selectedStageIndex);
    recognizer.start();
}

function highlightGestureChip(gestureId) {
    dom.gestureChips.forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.gesture === gestureId);
    });
    if (chipFlashTimer) clearTimeout(chipFlashTimer);
    chipFlashTimer = setTimeout(() => {
        dom.gestureChips.forEach((chip) => chip.classList.remove('active'));
    }, 260);
}

function highlightCamTestGesture(key, labelText) {
    if (!isCamTestOpen) return;
    dom.camtestDetected.textContent = labelText;
    dom.camtestChips.forEach((chip) => {
        chip.classList.toggle('active', chip.dataset.testGesture === key);
    });
    if (testChipFlashTimer) clearTimeout(testChipFlashTimer);
    testChipFlashTimer = setTimeout(() => {
        dom.camtestChips.forEach((chip) => chip.classList.remove('active'));
    }, 450);
}

function openHowto() {
    dom.howtoOverlay.classList.remove('hidden');
}

function closeHowto() {
    dom.howtoOverlay.classList.add('hidden');
}

function openCamTest() {
    isCamTestOpen = true;
    dom.camtestOverlay.classList.remove('hidden');
    setActiveButtonInGroup(dom.camtestNavBtns, dom.btnCamtestStart);
    dom.camtestDetected.textContent = t('camtestWaiting');
    recognizer.setPreviewCanvas(dom.camtestPreview);
    recognizer.start();
}

function closeCamTest() {
    isCamTestOpen = false;
    dom.camtestOverlay.classList.add('hidden');
    recognizer.setPreviewCanvas(dom.webcamPreview);
}

const SETTINGS_STORAGE_KEY = 'magic_cat_settings_v1';
const DEFAULT_SETTINGS = {
    masterVol: 85,
    bgmVol: 75,
    sfxVol: 90,
    screenShake: true,
    webcamPreview: true,
    showDebugMetrics: false
};
let userSettings = { ...DEFAULT_SETTINGS };

function loadSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            userSettings = {
                masterVol: typeof parsed.masterVol === 'number' ? Math.max(0, Math.min(100, parsed.masterVol)) : DEFAULT_SETTINGS.masterVol,
                bgmVol: typeof parsed.bgmVol === 'number' ? Math.max(0, Math.min(100, parsed.bgmVol)) : DEFAULT_SETTINGS.bgmVol,
                sfxVol: typeof parsed.sfxVol === 'number' ? Math.max(0, Math.min(100, parsed.sfxVol)) : DEFAULT_SETTINGS.sfxVol,
                screenShake: typeof parsed.screenShake === 'boolean' ? parsed.screenShake : DEFAULT_SETTINGS.screenShake,
                webcamPreview: typeof parsed.webcamPreview === 'boolean' ? parsed.webcamPreview : DEFAULT_SETTINGS.webcamPreview,
                showDebugMetrics: typeof parsed.showDebugMetrics === 'boolean' ? parsed.showDebugMetrics : DEFAULT_SETTINGS.showDebugMetrics
            };
        }
    } catch (_) {
        userSettings = { ...DEFAULT_SETTINGS };
    }
}

function saveSettings() {
    try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(userSettings));
    } catch (_) {
        // ignore storage quota errors
    }
}

function syncSettingsUI() {
    if (dom.settingMasterVol) {
        dom.settingMasterVol.value = String(userSettings.masterVol);
        dom.settingMasterVol.style.setProperty('--val', `${userSettings.masterVol}%`);
    }
    if (dom.settingMasterVal) dom.settingMasterVal.textContent = `${userSettings.masterVol}%`;

    if (dom.settingBgmVol) {
        dom.settingBgmVol.value = String(userSettings.bgmVol);
        dom.settingBgmVol.style.setProperty('--val', `${userSettings.bgmVol}%`);
    }
    if (dom.settingBgmVal) dom.settingBgmVal.textContent = `${userSettings.bgmVol}%`;

    if (dom.settingSfxVol) {
        dom.settingSfxVol.value = String(userSettings.sfxVol);
        dom.settingSfxVol.style.setProperty('--val', `${userSettings.sfxVol}%`);
    }
    if (dom.settingSfxVal) dom.settingSfxVal.textContent = `${userSettings.sfxVol}%`;

    if (dom.settingScreenShake) dom.settingScreenShake.checked = userSettings.screenShake;
    if (dom.settingWebcamPreview) dom.settingWebcamPreview.checked = userSettings.webcamPreview;
    if (dom.settingDebugMetrics) dom.settingDebugMetrics.checked = Boolean(userSettings.showDebugMetrics);
}

function applySettings() {
    audioManager.setMasterVolume(userSettings.masterVol / 100);
    audioManager.setBgmVolume(userSettings.bgmVol / 100);
    audioManager.setSfxVolume(userSettings.sfxVol / 100);
    if (typeof game !== 'undefined' && game) {
        game.screenShakeEnabled = userSettings.screenShake;
    }
    if (dom.webcamBox) {
        const camReady = dom.camStatus?.dataset?.status === 'ready';
        dom.webcamBox.classList.toggle('hidden', !camReady || !userSettings.webcamPreview);
    }
    syncSettingsUI();
}

function openSettings() {
    syncSettingsUI();
    dom.settingsOverlay.classList.remove('hidden');
    if (dom.settingsNavBtns?.length) {
        setActiveButtonInGroup(dom.settingsNavBtns, dom.btnSettingsDone);
    }
}

function closeSettings() {
    dom.settingsOverlay.classList.add('hidden');
}

function showGradeBanner(result) {
    const { grade, score, metrics } = result;
    if (gradeHideTimer) clearTimeout(gradeHideTimer);

    dom.gradeBanner.className = `grade-banner grade-${grade.id}`;
    dom.gradeTitle.textContent = grade.title;
    dom.gradeSub.textContent = `${grade.title} · ${score}%`;
    const showMetrics = Boolean(userSettings.showDebugMetrics);
    dom.gradeMetrics.classList.toggle('hidden', !showMetrics);
    if (showMetrics) {
        dom.gradeMetrics.textContent =
            metrics.source === 'mlp' && typeof metrics.aiConfidence === 'number'
                ? t('gradeMetricsAi', metrics)
                : t('gradeMetrics', metrics);
    }

    // 重新觸發 CSS 彈出動畫
    void dom.gradeBanner.offsetWidth;
    dom.gradeBanner.classList.add('animate-pop');

    gradeHideTimer = setTimeout(() => {
        dom.gradeBanner.classList.add('hidden');
        dom.gradeBanner.classList.remove('animate-pop');
    }, 2150);
}

function renderHearts(hp, maxHp) {
    const heartPath = 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';
    const items = [];
    for (let i = 0; i < maxHp; i++) {
        const filled = i < hp;
        items.push(
            `<svg class="heart-svg ${filled ? 'filled' : 'empty'}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${heartPath}"/></svg>`
        );
    }
    dom.hp.innerHTML = items.join('');
    dom.hp.setAttribute('aria-label', t('hpAria', { hp, maxHp }));
}

function updateHud(hud) {
    dom.score.textContent = hud.score.toLocaleString();
    const stage = hud.stage || STAGES[0];
    dom.wave.textContent = `Stage ${stage.id} · ${stage.name}`;
    if (hud.stagePhase === STAGE_PHASES.BOSS_STAGE) {
        dom.progress.textContent = 'BOSS';
    } else if (hud.stagePhase === STAGE_PHASES.BOSS_TRANSITION) {
        dom.progress.textContent = `Wave ${hud.stageTotalWaves} / ${hud.stageTotalWaves}`;
    } else {
        const currentWave = Math.max(1, hud.stageWaveIndex || 0);
        dom.progress.textContent = `Wave ${currentWave} / ${hud.stageTotalWaves}`;
    }

    if (dom.bossHpContainer) {
        const showBossBar =
            hud.stagePhase === STAGE_PHASES.BOSS_STAGE &&
            Boolean(hud.boss) &&
            game.state !== GAME_STATES.ULT_CASTING;
        dom.bossHpContainer.classList.toggle('hidden', !showBossBar);
        if (showBossBar) {
            const ratio = Math.max(0, Math.min(1, hud.boss.hp / Math.max(1, hud.boss.maxHp)));
            dom.bossHpName.textContent = hud.boss.name;
            dom.bossHpFill.style.width = `${(ratio * 100).toFixed(1)}%`;
            dom.bossHpValue.textContent = `${hud.boss.hp} / ${hud.boss.maxHp}`;
        }
    }

    if (hud.combo >= 2) {
        dom.combo.textContent = `${hud.combo} combo`;
        dom.combo.classList.remove('hidden');
    } else {
        dom.combo.classList.add('hidden');
    }

    renderHearts(Math.max(0, hud.hp), hud.maxHp);

    // 更新右下角魔力水晶球大招蓄力液位
    const pct = Math.max(0, Math.min(100, hud.ultCharge));
    if (dom.ultOrbFill) {
        dom.ultOrbFill.style.setProperty('--charge', `${pct}%`);
    }
    dom.ultPercent.textContent = `${pct}%`;

    if (hud.ultReady) {
        dom.ultGaugeBtn.classList.add('ready');
        dom.ultHint.textContent = t('ultHintReady');
    } else {
        dom.ultGaugeBtn.classList.remove('ready');
        dom.ultHint.textContent = t('ultHintCharging');
    }

    // 子彈時間倒數條
    if (hud.activeTemplate && hud.ultDuration > 0) {
        dom.ultRuneName.textContent = hud.activeTemplate.subtitle;
        const ratio = Math.max(0, Math.min(1, hud.ultTimeLeft / hud.ultDuration));
        dom.ultTimerFill.style.width = `${(ratio * 100).toFixed(1)}%`;
        dom.ultTimerText.textContent = hud.ultTimerStarted
            ? `${hud.ultTimeLeft.toFixed(1)}s`
            : `${hud.ultTimeLeft.toFixed(1)}s · Ready`;
    }
}

function syncDynamicLabels() {
    dom.menuBestScore.textContent = t('bestScore', { score: game.bestScore.toLocaleString() });

    const isPaused = game.state === GAME_STATES.PAUSED;
    dom.pauseLabel.textContent = isPaused ? t('resumeBtn') : t('pauseBtn');

    const muted = audioManager.getMuted();
    dom.muteLabel.textContent = muted ? t('soundOff') : t('soundOn');

    dom.ultHint.textContent = game.ultCharge >= 100 ? t('ultHintReady') : t('ultHintCharging');
}

function handleStateChange(state) {
    const isPaused = state === GAME_STATES.PAUSED;
    const isEndScreen = state === GAME_STATES.GAMEOVER || state === GAME_STATES.VICTORY;
    dom.menuOverlay.classList.toggle('hidden', state !== GAME_STATES.MENU);
    dom.pauseOverlay.classList.toggle('hidden', !isPaused);
    dom.stageClearOverlay.classList.toggle('hidden', state !== GAME_STATES.STAGE_CLEAR);
    dom.gameoverOverlay.classList.toggle('hidden', !isEndScreen);
    dom.hudLayer.classList.toggle(
        'hidden',
        state !== GAME_STATES.PLAYING && state !== GAME_STATES.ULT_CASTING && !isPaused
    );
    dom.bulletTimeOverlay.classList.toggle('hidden', state !== GAME_STATES.ULT_CASTING);
    if (state === GAME_STATES.ULT_CASTING && dom.bossHpContainer) {
        dom.bossHpContainer.classList.add('hidden');
    }

    dom.iconPause.classList.toggle('hidden', isPaused);
    dom.iconPlay.classList.toggle('hidden', !isPaused);
    dom.pauseLabel.textContent = isPaused ? t('resumeBtn') : t('pauseBtn');
    dom.btnPause.setAttribute('aria-pressed', String(isPaused));

    if (state === GAME_STATES.MENU) {
        showMenuHome();
        dom.menuBestScore.textContent = t('bestScore', { score: game.bestScore.toLocaleString() });
    } else if (isPaused) {
        setActiveButtonInGroup(dom.pauseNavBtns, dom.btnResume);
    } else if (state === GAME_STATES.STAGE_CLEAR) {
        setActiveButtonInGroup(dom.stageClearNavBtns, dom.btnNextStage);
    } else if (isEndScreen) {
        setActiveButtonInGroup(dom.gameoverNavBtns, dom.btnRestart);
    }
}

// 初始化遊戲核心
const game = new MagicCatGame(dom.canvas, {
    onStateChange: handleStateChange,
    onHudUpdate: updateHud,
    onUltResolved: showGradeBanner,
    onStageClear: (info) => {
        unlockStage(game.stageIndex + 1);
        dom.stageClearSub.textContent = `Stage ${info.stage.id} · ${info.stage.name}`;
        dom.stageClearScore.textContent = info.score.toLocaleString();
        dom.stageClearNext.textContent = `${info.nextStage.id}. ${info.nextStage.name}`;
        const healText = info.healed ? 'Restored +1 HP' : 'HP full';
        dom.stageClearNote.textContent = `${healText} · Next elite: ${info.nextStage.elite.name} (${info.nextStage.elite.hp} HP)`;
    },
    onGameOver: (summary) => {
        const isVictory = Boolean(summary.victory);
        if (isVictory) {
            unlockStage(STAGES.length - 1);
        }
        dom.gameoverTitle.textContent = isVictory ? t('victoryTitle') : t('gameoverTitle');
        dom.gameoverSub.textContent = isVictory ? t('victorySub') : t('gameoverSub');
        dom.finalScore.textContent = summary.score.toLocaleString();
        dom.finalBest.textContent = summary.bestScore.toLocaleString();
        dom.finalWave.textContent = `${summary.wave} / ${STAGES.length}`;
        dom.finalCombo.textContent = String(summary.maxCombo);
    }
});

// 初始化 MediaPipe Hands 手勢辨識器
const recognizer = new GestureRecognizer({
    videoEl: dom.webcamVideo,
    previewCanvas: dom.webcamPreview,
    onGesture: (gestureId, source) => {
        highlightGestureChip(gestureId);
        const meta = GESTURES[gestureId];
        if (meta) {
            highlightCamTestGesture(gestureId, `${t('srcWebcam')}: ${getGestureLabel(gestureId)}`);
        }
        game.handleGestureInput(gestureId, source);
    },
    onUltTrigger: () => {
        highlightCamTestGesture('ULT', `${t('srcWebcam')}: ${t('ultDetected')}`);
        game.tryTriggerUltimate();
    },
    onStatusChange: (status, message) => {
        const compactLabel =
            status === 'ready'
                ? t('camReady')
                : status === 'error'
                    ? t('camOffline')
                    : t('camDetecting');

        if (dom.camStatusText) {
            dom.camStatusText.textContent = compactLabel;
        }
        dom.camStatus.classList.toggle('ready', status === 'ready');
        dom.camStatus.classList.toggle('offline', status === 'error');
        dom.camStatus.dataset.status = status;
        dom.webcamBox.classList.toggle('hidden', status !== 'ready' || !userSettings.webcamPreview);

        dom.camtestStatus.textContent = message;
        dom.camtestStatus.classList.toggle('ready', status === 'ready');
    }
});

// 點擊右上角攝影機狀態或測試視窗狀態列即可主動重新請求攝影機權限
if (dom.camStatus) {
    dom.camStatus.style.cursor = 'pointer';
    dom.camStatus.title = 'Click to enable or retry camera permission';
    dom.camStatus.addEventListener('click', () => {
        if (!recognizer.isRunning) {
            recognizer.start();
        }
    });
}
if (dom.camtestStatus) {
    dom.camtestStatus.style.cursor = 'pointer';
    dom.camtestStatus.addEventListener('click', () => {
        if (!recognizer.isRunning) {
            recognizer.start();
        }
    });
}

// 頁面載入後主動請求攝影機權限
recognizer.start();

// 綁定主選單與關卡選擇 UI 按鈕
bindNavGroupHover(dom.homeNavBtns);
bindNavGroupHover(dom.pauseNavBtns);
bindNavGroupHover(dom.camtestNavBtns);
bindNavGroupHover(dom.settingsNavBtns);
bindNavGroupHover(dom.stageClearNavBtns);
bindNavGroupHover(dom.gameoverNavBtns);

dom.stageSlots.forEach((slot) => {
    slot.addEventListener('mouseenter', () => {
        if (!isStageUnlocked(Number(slot.dataset.stageIndex))) return;
        if (!slot.classList.contains('active')) {
            setActiveStageItem(slot);
            audioManager.playUiHover();
        }
    });
    slot.addEventListener('focus', () => {
        if (!isStageUnlocked(Number(slot.dataset.stageIndex))) return;
        setActiveStageItem(slot);
    });
    slot.addEventListener('click', () => {
        launchStage(Number(slot.dataset.stageIndex));
    });
});

dom.btnStageBack.addEventListener('mouseenter', () => {
    if (!dom.btnStageBack.classList.contains('active')) {
        setActiveStageItem(dom.btnStageBack);
        audioManager.playUiHover();
    }
});
dom.btnStageBack.addEventListener('focus', () => {
    setActiveStageItem(dom.btnStageBack);
});
dom.btnStageBack.addEventListener('click', () => {
    audioManager.playUiBack();
    showMenuHome();
});

dom.btnStart.addEventListener('click', () => {
    closeHowto();
    closeCamTest();
    closeSettings();
    audioManager.playUiConfirm();
    showStageSelect();
});

dom.btnHowto.addEventListener('click', () => {
    audioManager.playUiConfirm();
    openHowto();
});
dom.btnCloseHowto.addEventListener('click', closeHowto);
dom.btnHowtoOk.addEventListener('click', closeHowto);
dom.howtoOverlay.addEventListener('click', (e) => {
    if (e.target === dom.howtoOverlay) closeHowto();
});

dom.btnCamTest.addEventListener('click', () => {
    audioManager.playUiConfirm();
    openCamTest();
});
dom.btnCloseCamtest.addEventListener('click', closeCamTest);
dom.btnCamtestDone.addEventListener('click', closeCamTest);
dom.btnCamtestStart.addEventListener('click', () => {
    closeCamTest();
    audioManager.playUiConfirm();
    showStageSelect();
});
dom.camtestOverlay.addEventListener('click', (e) => {
    if (e.target === dom.camtestOverlay) closeCamTest();
});

// 設定面板綁定與即時生效
if (dom.btnSettings) {
    dom.btnSettings.addEventListener('click', () => {
        audioManager.playUiConfirm();
        openSettings();
    });
}
if (dom.btnCloseSettings) dom.btnCloseSettings.addEventListener('click', closeSettings);
if (dom.btnSettingsDone) {
    dom.btnSettingsDone.addEventListener('click', () => {
        audioManager.playUiConfirm();
        closeSettings();
    });
}
if (dom.btnSettingsReset) {
    dom.btnSettingsReset.addEventListener('click', () => {
        userSettings = { ...DEFAULT_SETTINGS };
        applySettings();
        saveSettings();
        audioManager.playUiConfirm();
    });
}
if (dom.settingsOverlay) {
    dom.settingsOverlay.addEventListener('click', (e) => {
        if (e.target === dom.settingsOverlay) closeSettings();
    });
}
if (dom.settingMasterVol) {
    dom.settingMasterVol.addEventListener('input', (e) => {
        userSettings.masterVol = Number(e.target.value);
        applySettings();
        saveSettings();
    });
}
if (dom.settingBgmVol) {
    dom.settingBgmVol.addEventListener('input', (e) => {
        userSettings.bgmVol = Number(e.target.value);
        applySettings();
        saveSettings();
    });
}
if (dom.settingSfxVol) {
    dom.settingSfxVol.addEventListener('input', (e) => {
        userSettings.sfxVol = Number(e.target.value);
        applySettings();
        saveSettings();
    });
    dom.settingSfxVol.addEventListener('change', () => {
        audioManager.playSealStepSFX(1);
    });
}
if (dom.settingScreenShake) {
    dom.settingScreenShake.addEventListener('change', (e) => {
        userSettings.screenShake = Boolean(e.target.checked);
        applySettings();
        saveSettings();
        audioManager.playUiHover();
    });
}
if (dom.settingWebcamPreview) {
    dom.settingWebcamPreview.addEventListener('change', (e) => {
        userSettings.webcamPreview = Boolean(e.target.checked);
        applySettings();
        saveSettings();
        audioManager.playUiHover();
    });
}
if (dom.settingDebugMetrics) {
    dom.settingDebugMetrics.addEventListener('change', (e) => {
        userSettings.showDebugMetrics = Boolean(e.target.checked);
        applySettings();
        saveSettings();
        audioManager.playUiHover();
    });
}

// 啟動時載入並套用已儲存的使用者設定
loadSettings();
applySettings();

// 鍵盤上下選擇 / Enter 確認 / Esc 返回（比照 Hollow Knight 選單手感）
window.addEventListener('keydown', (e) => {
    // Active gameplay keyboard fallback: 1–5 for hand-sign seals, Space for Parry Shield
    if (game.state === GAME_STATES.PLAYING) {
        if (e.code === 'Space') {
            e.preventDefault();
            game.tryActivateShield('keyboard');
            return;
        }
        const digitMatch = /^Digit([1-5])$/.exec(e.code);
        if (digitMatch) {
            e.preventDefault();
            const idx = Number(digitMatch[1]) - 1;
            const gid = GESTURE_IDS[idx];
            if (gid) {
                game.handleGestureInput(gid, 'keyboard');
            }
            return;
        }
        return;
    }

    if (game.state === GAME_STATES.PAUSED) {
        const items = dom.pauseNavBtns;
        if (!items.length) return;
        const currentIdx = Math.max(0, items.findIndex((el) => el.classList.contains('active')));

        if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
            e.preventDefault();
            setActiveButtonInGroup(items, items[(currentIdx + 1) % items.length]);
            audioManager.playUiHover();
        } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
            e.preventDefault();
            setActiveButtonInGroup(items, items[(currentIdx - 1 + items.length) % items.length]);
            audioManager.playUiHover();
        } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            items[currentIdx]?.click();
        }
        return;
    }

    if (game.state !== GAME_STATES.MENU) return;

    const isModalOpen =
        !dom.howtoOverlay.classList.contains('hidden') ||
        !dom.camtestOverlay.classList.contains('hidden') ||
        !dom.settingsOverlay.classList.contains('hidden');

    if (e.key === 'Escape') {
        if (!dom.howtoOverlay.classList.contains('hidden')) {
            closeHowto();
            return;
        }
        if (!dom.camtestOverlay.classList.contains('hidden')) {
            closeCamTest();
            return;
        }
        if (!dom.settingsOverlay.classList.contains('hidden')) {
            closeSettings();
            return;
        }
        if (menuSubView === 'stageSelect') {
            audioManager.playUiBack();
            showMenuHome();
        }
        return;
    }

    if (isModalOpen) return;

    const items =
        menuSubView === 'home'
            ? dom.homeNavBtns
            : [...dom.stageSlots.filter((s) => !s.classList.contains('locked')), dom.btnStageBack];

    if (!items.length) return;

    const currentIdx = Math.max(0, items.findIndex((el) => el.classList.contains('active')));

    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        const next = items[(currentIdx + 1) % items.length];
        if (menuSubView === 'home') setActiveHomeButton(next);
        else setActiveStageItem(next);
        audioManager.playUiHover();
    } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        const prev = items[(currentIdx - 1 + items.length) % items.length];
        if (menuSubView === 'home') setActiveHomeButton(prev);
        else setActiveStageItem(prev);
        audioManager.playUiHover();
    } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        items[currentIdx]?.click();
    }
});

dom.btnPause.addEventListener('click', () => {
    game.togglePause();
});

dom.btnResume.addEventListener('click', () => {
    game.resumeGame();
});

dom.btnPauseRestart.addEventListener('click', () => {
    audioManager.initContext();
    game.startNewGame(selectedStageIndex);
});

dom.btnPauseMenu.addEventListener('click', () => {
    game.returnToMenu();
});

dom.btnNextStage.addEventListener('click', () => {
    audioManager.initContext();
    game.advanceToNextStage();
});

dom.btnStageClearMenu.addEventListener('click', () => {
    game.returnToMenu();
});

dom.btnRestart.addEventListener('click', () => {
    audioManager.initContext();
    game.startNewGame(selectedStageIndex);
});

dom.btnBackMenu.addEventListener('click', () => {
    game.returnToMenu();
});

dom.ultGaugeBtn.addEventListener('click', () => {
    game.tryTriggerUltimate();
});

dom.btnMute.addEventListener('click', () => {
    const muted = audioManager.toggleMute();
    if (!muted && game.state === GAME_STATES.MENU) {
        audioManager.startHomeBGM();
    }
    dom.iconSoundOn.classList.toggle('hidden', muted);
    dom.iconSoundOff.classList.toggle('hidden', !muted);
    dom.muteLabel.textContent = muted ? t('soundOff') : t('soundOn');
    dom.btnMute.setAttribute('aria-pressed', String(muted));
});

// 瀏覽器自動播放限制：首次互動時自動解鎖 AudioContext 並啟動主頁 BGM
const unlockHomeAudio = () => {
    audioManager.initContext();
    if (game.state === GAME_STATES.MENU && !audioManager.getMuted()) {
        audioManager.startHomeBGM();
    }
    window.removeEventListener('pointerdown', unlockHomeAudio);
    window.removeEventListener('keydown', unlockHomeAudio);
};
window.addEventListener('pointerdown', unlockHomeAudio, { passive: true });
window.addEventListener('keydown', unlockHomeAudio, { passive: true });

// 套用初始文案與最高分並啟動背景渲染迴圈
window.__magicCatGame = game;
applyDomTranslations();
syncDynamicLabels();
syncStageSelectLocks();
game.startLoop();
