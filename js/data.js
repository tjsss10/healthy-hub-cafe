/* The Healthy Hub Cafe — menu data
   Source: official cafe menu (Nov 2026). Prices in INR. Macros are approximate.
   Every dish has a permanent number. Customers say the number; the kitchen
   matches it against the printed Kitchen Code poster (kitchen.html). */

window.HH = (() => {
  const F = 'assets/food/';

  const categories = [
    { id: 'all',      label: 'All',        icon: 'grid' },
    { id: 'paneer',   label: 'Paneer',     icon: 'cube' },
    { id: 'chicken',  label: 'Chicken',    icon: 'flame' },
    { id: 'soya',     label: 'Soya',       icon: 'leaf' },
    { id: 'salads',   label: 'Salads',     icon: 'bowl' },
    { id: 'drinks',   label: 'Sips & Bites', icon: 'cup' },
  ];

  const DRESSINGS = ['Tikka', 'Cajun Grill', 'Peri Peri', 'Barbeque'];
  const RICE = ['Masala Rice', 'Plain Rice'];

  // n = kitchen number, code = name customers say
  const meals = [
    // ---------- PANEER SPECIALS ----------
    { n: 1,  dish: 'Paneer Salad', cat: 'paneer', veg: true, price: 189,
      kcal: 430, p: 36, c: 20, f: 26, img: F + 'paneer-bowl.webp',
      desc: 'Grilled paneer over crisp lettuce and cabbage with a healthy dressing.',
      build: ['Grilled paneer 200 g', 'Fresh lettuce', 'Cabbage', 'Dressing of choice'],
      choose: { label: 'Dressing', options: DRESSINGS }, tags: ['Low carb'] },
    { n: 2,  dish: 'Paneer Meal', cat: 'paneer', veg: true, price: 220,
      kcal: 581, p: 36, c: 53, f: 32, img: F + 'paneer-meal.webp',
      desc: 'The complete vegetarian plate — paneer, sautéed veggies, salad and rice.',
      build: ['Paneer 200 g', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      choose: { label: 'Dressing', options: DRESSINGS }, rice: true, tags: ['Balanced'] },
    { n: 3,  dish: 'Paneer Gravy Meal', cat: 'paneer', veg: true, price: 230,
      kcal: 665, p: 30, c: 72, f: 25, img: F + 'paneer-gravy.webp',
      desc: 'Paneer in a slow-cooked home-style gravy with rice, veggies and salad.',
      build: ['Paneer 150 g in gravy', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      rice: true, tags: ['Bulking'] },
    { n: 4,  dish: 'Paneer Bhurji with Rice', cat: 'paneer', veg: true, price: 120,
      kcal: 355, p: 18, c: 33, f: 25, img: F + 'paneer-bhurji-rice.webp',
      desc: 'Crumbled paneer tossed with onion, tomato and mixed spices, with rice.',
      build: ['Paneer 100 g', 'Rice 100 g', 'Onion & tomato', 'Mixed spices'], tags: ['Light'] },
    { n: 5,  dish: 'Paneer Bhurji with Dosa', cat: 'paneer', veg: true, price: 130,
      kcal: 370, p: 18, c: 32, f: 30, img: F + 'paneer-bhurji-dosa.webp',
      desc: 'Paneer bhurji with two multigrain dosas and coconut chutney.',
      build: ['Paneer bhurji 100 g', '2 multigrain dosa', 'Coconut chutney'], tags: ['Light'] },

    // ---------- CHICKEN SPECIALS ----------
    { n: 6,  dish: 'Chicken Tikka Meal', cat: 'chicken', veg: false, price: 230, spicy: true,
      kcal: 565, p: 46, c: 48, f: 10, img: F + 'chicken-bowl.webp',
      desc: 'Smoky tikka-marinated chicken with veggies, salad and rice. Our signature.',
      build: ['Chicken 200 g (tikka)', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      rice: true, tags: ['Signature', 'High protein'] },
    { n: 7,  dish: 'BBQ Chicken Meal', cat: 'chicken', veg: false, price: 220,
      kcal: 560, p: 46, c: 48, f: 12, img: F + 'nonveg-box.webp',
      desc: 'Barbeque-glazed chicken, sautéed veggies, salad and rice.',
      build: ['Chicken 200 g (BBQ)', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      rice: true, tags: ['High protein'] },
    { n: 8,  dish: 'Cajun Chicken Meal', cat: 'chicken', veg: false, price: 220,
      kcal: 565, p: 46, c: 48, f: 10, img: F + 'chicken-bowl.webp',
      desc: 'Cajun-spiced grilled chicken with veggies, salad and rice.',
      build: ['Chicken 200 g (Cajun)', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      rice: true, tags: ['High protein', 'Lean'] },
    { n: 9,  dish: 'Chicken Grill Meal', cat: 'chicken', veg: false, price: 210,
      kcal: 565, p: 46, c: 48, f: 10, img: F + 'nonveg-box.webp',
      desc: 'Simply grilled chicken — the cleanest plate on the menu.',
      build: ['Chicken 200 g (grilled)', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      rice: true, tags: ['High protein', 'Lean'] },
    { n: 10, dish: 'Chicken Peri Peri Meal', cat: 'chicken', veg: false, price: 220, spicy: true,
      kcal: 550, p: 46, c: 48, f: 10, img: F + 'chicken-bowl.webp',
      desc: 'Fiery peri peri chicken with veggies, salad and rice.',
      build: ['Chicken 200 g (peri peri)', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      rice: true, tags: ['High protein', 'Lean'] },
    { n: 11, dish: 'Chicken Gravy Meal', cat: 'chicken', veg: false, price: 240,
      kcal: 665, p: 46, c: 72, f: 25, img: F + 'chicken-gravy.webp',
      desc: 'Chicken in a flavourful tomato gravy with traditional spices, rice and sautéed veggies.',
      build: ['Chicken 200 g in gravy', 'Rice', 'Sautéed vegetables'], tags: ['Bulking', 'High protein'] },
    { n: 12, dish: 'Chicken Bhurji with Rice', cat: 'chicken', veg: false, price: 130,
      kcal: 310, p: 21, c: 33, f: 25, img: F + 'chicken-bhurji-rice.webp',
      desc: 'Chicken bhurji with onion, tomato and bell peppers over steamed rice.',
      build: ['Chicken bhurji 100 g', 'Onion, tomato, bell pepper', 'Steamed rice 100 g'], tags: ['Light'] },
    { n: 13, dish: 'Chicken Bhurji with Dosa', cat: 'chicken', veg: false, price: 140,
      kcal: 360, p: 22, c: 32, f: 30, img: F + 'chicken-bhurji-dosa.webp',
      desc: 'Chicken bhurji served with two dosas and coconut chutney.',
      build: ['Chicken bhurji 100 g', '2 dosa', 'Coconut chutney'], tags: ['Light'] },

    // ---------- SOYA SPECIALS ----------
    { n: 14, dish: 'Soya Tikka Meal', cat: 'soya', veg: true, price: 150,
      kcal: 520, p: 49, c: 56, f: 18, img: F + 'soya-tikka.webp',
      desc: 'Marinated soya chunks with veggies, salad and rice. Most protein per rupee on the menu.',
      build: ['Soya chunks 200 g (tikka)', 'Veggies 100 g', 'Fresh salad 100 g', 'Masala / plain rice 100 g'],
      rice: true, tags: ['Best value', 'High protein'] },
    { n: 15, dish: 'Soya Gravy Meal', cat: 'soya', veg: true, price: 160,
      kcal: 540, p: 39, c: 58, f: 20, img: F + 'soya-gravy.webp',
      desc: 'Soya chunks in a tomato gravy with traditional spices, rice and sautéed veggies.',
      build: ['Soya chunks 150 g in gravy', 'Rice 150 g', 'Sautéed vegetables'], tags: ['High protein'] },
    { n: 16, dish: 'Soya Bhurji with Dosa', cat: 'soya', veg: true, price: 130,
      kcal: 390, p: 30, c: 48, f: 18, img: F + 'soya-bhurji-dosa.webp',
      desc: 'Soya bhurji with onion, tomato and peppers, with two soft dosas and coconut chutney.',
      build: ['Soya bhurji 100 g', '2 soft dosa', 'Coconut chutney'], tags: ['Value'] },

    // ---------- FRESH SALADS ----------
    { n: 17, dish: 'Chicken Salad', cat: 'salads', veg: false, price: 200,
      kcal: 420, p: 46, c: 24, f: 18, img: F + 'chicken-salad.webp',
      desc: 'Grilled chicken with fresh greens, crunchy veggies and a light dressing.',
      build: ['Grilled chicken 200 g', 'Fresh greens', 'Crunchy veggies', 'Light dressing'], tags: ['Fat loss', 'High protein'] },
    { n: 18, dish: 'Paneer Salad', cat: 'salads', veg: true, price: 190,
      kcal: 380, p: 36, c: 28, f: 16, img: F + 'paneer-salad.webp',
      desc: 'Grilled paneer with fresh greens, colourful veggies and a light dressing.',
      build: ['Grilled paneer 200 g', 'Fresh greens', 'Colourful veggies', 'Light dressing'], tags: ['Fat loss'] },
    { n: 19, dish: 'Soya Salad', cat: 'salads', veg: true, price: 130,
      kcal: 360, p: 33, c: 30, f: 12, img: F + 'soya-salad.webp',
      desc: 'Protein-rich soya chunks with fresh greens, veggies and a light dressing.',
      build: ['Soya chunks 150 g', 'Fresh greens', 'Veggies', 'Light dressing'], tags: ['Fat loss', 'Value'] },

    // ---------- BEVERAGES & LIGHT BITES ----------
    { n: 20, dish: 'Black Coffee', cat: 'drinks', veg: true, price: 25,
      img: F + 'black-coffee.webp', desc: 'Bold, fresh and energising.', build: ['Black coffee'], tags: ['Pre-workout'] },
    { n: 21, dish: 'Milk Coffee', cat: 'drinks', veg: true, price: 40,
      img: F + 'milk-coffee.webp', desc: 'Rich coffee with hot milk.', build: ['Coffee', 'Hot milk'] },
    { n: 22, dish: 'ABC Juice', cat: 'drinks', veg: true, price: 75,
      img: F + 'abc-juice.webp', desc: 'Apple, beetroot and carrot — freshly extracted.', build: ['Apple', 'Beetroot', 'Carrot'], tags: ['Fresh'] },
    { n: 23, dish: 'Apple Shake', cat: 'drinks', veg: true, price: 75,
      img: F + 'apple-shake.webp', desc: 'Fresh apples blended into a refreshing shake.', build: ['Fresh apple', 'Milk'] },
    { n: 24, dish: 'Banana Shake', cat: 'drinks', veg: true, price: 50,
      img: F + 'banana-shake.webp', desc: 'Fresh bananas blended with chilled milk.', build: ['Banana', 'Chilled milk'], tags: ['Post-workout'] },
    { n: 25, dish: 'Peanut Butter Bread', cat: 'drinks', veg: true, price: 35,
      img: F + 'pb-bread.webp', desc: 'Brown bread with natural peanut butter.', build: ['Brown bread', 'Natural peanut butter'] },
  ];

  // Name shown = the exact name from the cafe's printed menu; sub = a short plate summary
  meals.forEach(m => { m.code = m.dish; m.sub = m.cat === 'drinks' ? m.desc : m.build.slice(0, 2).join(' · '); });

  // Add-ons: codes A1–A10. Must be ordered with a dish.
  const addons = [
    { id: 'A1', name: 'Chicken', qty: '50 g', price: 40, group: 'Protein', img: F + 'a-chicken.webp', veg: false },
    { id: 'A2', name: 'Paneer', qty: '50 g', price: 40, group: 'Protein', img: F + 'a-paneer.webp', veg: true },
    { id: 'A3', name: 'Tofu', qty: '50 g', price: 25, group: 'Protein', img: F + 'a-tofu.webp', veg: true },
    { id: 'A4', name: 'Soya Chunks', qty: '50 g', price: 25, group: 'Protein', img: F + 'a-soya.webp', veg: true },
    { id: 'A5', name: 'Single Egg', qty: '1 egg', price: 20, group: 'Protein', img: F + 'a-egg.webp', veg: false },
    { id: 'A6', name: 'Curd', qty: '150 g', price: 30, group: 'Sides', img: F + 'a-curd.webp', veg: true },
    { id: 'A7', name: 'Rice', qty: '100 g', price: 30, group: 'Sides', img: F + 'a-rice.webp', veg: true },
    { id: 'A8', name: 'Single Dosa', qty: '1 dosa', price: 20, group: 'Sides', img: F + 'a-dosa.webp', veg: true },
    { id: 'A9', name: 'Brown Bread', qty: '1 slice', price: 10, group: 'Sides', img: F + 'a-bread.webp', veg: true },
    { id: 'A10', name: 'Extra Vegetables', qty: '100 g', price: 50, group: 'Sides', img: F + 'a-veg.webp', veg: true },
  ];

  const plans = [
    { id: 'veg', name: 'Veg Monthly Pass', price: 5099, meals: 26, days: 50, img: F + 'veg-box.webp', tone: 'green' },
    { id: 'nonveg', name: 'Non-Veg Monthly Pass', price: 5500, meals: 26, days: 50, img: F + 'nonveg-box.webp', tone: 'terra',
      note: 'Fish meals and fish items are excluded.' },
  ];

  const planRules = [
    'Any one eligible menu item counts as one meal.',
    'Add-ons must be ordered with a dish and are charged separately.',
    'Meals expire after 50 days.',
    'Nutritional values are approximate.',
  ];

  const branches = [
    { n: '01', gym: 'Velox Fitness', area: 'Amanora Park Town, Hadapsar' },
    { n: '02', gym: 'Gym World Fitness', area: 'Shewalevadi' },
    { n: '03', gym: 'Rockfold Fitness', area: 'Kharadi' },
  ];

  const promise = [
    ['Fresh, high-quality produce', 'Every bowl starts with fresh ingredients.'],
    ['Only 3 g oil per dish', 'Measured, not guessed.'],
    ['In-house sauces', 'Made in our kitchen, every day.'],
    ['Pure dairy only', 'No artificial paneer or processed substitutes.'],
  ];


  /* ---------- Build-your-own plate ----------
     The kitchen weighs every ingredient RAW, so macros use raw / uncooked values per 100 g
     (USDA FoodData Central & IFCT 2017 reference values): raw skinless chicken breast,
     uncooked rice, dry soya chunks, raw vegetables. Every plate also gets 3 g oil.
     Price is an estimate from the cafe's add-on rates; the cafe confirms the final price. */
  const custom = {
    oil: { g: 3, kcal: 27, p: 0, c: 0, f: 3 },
    proteins: [
      { id: 'chicken', name: 'Chicken', sub: 'breast, raw', veg: false, img: F + 'a-chicken.webp', per100: { kcal: 120, p: 22.5, c: 0, f: 2.6 }, portions: [100, 150, 200, 250, 300], rate50: 40 },
      { id: 'paneer',  name: 'Paneer',  sub: 'full-fat', veg: true, img: F + 'a-paneer.webp', per100: { kcal: 265, p: 18.3, c: 1.2, f: 20.8 }, portions: [100, 150, 200, 250], rate50: 40 },
      { id: 'soya',    name: 'Soya Chunks', sub: 'dry weight', veg: true, img: F + 'a-soya.webp', per100: { kcal: 345, p: 52, c: 33, f: 0.5 }, portions: [30, 50, 75, 100], rate50: 70 },
      { id: 'tofu',    name: 'Tofu', sub: 'firm, raw', veg: true, img: F + 'a-tofu.webp', per100: { kcal: 144, p: 17.3, c: 2.8, f: 8.7 }, portions: [100, 150, 200, 250], rate50: 25 },
      { id: 'none',    name: 'No protein', sub: 'veggies & salad', veg: true, img: F + 'a-veg.webp', per100: { kcal: 0, p: 0, c: 0, f: 0 }, portions: [0], rate50: 0 },
    ],
    styles: [
      { id: 'tikka', name: 'Tikka', add: { kcal: 28, p: 1.6, c: 2.4, f: 1.2 } },          // 20 g hung curd + spices
      { id: 'cajun', name: 'Cajun Grill', add: { kcal: 12, p: 0.4, c: 2.2, f: 0.3 } },    // dry rub
      { id: 'peri',  name: 'Peri Peri', spicy: true, add: { kcal: 18, p: 0.3, c: 2.6, f: 0.8 } },
      { id: 'bbq',   name: 'Barbeque', add: { kcal: 34, p: 0.2, c: 8.2, f: 0.1 } },        // 20 g BBQ sauce
      { id: 'grill', name: 'Plain Grill', add: { kcal: 0, p: 0, c: 0, f: 0 } },
      { id: 'gravy', name: 'Home-style Gravy', add: { kcal: 40, p: 1.4, c: 8.5, f: 0.3 } }, // onion 50 g + tomato 80 g
      { id: 'bhurji', name: 'Bhurji', add: { kcal: 30, p: 1, c: 6.4, f: 0.2 } },           // onion, tomato, capsicum 100 g
    ],
    carbs: [
      { id: 'none',   name: 'No carbs', amounts: [0], unit: '' },
      { id: 'masala', name: 'Masala Rice', per: 'g', amounts: [50, 75, 100, 150], def: 75, per100: { kcal: 365, p: 7.1, c: 80, f: 0.7 }, price100: 30 },
      { id: 'plain',  name: 'Plain Rice',  per: 'g', amounts: [50, 75, 100, 150], def: 75, per100: { kcal: 365, p: 7.1, c: 80, f: 0.7 }, price100: 30 },
      { id: 'dosa',   name: 'Multigrain Dosa', per: 'pc', amounts: [1, 2, 3], def: 2, each: { kcal: 125, p: 4.5, c: 24, f: 1.2 }, priceEach: 20 },
      { id: 'bread',  name: 'Brown Bread', per: 'pc', amounts: [1, 2, 3], def: 2, each: { kcal: 70, p: 2.6, c: 12.8, f: 1 }, priceEach: 10 },
    ],
    sides: [
      { id: 'veg',   name: 'Veggies', unit: 'raw', amounts: [100, 200, 300], price: 50, m: { kcal: 32, p: 1.8, c: 6.2, f: 0.3 } },
      { id: 'salad', name: 'Fresh Salad', unit: '', amounts: [100, 200, 300], price: 0, m: { kcal: 18, p: 1.1, c: 3.6, f: 0.2 } },
      { id: 'curd',  name: 'Curd', unit: '150 g', price: 30, m: { kcal: 92, p: 5.3, c: 7, f: 5 } },
      { id: 'egg',   name: 'Boiled Egg', unit: '1 large', price: 20, m: { kcal: 72, p: 6.3, c: 0.4, f: 4.8 } },
      { id: 'chutney', name: 'Coconut Chutney', unit: '30 g', price: 0, m: { kcal: 62, p: 1, c: 2.8, f: 5.2 } },
    ],
  };

  // Quick special requests for any dish
  const notes = ['Less spicy', 'Extra spicy', 'No onion', 'No garlic', 'Sauce on the side', 'Jain (no onion/garlic)'];

  const contact = {
    whatsapp: '918530396501',
    phoneDisplay: '85303 96501',
    instagram: 'thehealthyhubcafe',
    delivery: 'Free home delivery within a 1 km radius.',
    // The cafe's UPI ID (from their Paytm QR). Every order-ahead is paid here first.
    upiId: 'paytm.s3x1kqs@pty',
    upiName: 'The Healthy Hub',
    // Exactly what the cafe's printed Paytm QR contains. UPI apps trust a scanned static QR;
    // links that pre-fill an amount are blocked unless they come from a payment gateway.
    upiQr: 'upi://pay?pa=paytm.s3x1kqs@pty&pn=Paytm&tn=Verified Paytm Account',
  };

  return { categories, meals, addons, plans, planRules, branches, promise, contact, RICE, custom, notes };
})();
