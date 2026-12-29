const {categories, meals, addons, RICE} = HH;
  const pad = n => String(n).padStart(2,'0');
  const titles = {paneer:'Paneer Specials', chicken:'Chicken Specials', soya:'Soya Specials', tofu:'Tofu Specials', egg:'Egg Specials', fish:'Fish Specials', salads:'Fresh Salads', drinks:'Sips & Bites'};
  document.getElementById('grid').innerHTML = categories.slice(1).map(c => `
    <div class="col"><h2>${titles[c.id]}</h2>${meals.filter(m => m.cat === c.id).map(m => `
      <div class="item"><div class="num ${m.veg ? '' : 'nv'}">${pad(m.n)}</div>
        <div><b>${m.dish}</b><i>₹${m.price}</i>
          <ul>${m.build.map(x => `<li>${x}</li>`).join('')}</ul>
          ${m.choose ? `<small>Ask: ${m.choose.options.join(' / ')}</small>` : ''}${m.rice ? `<small>Ask: ${RICE.join(' / ')}</small>` : ''}
        </div></div>`).join('')}</div>`).join('');
  document.getElementById('at').innerHTML = addons.map(a => `<div class="a"><span>${a.id}</span><div><b>${a.name}</b><small>${a.qty} · ₹${a.price}</small></div></div>`).join('');
document.getElementById('printBtn').addEventListener('click', () => print());
