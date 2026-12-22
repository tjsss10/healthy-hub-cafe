<p align="center">
  <img src="assets/brand/logo.png" width="120" alt="The Healthy Hub Cafe logo">
</p>

<h1 align="center">The Healthy Hub Cafe</h1>
<p align="center"><b>A QR menu and ordering app for a real gym cafe in Pune.</b><br>Say the number. We'll do the rest.</p>

<p align="center">
  <img alt="Type" src="https://img.shields.io/badge/real%20client%20project-2E6B3B?style=for-the-badge">
  <img alt="Client" src="https://img.shields.io/badge/client-The%20Healthy%20Hub%20Cafe-B4532A?style=for-the-badge">
  <img alt="Stack" src="https://img.shields.io/badge/stack-HTML%20%C2%B7%20CSS%20%C2%B7%20JS-1D4A2D?style=for-the-badge">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-installable-0F1F15?style=for-the-badge">
</p>

<p align="center"><a href="https://healthy-hub-cafe.vercel.app"><img alt="Open the live app" src="https://img.shields.io/badge/%E2%96%B6%20Open%20the%20live%20app-healthy--hub--cafe.vercel.app-1D4A2D?style=for-the-badge"></a></p>

<p align="center"><img src="docs/banner.jpg" alt="The Healthy Hub Cafe app" width="100%"></p>

---

## The problem

The Healthy Hub Cafe sits inside three gyms in Pune (Velox Fitness, Gym World Fitness and Rockfold Fitness). Its menu was a printed sheet. Members couldn't see macros, the counter got busy right after workouts, and custom orders were easy to get wrong.

## The solution

A phone app that opens from a QR code on the table. No install, no login.

- **Every dish has a number.** The customer says "Number 14" at the counter, and the chef matches it against a printed **Kitchen Code Board**. Orders are fast and nothing gets lost in translation.
- **Build your own plate.** Choose a protein, portion, cooking style, carbs and sides. Calories, protein, carbs and fat update live, calculated from **raw ingredient weights**, which is how the kitchen weighs food.
- **Order ahead from the gym floor.** Pick "ready in 20 min", pay by UPI, and the order reaches the kitchen on WhatsApp with your name, branch, pickup time and payment reference. The plate is ready when the workout ends.

<p align="center"><img src="docs/screens.jpg" alt="App screens" width="100%"></p>

## Features

| | |
|---|---|
| **Numbered menu** | 25 dishes with prices, photos and macros, plus add-on codes A1–A10 (for example "14 with A1") |
| **Build your own plate** | Chicken, paneer, soya or tofu · 7 cooking styles · rice by uncooked weight, dosa or bread · sides · special requests |
| **Raw-weight macros** | USDA FoodData Central and IFCT 2017 reference values, plus the cafe's 3 g of oil per dish |
| **Order ahead** | Name, branch, pickup, dine-in or home delivery (address, landmark, map pin), and a "ready in" time, sent to the kitchen as a formatted WhatsApp message |
| **Daily budget** | Works out each customer's calories, protein, carbs, fat and food money for the day, and shows how much each plate uses |
| **Pay first (UPI)** | A themed UPI QR with the exact amount, one-tap pay in GPay/PhonePe/Paytm, then the order is placed with the UPI transaction ID for the cafe to check |
| **Counter screen** | Shows the order number in huge type for the chef, and keeps the phone screen awake |
| **Plate planner** | Ranks plates for building muscle, losing fat or staying fit, by diet and budget, plus protein per ₹100 |
| **Monthly pass** | Veg and non-veg meal passes, with a meal tracker kept on the customer's phone |
| **Design** | Clean cream and forest-green UI with an optional dark mode, round-plate menu cards, spring animations, sounds generated in the browser and haptics |
| **PWA** | Can be installed from the browser and works offline through a service worker |

## Kitchen Code Board

A printable A3 poster for the kitchen, at `/kitchen`. It lists every number, what goes on the plate, what to ask the customer (dressing or rice), the add-on codes, and how to read a custom-plate screen.

<p align="center"><img src="docs/kitchen-board.jpg" alt="Kitchen Code Board" width="85%"></p>

## Tech

- Plain **HTML, CSS and JavaScript**, with no framework and no build step. It loads fast on gym Wi-Fi.
- Menu data lives in [`js/data.js`](js/data.js), so the cafe can change prices or dishes in one file.
- UI sounds are generated with the **Web Audio API**, so there are no audio files to download.
- Typeface: **DM Sans**. Colours follow the cafe's own green and terracotta branding, matching the printed menu and table QR cards.
- Dish photos are the cafe's own, sharpened with **Real-ESRGAN**.
- Deployed on **Vercel**.

```
├── index.html        app shell
├── kitchen.html      printable Kitchen Code Board
├── css/styles.css    design system, light (default) and dark
├── js/data.js        menu, add-ons, plans, custom-plate nutrition
├── js/app.js         UI, tray, builder, ordering, planner
├── js/sound.js       Web Audio sound kit
└── sw.js             offline caching
```

## Run locally

```bash
git clone https://github.com/tjsss10/healthy-hub-cafe.git
cd healthy-hub-cafe
python -m http.server 8000   # then open http://localhost:8000
```

---

<p align="center">
  Designed &amp; developed by <b>Tejas Gavhane</b><br>
  <a href="https://www.instagram.com/tejasgavhane_/">Instagram</a> · <a href="https://github.com/tjsss10">GitHub</a>
</p>
<p align="center"><sub>Menu content, photos and branding belong to The Healthy Hub Cafe.</sub></p>
