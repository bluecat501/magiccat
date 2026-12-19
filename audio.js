// ==========================================
// 魔法音樂與音效管理器 (Audio Manager - Legacy Entry)
// 已切換為 magic-cat-defense/assets/audio/ 內的可商用免費音檔素材
// ==========================================
const AudioManager = (function () {
    const BASE = './magic-cat-defense/assets/audio/';
    let isMuted = false;
    let bgmEl = null;

    function playOneShot(file, volume = 0.8) {
        if (isMuted) return;
        const a = new Audio(BASE + file);
        a.volume = volume;
        a.play().catch(() => {});
    }

    return {
        startBGM: function () {
            if (!bgmEl) {
                bgmEl = new Audio(BASE + 'bgm_stage.mp3');
                bgmEl.loop = true;
                bgmEl.volume = 0.5;
            }
            if (!isMuted) {
                bgmEl.play().catch(() => {});
            }
        },

        stopBGM: function () {
            if (bgmEl) {
                bgmEl.pause();
                bgmEl.currentTime = 0;
            }
        },

        playSlashSFX: function () {
            playOneShot('sfx_slash.mp3', 0.78);
        },

        playShieldSFX: function () {
            playOneShot('sfx_shield.mp3', 0.82);
        },

        playHurtSFX: function () {
            playOneShot('sfx_hurt.mp3', 0.88);
        },

        toggleMute: function () {
            isMuted = !isMuted;
            if (bgmEl) {
                if (isMuted) bgmEl.pause();
                else bgmEl.play().catch(() => {});
            }
            return isMuted;
        },

        isMuted: function () {
            return isMuted;
        }
    };
})();
