# Fun Chat Naya Server — Deploy Guide (Hindi, 1-1 step)

Ye Fun Chat ka naya halka server hai. Purana server app se hata diya gaya hai.
Login sirf **Google + Gmail** hai.

## Sach wali baat pehle

1. Server code taiyaar hai aur test pass hai, lekin **abhi live deploy nahi hua hai**.
2. Deploy hone tak app login nahi karegi, saaf error dikhayegi. Nakli login nahi hai.
3. Free plan par server so jata hai, pehli baar khulne me lagbhag 1 minute lag sakta hai.
4. Data abhi ek file me rehta hai. Free plan par file kabhi saaf ho sakti hai,
   isliye asli user aane se pehle database lagana padega. Ye agla step hai.
5. Gmail login ke liye apna domain lagega (neeche step hai). Tab tak Google login chalega.
6. Koi key/password chat me mat bhejo. Saari key sirf server settings me apne hath se dalo.

## Deploy — 1,1 karke

1. GitHub par naya repository banao, naam `fun-chat-server` rakho.
2. Is folder ki saari file us repository me upload karo, fir Commit karo.
3. Render website kholo, login karo.
4. New dabao, fir Web Service chuno.
5. Apna `fun-chat-server` repository chuno.
6. Name me `fun-chat-server` likho. Yahi naam app me dala hai,
   isliye address `https://fun-chat-server.onrender.com` banega.
   Agar ye naam kisi aur ka nikle, to jo address mile wo bata dena,
   app me sirf ek line badalni hai.
7. Plan me Free chuno.
8. Build Command khali chhodo ya `echo ok` likho.
9. Start Command me ye likho:

```
node server.js
```

10. Environment me ye dalo, 1,1 karke:
    - `NODE_ENV` = `production`
    - `JWT_SECRET` = koi lambi gupt line jo sirf tum jante ho
    - `ADMIN_KEY` = Admin panel ki key, sirf tum jante ho
    - `GOOGLE_WEB_CLIENT_ID` = Firebase wala Web client ID
11. Deploy dabao aur khatm hone ka intezaar karo.
12. Browser me `https://fun-chat-server.onrender.com/health` kholo.
    `ok: true` dikhe to server live hai.
13. Fir app chalao, Google login karke dekho.

## Gmail login ke liye (baad me)

1. Apna domain lo (ye paisa lagega, pehle poochh kar lena).
2. Brevo me domain jodo, DKIM/DMARC wali setting karo.
3. Render Environment me `BREVO_API_KEY` aur `EMAIL_FROM`
   (apne domain wala email) dalo.
4. Fir Gmail par login code jayega.

## Frame / Chat Bubble photo ke liye (baad me)

1. Photo storage par upload karo (folder naam same rakho).
2. Render Environment me `ASSET_BASE_URL` me storage ka address dalo.
3. Admin panel se jo item Published karoge, sirf wahi app me dikhega.
