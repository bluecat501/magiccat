// ==========================================
// UI Strings Module (js/i18n.js) — English only
// ==========================================

const DICT = {
    pageTitle: 'Magic Cat Defense',
    menuKicker: 'Hand-sign tower defense',
    menuTitle: 'Magic Cat Defense',
    btnStart: 'Start game',
    btnHowto: 'How to play',
    btnCamTest: 'Camera test',
    btnSettings: 'Settings',
    bestScore: 'Best score: {score}',

    stage1Name: 'Moonlit Cloister',
    stage1Elite: 'Elite: Ward Wraith',
    stage1Meta: '3 Waves · Wisps, Tricksters & Ward · Boss: Ward Wraith',
    stage2Name: 'Forbidden Archive',
    stage2Elite: 'Elite: Phantom Weaver',
    stage2Meta: '4 Waves · Twin-Orb Volley · Boss: Phantom Weaver',
    stage3Name: 'Bell Tower Spire',
    stage3Elite: 'Elite: Soul Warden',
    stage3Meta: '4 Waves · Interruptible Chant · Boss: Soul Warden',
    selectStageTitle: 'Select Stage',
    btnStageBack: 'Back',

    stageClearTitle: 'Stage cleared',
    statCurrentScore: 'Current score',
    statNextStage: 'Next stage',
    btnNextStage: 'Next stage',
    victoryTitle: 'Sanctuary defended',
    victorySub: 'All 3 stages cleared',
    statStage: 'Stage reached',

    hudScoreLabel: 'Score',
    ultModeLabel: 'Bullet time · 0.08x',
    pauseBtn: 'Pause',
    resumeBtn: 'Resume',
    soundOn: 'Sound',
    soundOff: 'Muted',
    camDetecting: 'Detecting Camera',
    camReady: 'Camera Ready',
    camOffline: 'Camera Offline',
    webcamCaption: 'Tracking · Open both palms for ult',
    ultHintCharging: 'Charge',
    ultHintReady: 'Cast',
    ultInstruction: 'Hold left click to start timer & trace the rune in one stroke',

    pauseKicker: 'Paused',
    pauseTitle: 'Game paused',
    btnResume: 'Resume',
    btnPauseRestart: 'Restart',
    btnPauseMenu: 'Main menu',

    howtoTitle: 'How to play',
    guide1Title: 'Multi-hit gesture seals',
    guide1BodyHtml: 'Every ghost floats 1–3 hand-sign seals above its head. Perform a sign (or press keys <strong>1–5</strong>) to strike <strong>every</strong> on-screen enemy sharing that leading seal at once.',
    guide2Title: 'Parry shield during Boss duels',
    guide2BodyHtml: 'Watch the Boss’s converging glow telegraph, then raise <strong>both fists</strong> (or press <strong>Space</strong>) to activate the cooldown Parry Shield and reflect incoming orbs straight back for 1 HP damage.',
    guide3Title: 'Bullet-time rune ultimate',
    guide3BodyHtml: 'At 100% charge, <strong>open both palms</strong> or <strong>right click</strong> to enter 0.08x bullet time and trace the rune in one stroke. <strong>Perfect</strong> clears all foes and heals 1 HP; <strong>Great</strong> clears ghosts and hurts Bosses.',
    btnHowtoOk: 'Got it',

    camtestTitle: 'Camera and gesture test',
    camtestInit: 'Starting camera and hand model',
    camtestWaiting: 'Waiting for hand gesture',
    chipPoint: 'Point',
    chipPeace: 'Peace',
    chipOk: 'OK',
    chipThumb: 'Thumb',
    chipShaka: 'Shaka',
    chipFist: 'Both Fists (Shield)',
    chipUlt: 'Ultimate',
    btnCamtestStart: 'Start game',
    btnCamtestDone: 'Back to menu',
    settingsTitle: 'Settings',
    settingMasterVol: 'Master Volume',
    settingBgmVol: 'Music (BGM)',
    settingSfxVol: 'Sound Effects (SFX)',
    settingScreenShake: 'Screen Shake',
    settingWebcamPreview: 'Camera Preview Window',
    settingDebugMetrics: 'Spell AI Metrics (Debug)',
    btnSettingsReset: 'Reset Defaults',
    btnSettingsDone: 'Done',
    srcWebcam: 'Webcam',
    ultDetected: 'Both palms open (Ultimate)',

    gameoverTitle: 'Defense fallen',
    gameoverSub: 'Run summary',
    statFinalScore: 'Final score',
    statBestScore: 'Best score',
    statCombo: 'Max combo',
    btnRestart: 'Play again',
    btnBackMenu: 'Main menu',

    gradeMetrics: 'Coverage {coverage}% · Precision {precision}% · Order {order}%',
    gradeMetricsAi: 'MLP {aiConfidence}% · Coverage {coverage}% · Precision {precision}%',
    hpAria: 'Health {hp} / {maxHp}',

    floatHeal: '+1 HP Heal',
    floatCrit: 'Crit',
    floatShieldBreak: 'Shield break',
    floatUltReady: 'Ultimate ready · Open both palms',
    gestureLabels: {
        POINT: 'Point',
        PEACE: 'Peace',
        OK: 'OK',
        THUMB: 'Thumb',
        SHAKA: 'Shaka',
        FIST: 'Both Fists (Shield)',
        PALM: 'Palm (Ult)'
    }
};

export function getLang() {
    return 'en';
}

export function t(key, params = {}) {
    let value = DICT[key];
    if (typeof value !== 'string') return key;
    for (const [k, v] of Object.entries(params)) {
        value = value.replaceAll(`{${k}}`, String(v));
    }
    return value;
}

export function getGestureLabel(gestureId) {
    return (DICT.gestureLabels && DICT.gestureLabels[gestureId]) || gestureId;
}

export function applyDomTranslations(root = document) {
    document.title = t('pageTitle');
    document.documentElement.lang = 'en';

    root.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (key) el.textContent = t(key);
    });

    root.querySelectorAll('[data-i18n-html]').forEach((el) => {
        const key = el.getAttribute('data-i18n-html');
        if (key) el.innerHTML = t(key);
    });
}
