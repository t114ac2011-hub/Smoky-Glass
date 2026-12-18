# Smoky Glass 智慧吸菸室

原本的 Smoky Glass 網站，加上「掃臉登記 → 心情測驗 → 煙霧玻璃」互動流程。

## 使用流程

1. **年齡確認**：按「是」才會進入下一步（同一個分頁只要確認一次）。
2. **掃臉登記**（`#face`）
   - 勾選同意後按「開始掃臉」，對著鏡頭約 2 秒。
   - 認得你 → 顯示「歡迎回來」；第一次來 → 輸入名字存檔。
   - 也可以按「不掃臉，直接輸入名字」。
   - 臉部資料只會以 128 個數字的形式存在**這台電腦的瀏覽器**（localStorage），不會上傳。
   - 「已登記成員」可以刪除單人或全部資料。
3. **心情測驗**（`#quiz`）：5 題，再加上掃臉時偵測到的表情，算出心情類型，接著生成 AI 粒子配方並即時預覽。
4. **煙霧玻璃**（`#glass`）：原本實驗室的所有功能都在，例如 Arduino、鏡頭追蹤、自動演出、全螢幕。
   - 粒子效果和顏色改由心情配方決定。**每一次重新開始噴煙，都會生成新的粒子。**
   - 凝結在玻璃上的粒子會停留比較久。「粒子暫留」滑桿可以拉到 3 倍。

5. **設定**（`#settings`，右上角選單 →「設定」）
   - **基本資料**：可以修改名字、年齡、菸齡、每支時長。年齡未滿 20 歲無法儲存。
   - **密碼**：要先掃臉登記才能設定。設定後，在「登入」頁輸入「帳號名稱＝登記的名字」加上密碼就能登入，不用掃臉。
     密碼會用 PBKDF2 加密後才存進這台裝置。不過這是純前端的展示，沒有伺服器端驗證。
   - **吸菸頻率**：可以修改近一週每天的支數，也可以關閉「進入煙霧玻璃頁自動 +1」。
   - **菸品紀錄**：可以新增、修改、刪除紀錄，最多 10 筆，也可以一鍵清空。
   - 已登記成員的設定會存在這台裝置，下次掃臉或登入時會自動帶入，跨日時「今天」會自動歸零。
     沒有登記的訪客，設定只會保留到關閉分頁為止。

右上角選單裡也有「掃臉登記／心情測驗／煙霧玻璃」三個連結。頁首的「註冊」已改成掃臉登記。

## 開啟方式

掃臉需要載入 `models/` 資料夾裡的 AI 模型，所以**不能直接雙擊 index.html 開啟**，要用下面其中一種方式：

- **GitHub Pages**：把整個資料夾推上 repo 即可，網址是 https 開頭，鏡頭可以正常使用。
- **本機**：在資料夾裡執行 `python -m http.server 8000`，再打開 http://localhost:8000 。

## 鏡頭追蹤（camera/camara.py，選用）

```
cd camera
python -m venv venv
venv\Scripts\pip install -r requirements.txt
venv\Scripts\python camara.py          # 預設鏡頭 0
venv\Scripts\python camara.py 1        # 指定鏡頭編號
venv\Scripts\python camara.py --list   # 列出可用鏡頭
```

基於安全考量，`camara.py` 只接受來自 GitHub Pages（t114ac2011-hub.github.io）和本機（localhost／127.0.0.1）網頁的連線。如果換了網址，請把新網址加進 `camara.py` 最上面的 `ALLOWED_ORIGINS`。

在煙霧玻璃頁按「連接鏡頭追蹤」，`camara.py` 才會開啟鏡頭；網頁斷線約 3 秒後會自動釋放鏡頭。這樣它就不會跟瀏覽器的掃臉頁搶同一支鏡頭。

## Arduino

用桌面版 Chrome 或 Edge，在煙霧玻璃頁按「連接 Arduino」。每行送出 `v` 或 `x,y,v`。

## 檔案

| 檔案 | 說明 |
|---|---|
| index.html / SmokyGlass.css / script.js | 原網站（只做了串接用的小修改） |
| lab.css | 掃臉、測驗、煙霧玻璃三頁的樣式 |
| face.js | 掃臉登記 |
| mood.js | 心情測驗題目、心情 → 粒子配方 |
| particles.js | 粒子繪製（13 種） |
| quiz.js | 測驗流程與預覽 |
| glass.js | 煙霧玻璃實驗室 |
| settings.js | 設定頁 |
| vendor/face-api.js、models/ | 臉部辨識（@vladmandic/face-api 1.7.15，MIT 授權） |
| camera/ | 鏡頭追蹤 Python 程式 |

> `venv` 資料夾請不要放進 repo（太大，而且換一台電腦就不能用），改用 `camera/requirements.txt` 重新安裝。
