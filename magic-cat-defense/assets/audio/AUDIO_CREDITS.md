# 遊戲音樂與音效素材授權清單 (Audio Credits & License Audit)

本資料夾內的所有 BGM 與 SFX 素材皆來自使用者指定之免費商用素材網站，皆已核對授權條款：**可免費使用於非商業與商業遊戲專案、免強制署名（Credit Optional）**。

---

## 一、背景音樂 (BGM) — 來源：Pixabay Music

- **授權條款**：[Pixabay Content License](https://pixabay.com/service/license-summary/)
- **商用許可**：✅ 免費商用、免版稅、免強制署名
- **Content ID 核查**：✅ 三首曲目皆已確認頁面**無 Content ID Registered 標記**
- **注意事項**：不可將音檔單獨作為素材包再販售或二次散布；嵌入遊戲作品中使用完全合法。

| 遊戲檔名 | 用途 | 原曲名稱 | 作者 | 原始頁面 |
| :--- | :--- | :--- | :--- | :--- |
| `bgm_home.mp3` | 主頁 / 選單 BGM | Debussy - Clair De Lune (Arr. for Music Box) | GregorQuendel | https://pixabay.com/music/lullabies-debussy-clair-de-lune-arr-for-music-box-172747/ |
| `bgm_stage.mp3` | 一般關卡戰鬥 BGM | Hunters of Darkness - Epic and Mystical Fantasy Music | JuliusH | https://pixabay.com/music/mystery-hunters-of-darkness-epic-and-mystical-fantasy-music-247179/ |
| `bgm_boss.mp3` | Boss 戰史詩 BGM | Dark Fight Music Boss 2 | Montogoronto | https://pixabay.com/music/mystery-dark-fight-music-boss-2-252590/ |

---

## 二、遊戲音效 (SFX) — 來源：効果音ラボ & 小森平的免費下載音效

### 1. 効果音ラボ (Sound Effect Lab)
- **官方網站**：https://soundeffect-lab.info/
- **授權條款**：免費商用、免事前報告、免強制署名（[利用規約](https://soundeffect-lab.info/agreement/)）
- **注意事項**：著作權歸原作者所有，嵌入遊戲使用完全合法；禁止單獨再配布音檔、禁止用於 AI 訓練或註冊 YouTube Content ID / 聲音商標、禁止直連官網 MP3（本專案已下載至本地）。

### 2. 小森平的免費下載音效 (Taira Komori)
- **官方網站**：https://taira-komori.net/freesoundtw.html
- **授權條款**：免費商用、允許剪輯加工、免強制署名（官方歡迎於作品資訊欄附上網站連結）
- **注意事項**：禁止單獨再配布或販賣素材本身、禁止直連下載網址；嵌入遊戲使用完全合法。

| 遊戲檔名 | 用途 | 來源網站 | 原檔名 / 說明 |
| :--- | :--- | :--- | :--- |
| `sfx_boss_intro.mp3` | Boss 登場轉場 | 効果音ラボ | `anime/clock-tower-bell1.mp3`（魔の時計塔の鐘） |
| `sfx_boss_defeat.mp3` | Boss 擊敗淨化 | 効果音ラボ | `battle/magic-cure4.mp3`（神聖な光） |
| `sfx_slash.mp3` | 魔法彈 / 斬殺（隨連擊升調） | 効果音ラボ | `battle/magic-wind1.mp3`（風魔法・かまいたち） |
| `sfx_seal_step.mp3` | 結印單步成功（隨步驟升調） | 効果音ラボ | `button/decision16.mp3`（ガラスのような音） |
| `sfx_seal_mistake.mp3` | 結印比錯歸零 | 効果音ラボ | `button/beep3.mp3`（低音錯誤提示） |
| `sfx_shield.mp3` | 結界護盾 / 蓄力滿 | 効果音ラボ | `battle/magic-reflection1.mp3`（魔法反射・光の壁） |
| `sfx_hurt.mp3` | 受傷扣血 | 効果音ラボ | `battle/blow6.mp3`（打撃重擊） |
| `sfx_bullet_time.mp3` | 進入子彈時間 | 効果音ラボ | `battle/magic-circle1.mp3`（魔法陣を展開） |
| `sfx_ink_tick.mp3` | 描繪符咒墨水粒子 | 効果音ラボ | `button/cursor7.mp3`（輕巧光點音） |
| `sfx_ult_perfect.mp3` | 大招 PERFECT | 効果音ラボ | `battle/magic-attack-holy1.mp3`（聖魔法・裁きの光） |
| `sfx_ult_great.mp3` | 大招 GREAT | 効果音ラボ | `battle/magic-electron4.mp3`（雷魔法・落雷） |
| `sfx_ult_good.mp3` | 大招 GOOD | 小森平的免費下載音效 | `magic01/magic_wave1.mp3`（魔法波） |
| `sfx_ult_failed.mp3` | 大招 FAILED | 小森平的免費下載音效 | `magic01/erasing_magic1.mp3`（魔法消散反噬） |
| `sfx_game_over.mp3` | 遊戲結束 | 効果音ラボ | `anime/anxiety-piano1.mp3`（不安鋼琴低鳴） |

> 註：首頁選單與介面互動音效（`playUiHover` / `playUiConfirm` / `playUiBack`）已依需求還原為第一版原生 Web Audio API 輕柔合成音色。

---

## 三、未採用但同列清單之網站備註

- **Kenney.nl Audio (`https://kenney.nl/assets/category:Audio`)**：全站採用 **CC0（公眾領域）**，無任何版權與再散布限制。若未來計畫將專案以開源素材包形式公開或需要更多純 UI/RPG 音效，可優先補充 Kenney 音效。
- **Sonniss #GameAudioGDC (`https://sonniss.com/gameaudiogdc`)**：免費商用免版稅（不可單獨再散布或用於 AI 訓練），但因單一年度壓縮包高達數十 GB，不適合輕量網頁遊戲直接全包下載，故本次未採用。
