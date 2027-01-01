/* 突襲頁英文版：切成英文時，把突襲頁畫面上的中文（含動態產生的推薦、攻擊紀錄、提示）換成英文。
   只在顯示時翻譯，不動任何資料或計算；玩家名字不翻。切回中文時還原原本的文字。
   做法：整句對照 → 數字樣板（正規表示式）→ 片語對照（長的先換）→ 標點。 */
(function () {
    const LANG_KEY = 'tt2_raid_lang';
    let lang = 'zh';
    try { lang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'zh'; } catch (e) {}

    // 官方英文卡名（GameHive RaidSkillInfo）
    const CARD_EN = { MoonBeam: 'Moon Beam', Fragmentize: 'Fragmentize', SkullBash: 'Skull Bash', RazorWind: 'Razor Wind', WhipOfLightning: 'Whip of Lightning', BurstCount: 'Clanship Barrage', Purify: 'Purifying Blast', LimbBurst: 'Psychic Shackles', FlakShot: 'Flak Shot', Haymaker: 'Cosmic Haymaker', ChainLightning: 'Chain of Vengeance', MirrorForce: 'Mirror Force', CelestialStatic: 'Celestial Static', Weaken: 'Guard Break', BarbedMorningstar: 'Barbed Morningstar', BurningAttack: 'Blazing Inferno', PoisonAttack: 'Acid Drench', DecayingAttack: 'Decaying Strike', Fuse: 'Fusion Bomb', Shadow: 'Grim Shadow', PlagueAttack: 'Thriving Plague', Disease: 'Radioactivity', Swarm: 'Ravenous Swarm', RuinousRust: 'Ruinous Rain', PowerBubble: 'Corrosive Bubbles', RuneAttack: 'Maelstrom', MagicPotion: 'Amplify', SandsOfTime: 'Sands of Time', CosmicBarb: 'Cosmic Barb', ExecutionersAxe: 'Crushing Instinct', CrushingVoid: 'Insanity Void', MentalFocus: 'Rancid Gas', ImpactAttack: 'Inspiring Force', InnerTruth: 'Soul Fire', FinisherAttack: 'Victory March', SuperheatMetal: 'Prismatic Rift', BurstBoost: 'Ancestral Favor', LimbSupport: 'Grasping Vines', TotemFairySkill: 'Totem of Power', TeamTactics: 'Team Tactics', SpinalTap: 'Skeletal Smash', AstralEcho: 'Astral Echo', TriangleSupport: 'Radiant Kaleidoscope', BattleDrums: 'Battle Drums' };
    // 網頁其他地方用的中文卡名（跟 RAID_CARD_NAME_ZH 不同的別名）
    const CARD_ZH_ALIAS = { '星體迴聲': 'AstralEcho', '稜角裂痕': 'SuperheatMetal', '骨骼粉碎': 'SpinalTap', '輻射萬花筒': 'TriangleSupport', '破碎的爆炸': 'Weaken', '時間之沙': 'SandsOfTime', '宇宙激光': 'Haymaker', '紫球': 'CrushingVoid', '晨星': 'BarbedMorningstar', '凱旋': 'FinisherAttack', '瘋狂': 'CrushingVoid', '鏡子': 'MirrorForce', '防空': 'FlakShot', '圖騰': 'TotemFairySkill', '回聲': 'AstralEcho', '戰鼓': 'BattleDrums', '瘟疫': 'PlagueAttack', '沙漏': 'SandsOfTime', '萬花筒': 'TriangleSupport', '重拳': 'Haymaker', '毀了雨': 'RuinousRust' };

    /* 片語對照：「中文=英文」，一行一筆。長的片語優先（整句先對到，對不到才拆成小片語） */
    const PHRASES = `
最佳打法：瘋狂無效、凱旋行軍、帶刺的晨星看時機（合計傷害高才留），這輪會打死王時照比例留幾組打下一隻王｜全公會一起，按一下切換=Best: hold Insanity Void, Victory March and Barbed Morningstar for their timing (only if the total is higher); when this round kills the boss, save some sets for the next boss | Guild-wide, tap to switch
最佳打法：瘋狂無效、凱旋行軍、帶刺的晨星看時機（合計傷害高才留），這輪會打死王時照比例留幾組打下一隻王=Best: hold Insanity Void, Victory March and Barbed Morningstar for their timing (only if the total is higher); when this round kills the boss, save some sets for the next boss
梭哈：全部打現在這隻王，傷害高的先｜全公會一起，按一下切換=All-in: everything on the current boss, strongest first | Guild-wide, tap to switch
梭哈：全部打現在這隻王，傷害高的先=All-in: everything on the current boss, strongest first
配卡：他用的牌 ÷ 推薦的牌（都打最好的部位）；打法：實際傷害 ÷ 應打。灰色「參考」＝只有 1 輪，誤差約 5%=Deck: his deck ÷ recommended decks (both on their best parts); Play: actual ÷ expected. Grey "(ref)" = only 1 round, about ±5%
（參考）= (ref)
舊規則的數字，背景重算好會換掉=From the previous rules; updated once recalculated
整輪都算好後顯示百分比=Shown once the whole round is calculated
📱 iOS 上要先把此網頁「加入主畫面」，並從主畫面圖示打開，才能開啟通知（Safari／Chrome／Edge 都適用）=📱 On iOS, add this page to the Home Screen and open it from the icon first, then you can turn on notifications (Safari/Chrome/Edge)
上要先把此網頁「加入主畫面」，並從主畫面圖示打開，才能開啟通知（Safari／Chrome／Edge 都適用）=, add this page to the Home Screen and open it from the icon first, then you can turn on notifications (Safari/Chrome/Edge)
突襲期間會即時記錄最近 5 筆事件，畫面卡住時可以截圖或複製這裡的內容回報=During a raid the last 5 events are logged here; if the screen freezes, screenshot or copy this to report
瘋狂無效：肉體部位最少 5 個時使用（看整隻王的肉體部位數，攻擊的部位可以是盔甲）=Insanity Void: use with at least 5 body parts (counts the whole boss; the part you hit can be armor)
還沒收到這場王的資料（連上即時資料、收到開場或每輪的快照後才會有）。=No boss data for this raid yet (available after connecting and receiving the opening or round snapshot).
還沒有目前王的部位狀態（突襲頁連上即時資料後再算）。=No part status for the current boss yet (calculated once the raid page is connected).
這隻王已經打死了，推薦等下一隻王（或下一場突襲）出來再算。=This boss is dead; recommendations will be calculated when the next boss (or next raid) appears.
模擬資料還沒載入（公會帳號資料或模擬器），請稍後重新整理。=Simulation data not loaded yet (guild account data or simulator); please refresh later.
禁打 2 個以上，湊不到 6 骨架，這隻王用不到凱旋行軍。=2 or more parts banned: 6 skeletons are impossible, so Victory March can't be used on this boss.
剩下的卡湊不出凱旋行軍的牌組（或公會打過不到 10 次）。=Remaining cards can't form a Victory March deck (or the guild used it fewer than 10 times).
還沒有 seed（到「門票試算」上傳），或還在讀取中。=No seed yet (upload it in "Ticket Calculator"), or still loading.
這輪次數已用完，以下是照目前狀態推薦的下一輪牌組=Attacks used up this round; below are next-round decks for the current state
讀不到這一場的攻擊紀錄（伺服器可能在重新啟動）。=Can't load this raid's attack log (the server may be restarting).
尚未收到真實攻擊資料，以下可能不是目前正在打的王=No live attack data yet; the boss below may not be the current one
⏳ 尚未收到真實攻擊資料，以下可能不是目前正在打的王=⏳ No live attack data yet; the boss below may not be the current one
部位剩的血吃不下，或別人把盔甲打掉（破甲時機變了）=Part HP too low to absorb it, or others broke the armor (armor-break timing changed)
還沒出場：沒有 seed，打到這隻才知道詛咒甲幾個=Not spawned yet: no seed, cursed armor count known only when reached
死靈熊研究的突襲加成（公會死靈熊中位數 Lv.=Necrobear research raid bonus (guild median Lv.
不能打的部位裡的詛咒甲，不能比不能打的部位還多。=Cursed armor among unhittable parts can't exceed the number of unhittable parts.
已上傳到伺服器，所有人的推薦牌組都會更新。=Uploaded to the server; everyone's recommended decks will update.
尚未有任何突襲資料，請先連線或使用示範模式=No raid data yet; connect first or use demo mode
研究還沒點滿，去突襲研究點掉，傷害會變高=Research points unspent; spend them in Raid Research for more damage
肉體薄，瘋狂無效之前別打（留 6 肉體）=Thin body: don't hit before Insanity Void (keep 6 body parts)
瘋狂無效能配的最高傷害牌組（6 肉體時）=Highest-damage Insanity Void deck (at 6 body parts)
人沒用）：剩血多的先打，別把小部位打成骨架= unused): hit the parts with most HP first; don't turn small parts into skeletons
套加格裝備（鐵殼守衛、深海豎琴、林地笛翾）=sets with bonus equipment (Ironclad Guard, Deep Sea Harpist, Woodland Piper)
下一場還沒開打，開打後就會列出每一隻王。=The next raid hasn't started; each boss will be listed once it starts.
儲存失敗（瀏覽器儲存空間不夠或被封鎖）。=Save failed (browser storage full or blocked).
凱旋行軍時段：先清小部位湊 6 個骨架（=Victory March phase: clear small parts first to get 6 skeletons (
肚＝只剩其中一個、四肢＝頭肚都不能打。=Chest = only one of them left; Limbs = neither head nor chest hittable.
照推薦打應打（只看牌選得好不好，不含打法）=Expected following the reco (deck choice only, play excluded)
他用的牌組應打（打得好不好）；配卡：舊的配卡=expected for the deck he used (how well he played); Deck: old deck score
請輸入管理密碼（第一次輸入後會記在這支手機）=Enter the admin password (remembered on this phone after the first time)
筆舊版留下的攻擊紀錄，確定要匯入到目前的資料庫嗎？= old attack records found; import them into the current database?
收尾：一起收掉其他部位，再用凱旋行軍打=Finish: clear the other parts together, then use Victory March
所有關卡的最佳禁打（點某一關切換過去）=Best bans for every level (tap a level to switch)
已複製本場戰報，到戰報分析頁貼上即可=Raid report copied; paste it in the report analysis page
帳號資料（官方，每 12 小時更新）=Account data (official, updated every 12 hours)
打王進度（每一隻要打的盔甲＋斬殺線）=Boss progress (armor + kill line for each boss)
檔案格式不對，裡面找不到攻擊紀錄陣列=Wrong file format: no attack array found
辨識完成，請核對卡片後填下面的狀態。=Recognized; check the cards and fill in the state below.
刀（傷害已依部位血量估算算進總傷害）= hits (damage estimated from part HP and added to total)
匯入失敗，請確認網路連線後再試一次：=Import failed; check your connection and try again:
如果要幾輪打完（每輪目標＝整場總傷害=To finish in N rounds (target per round = total raid damage
上傳失敗：連不到伺服器，請稍後再試。=Upload failed: can't reach the server, try again later.
），建議留到下一輪卡片重新可用再打=); better to wait until cards reset next round
詛咒甲只用撼地破甲、毀了雨的牌組打=Hit cursed armor only with Fragmentize / Ruinous Rain decks
要把伺服器上的情境還原成這份備份（=Restore the server scenarios to this backup (
管理密碼不對，請再按一次重新輸入。=Wrong admin password; tap again to re-enter.
平均打完其他部位，最後用凱旋行軍打=Clear the other parts evenly, then finish with Victory March
低傷名單（低於自己均傷一半的次數）=Low-damage list (attacks below half of own average)
統計還沒載入好，請稍後再按一次。=Stats not loaded yet; tap again later.
篩選玩家名稱（留空顯示全部排行）=Filter by player name (empty = full ranking)
沒照推薦打，點一下看最接近的推薦=Didn't follow the reco; tap to see the closest reco
模擬器載入失敗，請重新整理再試。=Simulator failed to load; refresh and try again.
剩下的卡湊不出現在打得到的牌組。=Remaining cards can't form a deck that can hit now.
個），所有人的推薦牌組都會更新。=), everyone's recommended decks will update.
能打的部位沒有盔甲、詛咒甲｜缺=No armor or cursed armor on hittable parts | missing
開啟通知（不用開網頁也會收到）=Turn on notifications (works with the page closed)
還原前會先自動備份現在的情境。=The current scenarios are backed up automatically before restoring.
這個檔案不是正確的 JSON。=This file isn't valid JSON.
綠＝有（點了可以重新匯入取代）=Green = present (tap to re-import and replace)
照最容易發生的順序：詛咒甲先拆=In the most likely order: break cursed armor first
每刀加起來＝約幾刀，越少越好）=per hit summed = approx. hits, fewer is better)
剩下的卡湊不出瘋狂無效的牌組。=Remaining cards can't form an Insanity Void deck.
全公會的傷害可能清不完其他部位=Guild damage may not clear the other parts
個情境，整份取代伺服器上現在的= scenarios, replacing everything on the server
讀取圖片失敗，請換一張再試。=Failed to read the image; try another one.
這不是有效的 JSON 檔案=Not a valid JSON file
開（推薦留一組，按一下關掉）=On (reco keeps one set; tap to turn off)
（尚未收到任何突襲事件資料）=(No raid events received yet)
🐛 除錯：顯示原始收到的資料=🐛 Debug: show raw received data
除錯：顯示原始收到的資料=Debug: show raw received data
拆盔甲：先打頭部（厚的先拆）=Break armor: hit Head first (thick first)
有詛咒甲的話，請選詛咒類型。=If there's cursed armor, choose the curse type.
沒有同時攻擊這些部位的牌組。=No deck hits all of these parts together.
沒有血量紀錄，用他這場均傷估=No HP record; estimated from his average this raid
破碎本能：只能攻擊頭部和肚子=Crushing Instinct: Head and Chest only
碎顱打擊：只能攻擊頭部和雙腳=Skull Bash: Head and Legs only
皎月光束：只能攻擊肚子、雙手和雙肩=Moon Beam: Chest, Hands and Shoulders only
撕裂風刃：只能攻擊肉體=Razor Wind: body only
繁藤蝕骨：只能攻擊四肢=Grasping Vines: limbs only
防空高砲：只能攻擊盔甲=Flak Shot: armor only
靈魂鎖鏈：只能攻擊四肢=Psychic Shackles: limbs only
伺服器沒收到的即時攻擊已補登=Live attacks the server missed have been filled in
刀剩下的卡太弱（不到平常每刀= hits: remaining cards too weak (below usual per-hit
卡片等級變了（換水晶／升級）=Card levels changed (crystal swap / upgrade)
基礎傷害（全部／爆裂／苦痛）=Base damage (all / burst / affliction)
找不到這個人的官方帳號資料。=No official account data for this player.
依傷害效率確認禁打：排隊中=Check bans by damage efficiency: queued
公會名稱（例如《亞瑟斯》）=Guild name (e.g. 《亞瑟斯》)
刀數或用過的卡變了（上次剩=Attack count or used cards changed (last time left
帶刺的晨星丨5肉體再打盔甲=Barbed Morningstar | hit armor at 5 body parts
手動貼上遊戲匯出的 CSV=Paste the game's CSV export manually
（不需要花資源升級的卡片）=(cards not worth upgrading)
（研究實際點到的突襲加成）=(raid bonus from research actually unlocked)
，最後一起收掉再用凱旋行軍=, then clear them together and use Victory March
估算，開打後換成即時進度=estimate; switches to live progress once the raid starts
伺服器上同狀態算好的推薦=Reco already computed on the server for this state
依前後兩刀的部位血量算出=Calculated from part HP before and after
依部位血量＋他這場均傷估=Estimated from part HP + his average this raid
其他部位剩不多，先集中打=Other parts nearly done; focus first
取得戰報失敗，請稍後再試=Failed to get the report; try again later
已儲存，推薦牌組已更新。=Saved; recommended decks updated.
快速估算，正式結果計算中=Quick estimate; full result calculating
沒有含有所選卡片的牌組。=No deck contains the selected cards.
的推薦牌組（開打前預估）= recommended decks (pre-raid estimate)
詛咒甲（詛咒一直都在）：=Cursed armor (curse stays active):
讀取失敗：檔案格式不對。=Read failed: wrong file format.
部位狀態改變，重新計算中=Part state changed, recalculating
（用突襲水晶升級的卡片）=(cards upgraded with raid crystals)
｜全公會一起，按一下切換= | Guild-wide, tap to switch
下載失敗，請稍後再試。=Download failed; try again later.
凱旋行軍這輪已經用過。=Victory March already used this round.
把這一場的戰報存成圖片=Save this raid's report as an image
收尾（其他都打成骨架）=Finish (everything else skeleton)
沒有這個人的帳號資料。=No account data for this player.
瘋狂無效這輪已經用過。=Insanity Void already used this round.
目前還沒有任何攻擊紀錄=No attack records yet
算不出來，請稍後再試。=Couldn't calculate; try again later.
紅框＝爆裂　藍框＝苦痛=Red frame = Burst　Blue frame = Affliction
紅＝缺（點了帶入條件）=Red = missing (tap to fill in)
這一場目前沒有攻擊紀錄=No attack records in this raid yet
關），所有人都看得到。=off), visible to everyone.
；正在打的王用即時部位=; current boss uses live parts
；頭肚＝頭肚都能打、頭=; Head+Chest = both hittable, Head
加成卡（水晶／賽季）=Boosted cards (crystal / season)
打法＝他用的牌組應打=Play = expected for the deck he used
打的不是推薦裡的組：=Not a set from the reco:
期望突襲均傷（這場）=Expected raid average (this raid)
沒有可以模擬的牌組。=No deck to simulate.
沒有瘋狂無效這張卡。=Doesn't own Insanity Void.
沒點的死靈熊研究點數=Unspent Necrobear research points
照他自己的推薦牌組打=Following his own recommended decks
規則一樣：剩下的肉體=Same rule: remaining body
載入這一場的攻擊紀錄=Load this raid's attack log
這一場沒有攻擊紀錄。=No attack records in this raid.
關（按一下保留一組）=Off (tap to keep one set)
關（按一下留一組）=Off (tap to keep one set)
防空高砲丨1肉體再打=Flak Shot | wait for 1 body part
頭或肚其中一個不能打=Head or Chest not hittable
（頭或肚＋一個四肢）=(Head or Chest + one limb)
）：集中用單體牌組打=): focus with single-part decks
🦴 骨架（無法攻擊）=🦴 Skeleton (can't attack)
骨架（無法攻擊）=Skeleton (can't attack)
任一單部位的牌組（=Single-part decks (
位（依總傷害排序）= (sorted by total damage)
個骨架，凱旋行軍打= skeletons, Victory March hits
先選狀態，再點部位=Pick a state, then tap parts
凱旋行軍時段：已經=Victory March phase: already
帶刺的晨星丨現在打=Barbed Morningstar | hit now
推薦已經有瘋狂無效=Reco already includes Insanity Void
攻擊次數已經用完。=No attacks left.
沒點的突襲研究點數=Unspent raid research points
照各部位血量平均打=Spread evenly by part HP
瘋狂無效時段（還有=Insanity Void phase (still
盔甲），照一般推薦=armor), use the normal reco
部位狀態改變，重新=Part state changed, re
）：伺服器沒收到這=): the server didn't receive this
瘋狂無效丨現在打=Insanity Void | hit now
瘋狂無效丨6 肉體再打=Insanity Void | wait for 6 body parts
凱旋行軍丨6 骨架再打=Victory March | wait for 6 skeletons
下一場 M-=Next raid M-
裡沒有 M-= has no M-
個部位，湊不到 6 肉體= parts, can't reach 6 body parts
個部位，湊不到 6 骨架= parts, can't reach 6 skeletons
個部位能打，湊不到 6 肉體= parts hittable, can't reach 6 body parts
等不到 6 肉體（全公會=Won't reach 6 body parts (guild
（下一場，照 seed）=(next raid, from seed)
剩血最多（=Most HP left (
苦痛持續時間=Aff. Duration
持續時間=Duration
待算=…
打掉的血=HP dealt
玩家卡片等級=Player card levels
公會總覽=Guild overview
帳號資料=Account data
選擇玩家=Choose a player
或輸入名稱搜尋（打一個字就會列出）=Or type a name to search
找不到這個名字=No player with this name
常用牌組的關鍵卡=Key cards in common decks
公會最常用的 5 組牌，沒有特別低的卡。=No low cards in the guild's 5 most used decks.
等級成長紀錄=Level history
紀錄期間內卡片等級沒有變化。=No level changes on record.
讀不到等級紀錄。=Can't load level history.
建議先升級=Upgrade first
搜尋名字=Search name
放水晶就好，不用升=Put in crystals, no need to upgrade
計算中…=Calculating…
讀不到攻擊紀錄，請稍後再試。=Can't load attack records, try again later.
找不到這位玩家的官方卡片資料。=No official card data for this player.
% ＝幾成的刀會帶。每類 6 張靠自己升，另外幾張放水晶。=% = share of attacks using it. Level 6 per type yourself; put the rest in crystals.
卡應該夠了=enough cards
下輪試算，沿用目前王、部位與血量。=Next-round estimate using the current boss, parts and HP.
四肢肉體=Exposed limbs
別集中打=avoid focused attacks
各限 1 組=one deck each
限 1 組=at most one deck each
留 6 肉體給瘋狂無效=keep 6 body parts for Crushing Void
頭肚晚破=break head and chest last
雙肩=Both shoulders
雙手=Both hands
先別集中打（要比四肢晚破）=: don't focus yet (should break after the limbs)
每人最多 1 組集中打（要比四肢晚破）=: focus with at most 1 deck each (should break after the limbs)
先別集中打（留 6 肉體給瘋狂無效）=: don't focus yet (keep 6 body parts for Crushing Void)
每人最多 1 組集中打（留 6 肉體給瘋狂無效）=: focus with at most 1 deck each (keep 6 body parts for Crushing Void)
卡片總等級=Total card level
官方資料，=Official data,
我換水晶了=I swapped crystals
手動按推薦=Manual reco
打法：實際=Play: actual
扛詛咒換算=Curse-adjusted
整場總傷害=Total raid damage
模擬計算中=Simulating
死靈熊等級=Necrobear level
每個詛咒甲=Per cursed armor
每刀＝最近=Per hit = recent
沒有上傳。=Nothing uploaded.
沒有這張卡=Doesn't own this card
浮動小工具=Floating widget
小窗=Popup
部位血量（按住拖動）=Part HP (drag)
目前沒有突襲資料=No raid data
照即時資料=From live data
狀態變了：=State changed:
瘋狂無效：=Insanity Void:
盔甲／肉體=Armor/Body
目前顯示：=Showing:
秒後再算｜=s until recalculation |
筆攻擊紀錄= attack records
給凱旋行軍=for Victory March
肉體以上時=body parts or more
肉體等得到=body parts reachable
計算下一場=Calculating next raid
計算失敗：=Calculation failed:
載入模擬器=Loading simulator
這台裝置上=On this device
重新計算中=Recalculating
重複的卡：=Duplicate cards:
鏡子力使用=Mirror Force usage
頭肚都能打=Head and Chest hittable
（下一輪）=(next round)
（頭＋肚）=(Head + Chest)
，傷害不明=, damage unknown
｜突襲等級= | Raid level
｜資料不足= | Not enough data
｜賽季加成= | Season bonus
」的攻擊紀錄=" attack records
個以上，目前= or more, currently
個情境）嗎？= scenarios)?
到下一輪結束=by end of next round
士氣加成：+=Morale bonus: +
寶石研究點數=Gemstone research points
少見情境｜缺=Rare scenario | missing
張門票（增傷= tickets (damage bonus
應打 計算中=Exp. calculating
拆盔甲：先打=Break armor: hit first
最近 6 場=Last 6 raids
有重複的卡：=Duplicate cards:
每一類要選滿=Fill every category
每輪使用總覽=Usage per round
沒有公會資料=No guild data
沒有可比的刀=No comparable hits
沒有帳號資料=No account data
照 seed=From seed
照推薦打應打=Exp. following reco
留給凱旋行軍=Save for Victory March
禁打部位還有=Banned parts still have
筆，卡片不明= records, cards unknown
肉體再打盔甲=body parts, then hit armor
複製除錯資料=Copy debug data
詛咒甲輪流打=Rotate cursed armor
返回全部場次=Back to all raids
這場只打到第=This raid only reached
這輪已經用過=Already used this round
避開薄的部位=Avoid thin parts
預計幾輪打完=Estimated rounds to finish
（兩個四肢）=(two limbs)
（厚的先拆）=(thick first)
（手機上傳）=(phone upload)
（最新一場）=(latest raid)
（瘋狂無效照=(Insanity Void by
不到 0.1%=under 0.1%
中繼伺服器網址=Relay server URL
依傷害效率確認=Check by damage efficiency
個在禁打部位）= in banned parts)
個在禁打）= banned)
先拆盔甲（肉體=Break armor first (body
剩餘要打總血量=Remaining HP to deal
加成：未偵測到=Bonus: not detected
匯入模擬器圖片=Import simulator image
已下門票，增傷=Tickets placed, damage bonus
情境檔已更新（=Scenarios updated (
拆詛咒甲：先打=Break cursed armor: hit first
推薦重算紀錄（=Reco recalculation log (
收合更早的場次=Collapse earlier raids
改回伺服器資料=Revert to server data
整場應打總血量=Total HP to deal this raid
格水晶沒放卡（= crystal slots empty (
死靈熊等級線圖=Necrobear level chart
沒有上次的推薦=No previous reco
的 seed（= seed (
目前還沒有場次=No raids yet
總計 / 平均=Total / Avg
複製這段文字：=Copy this text:
要用這個檔案的=Use this file's
請選加成類型。=Choose the buff type.
載入帳號資料中=Loading account data
這台裝置上找到=Found on this device
頭＋肚都不能打=Neither Head nor Chest hittable
點選放水晶的卡=Tap the crystal cards
（只剩頭或肚）=(only Head or Chest left)
（要等於 8）=(must equal 8)
，其他部位平均=, other parts evenly
加成／詛咒／士氣=Buff / Curse / Morale
卡片重複被拿掉：=Duplicate cards removed:
士氣加成：未找到=Morale bonus: not found
找不到名稱包含「=No name contains "
排隊中（前面還有=Queued (ahead:
攻擊紀錄快取失敗=Attack log cache failed
檔案裡沒有情境。=No scenarios in the file.
死靈熊等級紀錄從=Necrobear level log since
沒有符合的牌組。=No matching deck.
清空這個公會欄位=Clear this guild slot
詛咒：每個詛咒甲=Curse: per cursed armor
門票試算選的關卡=Level chosen in Ticket Calculator
開（按一下關掉）=On (tap to turn off)
顯示更早的場次（=Show earlier raids (
（剩血少的先拆）=(lowest HP first)
（只剩一個四肢）=(only one limb left)
（已算進總傷害）=(included in total damage)
；每輪刀數＝公會=; hits per round = guild
今天=Today
深色模式=Dark mode
淺色模式=Light mode
門票試算=Ticket Calculator
禁打計算失敗=Ban calculation failed
再試一次=Try again
改回自動=Back to auto
刀數／均傷用的是你手動填的數字=Attacks / avg damage use your own numbers
讀不到最近場次的紀錄，先用預設的出刀能力，門票不準=Could not read recent raids; using default attack power, tickets may be off
讀不到 seed（可能是網路問題），請關掉視窗再打開。=Could not load the seed (maybe a network problem). Close and reopen this window.
昨天=Yesterday
前天=2 days ago
已複製到剪貼簿=Copied to clipboard
玩家資料庫=Player Database
💡 配卡圖已生成！請【長按下方圖片】即可儲存至手機相簿=💡 Deck image ready! Long-press the image below to save it to your photos
📤 分享到 LINE／Discord=📤 Share to LINE / Discord
返回修改=Back to edit
全部收合=Collapse all
輔助=Support
手機=phone
儲存並連線=Save & connect
匯出 JSON=Export JSON
匯入 JSON=Import JSON
Socket.IO 函式庫載入失敗=Socket.IO library failed to load
全突襲傷害=All raid damage
凱旋行軍：=Victory March:
3 輪=3 rounds
上傳中=Uploading
下一輪=Next round
下一階=Next stage
下一隻=Next boss
不能打=Not hittable
不能用=Unavailable
不要練=Don't upgrade
全盔甲=All armor
全肉體=All body
全部位=All parts
刀，約= hits, approx.
加成：=Buff:
卡片池=Card pool
多部位=Multi-part
少一組=One set fewer
已上傳=Uploaded
已匯出=Exported
已擊殺=Killed
已設定=Set
已選：=Selected:
忠誠度=Loyalty
戰隊長=Clan leader
拆一半=Half broken
斬殺線=Kill line
本場（=This raid (
檔案裡=In the file
死靈熊=Necrobear
無詛咒=No curse
玩家數=Players
瘋狂等=Void etc.
的禁打= bans
符合「=Matching "
第一隻=First boss
約幾刀=Approx. hits
總傷害=Total dmg
肚手肩=Chest/Hands/Shoulders
計算中=Calculating
詛咒甲=Cursed armor
誤傷率=Miss%
讀取中=Loading
載入中=Loading
輪數）=rounds)
輪流打=Rotate
辨識中=Recognizing
這一場=This raid
進行中=In progress
部位要=parts need
鏡子力=Mirror Force
預估第=Estimated round
預設值=Default
骨架、=skeleton,
點沒點=unlocked or not
一鍵清除=Clear all
下一輪有=Next round has
不用門票=Without tickets
個詛咒甲= cursed armor
儲存圖片=Save image
全部展開=Expand
全部牌組=All decks
全部設為=Set all to
其他肉體=Other body
再拆盔甲=then break armor
分後換王=min until boss change
剩餘次數=Attacks left
剩餘血量=HP left
加成不明=Buff unknown
只升這些=Upgrade only these
場出刀率= raids attack rate
場次加成=Raid buff
士氣 +=Morale +
天體靜態=Celestial Static
存成圖片=Save as image
實際傷害=Actual
實際打了=Actually dealt
寶石研究=Gemstone research
尚未出刀=Not attacked yet
尚未連線=Not connected
已6肉體=Already 6 body
已經打完=Finished
已複製。=Copied.
已還原（=Restored (
平均傷害=Avg dmg
平均次數=Avg hits
平均每刀=Avg per hit
張；現在= ; now
打法順序=Play order
打王進度=Progress
打王階段=Boss phase
技能配點=Skill points
拉入卡片=Drag cards here
推薦卡片=Recommended cards
換王再打=Hit after boss change
換王組數=Sets after boss change
支援傷害=Support damage
攻擊次數=Hits
攻擊紀錄=Attack log
整場要打=Total to deal
時間增益=Time Bonus
最近攻擊=Recent attacks
期望均傷=Expected average
未偵測到=Not detected
標準玩家=Standard player
模擬畫面=Simulation view
每一隻王=Each boss
每輪目標=Target per round
水晶計時=Crystal timer
沒有加成=No bonus
無詛咒甲=No cursed armor
爆發傷害=Burst Dmg
爆裂傷害=Burst Dmg
爆裂機率=Burst chance
爆裂機會=Burst Chance
苦痛傷害=Aff. Dmg
苦痛機率=Affliction chance
苦痛機會=Aff. Chance
狀態變了=State changed
瘋狂開關=Void switch
凱旋開關=March switch
的牌組（=decks (
盤面層別=Board layers
破甲再打=hit after armor breaks
禁打 1=1 banned
禁打 3=3 banned
禁打 4=4 banned
突襲傷害=Raid damage
突襲水晶=Raid crystals
突襲狀態=Raid status
突襲研究=Raid research
突襲等級=Raid level
結束模擬=End simulation
肉體≥6=Body ≥6
肉體傷害=Body damage
肉體再打=body parts, then hit
肉體算）=body parts)
舊的推薦=Old reco
要打的血=HP to deal
詛咒盔甲=Cursed
載入失敗=Load failed
輪打完要= rounds needs
輪打完（= rounds (
返回首頁=Back to home
通用牌組=General decks
連線設定=Connection settings
重新整理=Refresh
重新計算=Recalculate
門票試算=Ticket Calculator
開啟通知=Turn on notifications
預估差異=Estimated diff.
骨架時打=hit at skeletons
點擊傷害=Tap damage
（目前）=(current)
（詛咒甲=(cursed armor
＋不能打=+ not hittable
，打到剩=, down to
，還要拆=, still to break
｜不能打= | Not hittable
｜詛咒甲= | Cursed armor
上傳失敗：=Upload failed:
下一場預告=Next raid preview
伺服器漏收=Server missed
個肉體再打= body parts, then hit
個｜詛咒甲= | Cursed armor
個情境）。= scenarios).
」的玩家有=" players:
　最後更新=　Last updated
最後更新=Last updated
總計=Total
複製名單=Copy list
複製戰報=Copy report
重複=Duplicate
之前=before
之間=between
任意=Any
使用=Use
保留=Keep
傷害=Damage
儲存=Save
兩者=Both
出場=Spawn
刀數=Hits
剩餘=Left
加總=Sum
卡片=Cards
取消=Cancel
另外=Also
只剩=Only
可打=Hittable
可點=Available
合計=Total
均傷=Avg
場次=Raid
失敗=Failed
套用=Apply
實際=Actual
已用=Used
已選=Selected
平均=Average
延後=Deferred
建議=Suggested
應打=Exp.
戰報=Report
打了=dealt
打法=Play
推薦=Reco
換掉=Replace
支援=Support
收尾=Finish
放大=Amplify
更多=More
最佳=Best
最近=Recent
最高=Highest
有甲=Has armor
期望=Expected
梭哈=All-in
模擬=Simulation
次數=Hits
水晶=Crystal
沒卡=No card
沿用=Reused
深淵=Abyss
混合=Mixed
清除=Clear
漏抓=Missed
漏記=Missed
漩渦=Maelstrom
爆裂=Burst
牌組=Decks
玩家=Player
現在=Now
甲肉=Armor+Body
盔甲=Armor
目前=Current
目標=Target
禁打=Banned
突襲=Raid
算完=Done
純肉=Body only
紫球=Void
結果=Result
總傷=Total dmg
肉體=Body
骨架=Skeleton
能打=Hittable
苦痛=Affliction
血量=HP
補漏=Backfill
複製=Copy
計算=Calculate
詛咒=Curse
輪次=Round
這輪=This round
連線=Connect
還剩=Left
部位=Parts
配卡=Deck
重算=Recalc
重試=Retry
鏡子=Mirror
關閉=Close
預估=Estimate
預告=Preview
點擊=Tap
不禁=No ban
頭肚=Head+Chest
頭腳=Head+Legs
頭部=Head
肚子=Chest
四肢=Limbs
雙腳=Both legs
手臂=Arms
腿部=Legs
軀幹=Torso
肩手=Shoulders/Hands
左手=L.Hand
右手=R.Hand
左肩=L.Shoulder
右肩=R.Shoulder
左腳=L.Leg
右腳=R.Leg
頭=Head
肚=Chest
肩=Shoulder
手=Hand
腳=Leg
王=Boss
輪=round
組=set
次=attacks
刀=hits
人=people
場=raids
天=days
個=
的=
有=has
用=use
甲=armor
肉=body
骨=skeleton
禁=ban
詛=curse
總=total
點=tap
差=diff
約=approx.
等=etc.
共=Total
無=None
照=by
漏=missed
起=from
幾=how many
佔=share
`;
    const TEMPLATES = [
        [/^第\s*(\d+)\s*組$/, 'Set $1'],
        [/(\d+)\s*輪打完要\s*([\d,]+)\s*張門票/g, 'Finish in $1 rounds: $2 tickets'],
        [/（增傷\s*([\d.]+)%）/g, ' (+$1% damage)'],
        [/(?:預計|預估)\s*第\s*(\d+)\s*輪\s*打完/g, 'Estimated finish: round $1'],
        [/^第\s*(\d+)\s*輪$/, 'Round $1'],
        [/第\s*(\d+)\s*輪/g, 'round $1'],
        [/第\s*(\d+)\s*組/g, 'set $1'],
        [/第\s*(\d+)\s*隻/g, 'boss #$1'],
        [/剩\s*(\d+)\s*次/g, '$1 left'],
        [/(\d+)\s*輪打完/g, 'finish in $1 rounds'],
        [/^(\d+)\s*輪$/, '$1 rounds'],
        [/照推薦打應打\s*([\d.]+[KMBT]?)，實際\s*(\d+)%/g, 'Following reco: exp. $1, actual $2%'],
        [/應打\s*([\d.]+[KMBT])/g, 'Exp. $1'],
        [/打法\s*(\d+)%/g, 'Play $1%'],
        [/配卡\s*(\d+)%/g, 'Deck $1%'],
        [/部位\s*(\d+)%/g, 'Parts $1%'],
        [/([\d.]+[KMBT]?)\/(\d+)次/g, '$1/$2x'],
        [/(\d+)\s*次・/g, '$1 hits · '],
        [/計算下一場\s*(\d+)%/g, 'Calculating next raid $1%'],
        [/重新計算中\s*(\d+)%/g, 'recalculating $1%'],
        [/計算中\s*(\d+)%/g, 'Calculating $1%'],
        [/排隊中（前面還有\s*(\d+)\s*個）/g, 'Queued ($1 ahead)'],
        [/（(\d+)\s*筆攻擊）/g, '($1)'],
        [/（(\d+)\s*筆）/g, '($1)'],
        [/共\s*(\d+)\s*位玩家（依總傷害排序）/g, '$1 players (sorted by total damage)'],
        [/共\s*(\d+)\s*輪（由左到右照時間排列）/g, '$1 rounds (left to right by time)'],
        [/共\s*(\d+)\s*人/g, '$1 players'],
        [/禁打\s*(\d+)\s*個以上/g, '$1+ banned'],
        [/禁打\s*(\d+)\s*個/g, '$1 banned'],
        [/禁打\s*(\d+)/g, '$1 banned'],
        [/士氣\s*\+(\d+)%/g, 'Morale +$1%'],
        [/顯示更早的場次（(\d+)\s*場）/g, 'Show earlier raids ($1)'],
        [/最近\s*(\d+)\s*場/g, 'last $1 raids'],
        [/(\d+)\s*秒後再算/g, 'recalc in $1s'],
        [/(\d+)\s*分後換王/g, 'boss change in $1 min'],
        [/(\d+)\s*肉體再打/g, 'wait for $1 body parts'],
        [/(\d+)\s*骨架再打/g, 'wait for $1 skeletons'],
        [/(\d+)\s*個肉體/g, '$1 body parts'],
        [/(\d+)\s*個骨架/g, '$1 skeletons'],
        [/(\d+)\s*肉體/g, '$1 body'],
        [/(\d+)\s*骨架/g, '$1 skeletons'],
        [/(\d+)\s*張門票/g, '$1 tickets'],
        [/(\d+)\s*刀/g, '$1 hits'],
        [/(\d+)\s*次/g, '$1 attacks'],
        [/(\d+)\s*輪/g, '$1 rounds'],
        [/(\d+)\s*組/g, '$1 sets'],
        [/(\d+)\s*人/g, '$1 people'],
        [/(\d+)\s*場/g, '$1 raids'],
        [/(\d+)\s*個/g, '$1'],
        [/(\d+)\s*張/g, '$1 cards'],
        [/(\d+)\s*筆/g, '$1 records'],
        [/(\d+)\s*天/g, '$1 days'],
        [/(\d+)\s*分鐘/g, '$1 min'],
        [/(\d+)\s*秒/g, '$1s'],
        [/(\d+)\s*小時/g, '$1 h']
    ];
    const SHORT = [
        [/^甲肉$/, 'Arm+Body'], [/^詛咒甲$/, 'Cursed'], [/^全部位$/, 'All'], [/^肚手肩$/, 'Chest/Arms'], [/^頭肚$/, 'Head+Chest'],
        [/^(瘋狂無效|防空高砲|帶刺的晨星)\s*[丨｜・]\s*(\d+)\s*肉體（(.+)破甲）$/, (m, c, n, p) => ({ '瘋狂無效': 'Void', '防空高砲': 'Flak', '帶刺的晨星': 'Morningstar' })[c] + ' · ' + n + ' body (' + tr(p) + ' breaks)'],
        [/^瘋狂無效\s*[丨｜・]\s*(\d+)\s*肉體再打$/, 'Void · at $1 body'], [/^凱旋行軍\s*[丨｜・]\s*(\d+)\s*骨架再打$/, 'March · at $1 skel.'],
        [/^防空高砲\s*[丨｜・]\s*(\d+)\s*(個)?肉體再打$/, 'Flak · at $1 body'], [/^帶刺的晨星\s*[丨｜・]\s*(\d+)\s*肉體再打盔甲$/, 'Morningstar · armor at $1 body'],
        // 詛咒那一條（王卡片下方紫色橫條）：跟中文一樣一行
        [/^詛咒：每個詛咒甲\s*(\S+)\s*([−+-]\d+%)(?:\s*目前\s*(\d+)\s*個詛咒甲\s*→\s*([−+-]?\d+%))?$/, (m, l, p, n, t) => 'Curse: ' + ({ '肉體傷害': 'Body dmg', '爆發傷害': 'Burst dmg', '爆裂傷害': 'Burst dmg', '苦痛傷害': 'Aff. dmg' }[l] || tr(l)) + ' ' + p + ' each' + (n ? ' · ' + n + ' now → ' + t : '')],
        [/^進行中$/, 'Live'], [/^目前$/, 'Now'], [/^禁打\s*(\d+)$/, 'Ban $1'],
        [/^帶刺的晨星\s*[丨｜・]\s*現在打$/, 'Morningstar · now'], [/^瘋狂無效\s*[丨｜・]\s*現在打$/, 'Void · now'],
        [/^(.+?)剩血最多（([^，]+)，其他部位平均\s*([^）]+)）：集中用單體牌組打(.*)$/, (m, a, b, c) => tr(a) + ' has the most HP (' + b + '; other parts avg ' + c + '): focus it with single-part decks'],
        [/^顯示全部\s*(\d+)\s*人$/, 'Show all $1'], [/^(\d+)%\s*的刀會帶$/, 'in $1% of attacks'], [/^水晶\s*(\d+)→(\d+)$/, 'Crystal $1→$2'], [/^水晶\s*(\d+)→(\d+)（(\d) 張一起升）$/, 'Crystal $1→$2 ($3 cards together)'], [/^整體\s*(\+[\d.]+%)$/, 'Total $1'], [/^約差\s*([\d,]+)\s*張$/, '~$1 more cards'], [/^(爆裂|苦痛|支援)（6＋(\d)）$/, (m, c, n) => ({ '爆裂': 'Burst', '苦痛': 'Affliction', '支援': 'Support' })[c] + ' (6+' + n + ')'],
        [/^7天(▼?)$/, '7d$1'], [/^綜合$/, 'Overall'], [/^爆裂場$/, 'Burst'], [/^苦痛場$/, 'Affl.'], [/^支援場$/, 'Support'], [/^時間場$/, 'Time'], [/^最常用的卡$/, 'Most used cards'], [/^收合$/, 'Collapse'], [/^個人$/, 'Player'], [/^靈魂(▼?)$/, 'Souls$1'], [/^死靈熊(▼?)$/, 'Necro$1'],
        [/^(\d+)\s*點$/, '$1 pts'], [/^(\d+)\s*點沒點$/, '$1 unspent'], [/^（公會 (\d+)）$/, ' (guild $1)'], [/^近 30 天共升了 (\d+) 級$/, '+$1 levels in the last 30 days'],
        [/^均傷＝近 3 場比最早 3 場｜公會 (\S+)｜綠＝超前　紅＝落後$/, 'Avg = last 3 raids vs first 3 | guild $1 | green = ahead, red = behind'],
        [/^官方資料，(.*) 更新（每 12 小時）$/, 'Official data, updated $1 (every 12 h)'], [/^用\s*(\d+)\s*核（裝置回報\s*(\S+)\s*核）$/, 'Using $1 cores (device reports $2)'],
        [/^另外 (\d+) 刀剩下的卡太弱（不到平常每刀 (\S+) 的 (\d+%)），已保留完整推薦，請留意低傷害組$/, '$1 more hits only have weak cards left (under $3 of your usual $2 per hit); watch for the low-damage decks'],
        [/^攻擊紀錄合計 (\S+)，其中 (\S+) 打超過（破甲那刀打超過盔甲、最後一刀打超過斬殺線），王沒有扣到，不算進進度$/, 'Attack log total $1; $2 was overkill (past armor or the kill line) and is not counted as progress'],
        [/^下一隻\s*(.+?)丨約\s*(\d+)\s*分後換王(?:・(.+))?$/, (m, n, t, w) => 'Next: ' + n + ' · ~' + t + ' min' + (w ? ' · ' + tr(w) : '')], [/^下一隻\s*(.+?)丨換王再打(?:・(.+))?$/, (m, n, w) => 'Next: ' + n + (w ? ' · ' + tr(w) : '')],
        [/^💧\s*盔甲全破，建議集火：?$/, '💧 Armor all broken, focus on:'],
        [/^帶刺的晨星\s*[丨｜・]\s*(.+)破甲再打$/, (m, p) => 'Morningstar · after ' + tr(p) + ' breaks']
    ];
    const PUNCT = { '，': ', ', '、': ', ', '：': ': ', '；': '; ', '。': '. ', '（': ' (', '）': ') ', '｜': ' | ', '丨': ' | ', '「': '"', '」': '"', '＋': '+', '＝': '=', '／': '/', '？': '?', '！': '!', '・': ' · ', '～': '~', '　': ' ', '《': '《', '》': '》' };

    let dict = null, phraseRe = null;
    function build() {
        if (dict) return;
        dict = new Map();
        PHRASES.split('\n').forEach(line => { const i = line.indexOf('='); if (i > 0) dict.set(line.slice(0, i), line.slice(i + 1)); });
        const zh = (typeof RAID_CARD_NAME_ZH !== 'undefined' && RAID_CARD_NAME_ZH) || {};
        Object.entries(zh).forEach(([id, z]) => { if (CARD_EN[id] && z) dict.set(z, CARD_EN[id]); });
        Object.entries(CARD_ZH_ALIAS).forEach(([z, id]) => { if (CARD_EN[id] && !dict.has(z)) dict.set(z, CARD_EN[id]); });
        const keys = [...dict.keys()].filter(Boolean).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        phraseRe = new RegExp(keys.join('|'), 'g');
    }
    const CJK = /[㐀-鿿]/;
    let names = [], namesAt = 0;
    function playerNames() {
        if (Date.now() - namesAt < 30000) return names;
        const s = new Set();
        try { (window.raidLogLastRanked || (typeof raidLogLastRanked !== 'undefined' ? raidLogLastRanked : []) || []).forEach(r => { if (r && r.player) s.add(r.player); }); } catch (e) {}
        try { if (typeof raidClanData !== 'undefined' && raidClanData && raidClanData.byCode) raidClanData.byCode.forEach(v => { if (v && v.raw && v.raw.name) s.add(v.raw.name); }); } catch (e) {}
        try { if (typeof serverAttackLogCache !== 'undefined' && Array.isArray(serverAttackLogCache)) serverAttackLogCache.forEach(a => { if (a && a.player) s.add(a.player); }); } catch (e) {}
        const short = [...s].map(n => n.replace(/^《[^》]*》\s*\.?/, '')).filter(n => n && CJK.test(n));
        const nn = [...new Set([...s, ...short])].filter(n => CJK.test(n)).sort((a, b) => b.length - a.length);
        if (nn.length !== names.length) cache.clear();   // 名字清單變了（剛載入）：之前翻過的可能把名字當成一般字翻了，重來
        names = nn; namesAt = nn.length ? Date.now() : 0; return names;
    }
    const cache = new Map();
    function tr(s) {
        if (!s || !CJK.test(s)) return s;
        if (cache.has(s)) return cache.get(s);
        build();
        const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0];
        let x = s.trim();
        // 窄的格子（標籤、保留組標題）：整格剛好是這些字才換成短寫
        for (const [re, rep] of SHORT) { if (re.test(x)) { const r = lead + x.replace(re, typeof rep === 'function' ? rep : rep) + tail; cache.set(s, r); return r; } }
        if (dict.has(x)) { const r = lead + dict.get(x) + tail; cache.set(s, r); return r; }
        // 玩家名字先換成記號（不翻）
        const kept = [];
        playerNames().forEach(n => { if (x.includes(n)) x = x.split(n).join('\uE000' + (kept.push(n) - 1) + '\uE001'); });
        TEMPLATES.forEach(([re, rep]) => { x = x.replace(re, rep); });
        x = x.replace(phraseRe, m => ' ' + dict.get(m) + ' ');
        x = x.replace(/[，、：；。（）｜丨「」＋＝／？！・～　]/g, c => PUNCT[c]);
        x = x.replace(/[ ]{2,}/g, ' ').replace(/ +([,.:;)!?%|·])/g, (m, c) => (c === '|' || c === '·' ? ' ' + c : c)).replace(/\( +/g, '(').replace(/ +\)/g, ')').replace(/^ +| +$/g, '');
        x = x.replace(/\uE000(\d+)\uE001/g, (m, i) => kept[+i]);
        const r = lead + x + tail; if (cache.size > 20000) cache.clear(); cache.set(s, r); return r;
    }

    // 翻譯範圍：突襲頁＋浮在上面的視窗（其他頁面不動）
    function inScope(node) {
        const el = node.nodeType === 1 ? node : node.parentElement; if (!el) return false;
        if (el.closest('script,style,[data-no-tr]') || (node.nodeType === 3 && el.closest('textarea'))) return false;
        const v = el.closest('.view'); if (v) return v.id === 'view-raidstatus';
        return typeof currentView === 'undefined' || currentView === 'raidStatus';
    }
    const origText = new WeakMap(), ATTRS = ['title', 'placeholder', 'aria-label'];
    /* 卡片圖上的小標籤（疊在卡片圖底部，寬度只有一張卡）：用縮寫。
       部位：Hd 頭、Ch 肚、Sh 肩、Hn 手、Lg 腳（只有一個部位就寫完整），層別：Armor、Body */
    const BADGE_PART = { '頭': ['Hd', 'Head'], '肚': ['Ch', 'Chest'], '肩': ['Sh', 'Shldr'], '手': ['Hn', 'Hand'], '腳': ['Lg', 'Leg'] };
    const BADGE_FIX = { '左肩': 'L.Sh', '右肩': 'R.Sh', '左手': 'L.Hn', '右手': 'R.Hn', '左腳': 'L.Lg', '右腳': 'R.Lg', '頭部': 'Head', '肚子': 'Chest', '盔甲': 'Armor', '肉體': 'Body', '詛咒甲': 'Curse', '四肢': 'Limbs', '肉體≥6': 'B≥6', '骨架≥6': 'S≥6', '頭肚觸發': 'Hd/Ch', '甲肉': 'A+B', '全部位': 'All', '肚手肩': 'Ch+Arm', '手肩': 'Arms', '頭肚': 'Hd+Ch', '頭腳': 'Hd+Lg' };
    function badgeTr(x) {
        x = x.trim(); if (BADGE_FIX[x]) return BADGE_FIX[x];
        const cs = [...x]; if (cs.length && cs.every(c => BADGE_PART[c])) return cs.length === 1 ? BADGE_PART[cs[0]][1] : cs.map(c => BADGE_PART[c][0]).join('+');
        return null;
    }
    /* 王的部位格子（寬度跟中文一樣，不能被英文撐開）：部位、狀態用短寫 */
    const GRID_FIX = { '頭部': 'Head', '頭': 'Head', '肚子': 'Chest', '肚': 'Chest', '左肩': 'L.Sh', '右肩': 'R.Sh', '左手': 'L.Hand', '右手': 'R.Hand', '左腳': 'L.Leg', '右腳': 'R.Leg',
        '🦴 骨架（無法攻擊）': '🦴 Skeleton', '骨架（無法攻擊）': 'Skeleton', '骨架': 'Skeleton', '詛咒甲': 'Cursed', '詛咒盔甲': 'Cursed', '盔甲': 'Armor', '肉體': 'Body', '禁打': 'Banned' };
    const inGrid = (n) => { const el = n.parentElement; return !!(el && el.closest('#raid-parts-grid')); };
    /* 層別小標籤（最近攻擊那排）：跟遊戲一樣用 AP（盔甲）、HP（肉體） */
    const LAYER_FIX = { '盔甲': 'AP', '肉體': 'HP', '甲肉': 'AP+HP', '詛咒甲': 'Curse', '詛咒盔甲': 'Curse', '骨架': 'Skel' };
    function ctxTr(n, o) {
        const el = n.parentElement; if (!el) return null; const x = o.trim(); let m;
        if (x === '總計 / 平均') return 'Total / Avg';   // 在名字那一欄，但不是玩家
        // 玩家名字的位置一律不翻（排行榜、最近攻擊、表格第一欄的名字）
        if (el.closest('.rl-name, .raid-recent-name, [data-player-name], td[style*="position:sticky"]') || (el.closest('.raid-report-table') && el.closest('td') && !el.closest('td').previousElementSibling)) return o;
        if (playerNames().includes(x) || playerNames().includes(x.replace(/^\d+\.\s*/, ''))) return o;
        if ((x === '支援' || x === '輔助') && el.closest('.raid-log-card-tap')) return 'Supp';
        // 王卡片下面「下一隻 ○○｜詛 頭、雙肩…／禁 …」：跟中文一樣兩行，部位用縮寫
        if (el.closest('#raid-next-boss')) {
            if (x === '下一隻') return 'Next'; if (/^｜\s*詛$/.test(x)) return ' | Curse '; if (x === '禁') return 'Ban'; if (x === '不禁' || x === '無') return 'None';
            const PS = { '頭': 'Hd', '肚': 'Ch', '雙肩': 'Sh×2', '左肩': 'L.Sh', '右肩': 'R.Sh', '雙手': 'Hn×2', '左手': 'L.Hn', '右手': 'R.Hn', '雙腳': 'Lg×2', '左腳': 'L.Lg', '右腳': 'R.Lg' };
            const PL = { '頭': 'Head', '肚': 'Chest', '雙肩': 'Shoulders', '雙手': 'Hands', '雙腳': 'Legs' };
            const its = x.split('、'); if (its.every(i => PS[i])) return its.length === 1 && PL[its[0]] ? PL[its[0]] : its.map(i => PS[i]).join(', ');
        }
        if (el.closest('#raid-parts-grid')) return GRID_FIX[x] != null ? GRID_FIX[x] : null;
        if (el.closest('.raid-layer-badge')) return LAYER_FIX[x] != null ? LAYER_FIX[x] : null;
        if (el.closest('.raid-recent-part')) return badgeTr(x);
        if ((m = /^第\s*(\d+)\s*輪$/.exec(x)) && el.closest('table')) return 'R' + m[1];
        if ((m = /^(\d+)\s*輪$/.exec(x)) && el.closest('button')) return m[1] + 'R';
        if (x === '輪' && el.closest('table')) return 'Rd';
        return null;
    }
    const isBadge = (n) => { const el = n.parentElement; return !!(el && el.style && el.style.position === 'absolute' && n.nodeValue.trim().length <= 6); };
    const lastSet = new WeakMap();
    function doText(n) {
        if (!CJK.test(n.nodeValue) || lastSet.get(n) === n.nodeValue || !inScope(n)) return;
        const o = n.nodeValue, g0 = ctxTr(n, o), g = g0 == null || g0 === o ? g0 : o.match(/^\s*/)[0] + g0 + o.match(/\s*$/)[0], b = g == null && isBadge(n) ? badgeTr(o) : null, t = g != null ? g : b != null ? b : tr(o);
        if (t !== o) { origText.set(n, o); lastSet.set(n, t); n.nodeValue = t; if (b != null && n.parentElement) { const st = n.parentElement.style; st.letterSpacing = '-0.03em'; st.setProperty('white-space', 'nowrap', 'important'); st.fontSize = (t.length <= 4 ? 11 : t.length <= 5 ? 10 : 9) + 'px'; } }
    }
    function doAttrs(el) {
        ATTRS.forEach(a => { const v = el.getAttribute && el.getAttribute(a); if (v && CJK.test(v) && inScope(el)) { if (!el.hasAttribute('data-zh-' + a)) el.setAttribute('data-zh-' + a, v); const t = tr(v); if (t !== v) el.setAttribute(a, t); } });
    }
    function walk(root) {
        if (!root) return;
        if (root.nodeType === 3) return doText(root);
        if (root.nodeType !== 1) return;
        doAttrs(root);
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        let n; while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
    }
    let obs = null, busy = false;
    function start() {
        walk(document.body);
        if (obs) return;
        obs = new MutationObserver(ms => { if (busy) return; busy = true; try { ms.forEach(m => {
            if (m.type === 'characterData') doText(m.target);
            else if (m.type === 'attributes') doAttrs(m.target);
            else m.addedNodes.forEach(walk); }); } finally { busy = false; } });
        obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }
    function stop() {
        if (obs) { obs.disconnect(); obs = null; }
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
        while ((n = w.nextNode())) { const o = origText.get(n); if (o != null) n.nodeValue = o; }
        ATTRS.forEach(a => document.querySelectorAll('[data-zh-' + a + ']').forEach(el => { el.setAttribute(a, el.getAttribute('data-zh-' + a)); el.removeAttribute('data-zh-' + a); }));
    }
    function syncBtn() { document.querySelectorAll('.raid-lang-btn').forEach(b => { b.textContent = lang === 'en' ? '中文' : 'EN'; b.title = lang === 'en' ? '切換成中文' : 'Switch to English'; }); if (typeof renderAppNav === 'function') try { renderAppNav(); } catch (e) {} }
    window.raidLangToggle = function () {
        lang = lang === 'en' ? 'zh' : 'en';
        try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
        document.documentElement.lang = lang === 'en' ? 'en' : 'zh-TW';
        document.documentElement.classList.toggle('raid-en', lang === 'en');
        if (lang === 'en') start(); else stop();
        syncBtn();
    };
    window.raidLangTr = tr;   // 除錯用
    window.raidLangIsEn = () => lang === 'en';
    function init() { syncBtn(); document.documentElement.classList.toggle('raid-en', lang === 'en'); if (lang === 'en') start(); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
