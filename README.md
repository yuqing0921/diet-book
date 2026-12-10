# 飲食紀錄

記錄每天的飲食熱量、喝水量和飲料的糖。純前端的 PWA，做法跟 Money Book 相同：放在 GitHub Pages，資料存在瀏覽器的 localStorage，可以同步到自己的 Google 試算表，加到 iPhone 主畫面後離線也能用。

## 功能

- 個人資料：身高、體重，自動算 BMI（過輕／正常／過重／肥胖）和每日建議水量（體重 × 每公斤 ml，預設 30）
- 飲食：餐別、品項、份數、熱量。內建常見食物的估算熱量，清單沒有的自己填
- 喝水與飲料：水一鍵 +250／+500／+700；飲料記容量、糖、熱量，無糖的可以算進水分
- 每天的總結：熱量、水分是否達標、飲料的糖是否超標（預設上限 50 g）
- Google 試算表同步：自動建立「飲食紀錄 App 資料」，分頁有每日總結、飲食紀錄、飲水紀錄、個人資料、設定

## 放上 GitHub Pages

1. 在 GitHub 建一個新的公開 repo，例如 `diet-book`
2. 把這個資料夾的所有檔案 push 上去
3. repo 的 Settings → Pages → Source 選 `Deploy from a branch`，分支選 `main`、資料夾選 `/ (root)`
4. 網址會是 `https://<帳號>.github.io/diet-book/`，用 iPhone Safari 開啟後「加入主畫面」

## Google 登入

`js/config.js` 用的是 Money Book 那組用戶端 ID。用戶端 ID 登記的是網域，所以放在同一個帳號的 GitHub Pages（`https://yuqing0921.github.io`）底下不用另外設定。放到別的網域時，要到 Google Cloud Console 把新網域加進「已授權的 JavaScript 來源」。

## 發新版

要改三個地方，然後 push：

1. `js/version.js` 的 `APP_VERSION`
2. `index.html` 裡所有的 `?v=`（樣式、import map、進入點）
3. `sw.js` 的 `VERSION`

App 在背景抓齊新版後，畫面上方會出現「新版已經準備好」，點一下就換版。

## 檔案

```
index.html            畫面
css/app.css           樣式
js/app.js             畫面與操作
js/store.js           資料（localStorage）與統計
js/gsync.js           Google 登入、試算表同步與還原
js/foods.js           內建的食物熱量、飲料糖量估算值
js/stores.js          店家與各店商品（新增頁的兩層選單）
js/config.js          Google 用戶端 ID
js/version.js         版本號
sw.js                 離線快取
manifest.webmanifest  加到主畫面用的設定
```

## 注意

- 資料存在瀏覽器的 localStorage，清除瀏覽器資料會一起刪掉。請開啟 Google 試算表同步
- localStorage 的空間是同一個網域共用的（跟 Money Book 一起算，通常約 5MB）
- 內建的熱量和糖量是估算值，實際依店家和份量會有差
