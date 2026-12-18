// ===== 1. الداتا: كلش في object واحد، يتسجل في IndexedDB =====
const empty = () => ({ products: [], customers: [], sales: [], moves: [], settings: {} });
let S = empty(), idb, cart = [], scanner = null, page = 'sell';

function openDB() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('karni', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
function load() {
  return new Promise((ok, no) => {
    const r = idb.transaction('kv').objectStore('kv').get('state');
    r.onsuccess = () => ok(r.result || empty());
    r.onerror = () => no(r.error);
  });
}
function write(state) {
  return new Promise((ok, no) => {
    const t = idb.transaction('kv', 'readwrite');
    t.objectStore('kv').put(state, 'state');
    t.oncomplete = ok;
    t.onerror = t.onabort = () => no(t.error);
  });
}
// كل تغيير يتدار على نسخة، وما يتقبل حتى يتسجل صح
let busy = false;
async function change(fn) {
  if (busy) return false;
  busy = true;
  try {
    const next = structuredClone(S);
    fn(next);
    await write(next);
    S = next;
    return true;
  } catch (e) { alert(e.message || e); return false; }
  finally { busy = false; }
}

// ===== 2. أدوات صغار =====
const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
const money = n => (Math.round(n * 100) / 100).toLocaleString('fr-FR') + ' دج';
const view = document.getElementById('view');
function el(tag, text, props = {}, parent = view) {
  const e = document.createElement(tag);
  if (text !== null && text !== undefined) e.textContent = text;
  Object.assign(e, props);
  parent.appendChild(e);
  return e;
}
const btn = (t, fn, parent = view, cls = '') => el('button', t, { onclick: fn, className: cls }, parent);
function field(label, value = '', type = 'text', parent = view) {
  el('label', label, {}, parent);
  const i = el('input', null, { type, value }, parent);
  if (type === 'number') { i.min = 0; i.step = 'any'; }
  return i;
}
function num(v, name, integer = false) {
  const n = Number(v);
  if (String(v).trim() === '' || !isFinite(n) || n < 0 || (integer && !Number.isInteger(n))) throw new Error(name + ': اكتب رقم صحيح');
  return n;
}
async function stopScan() {
  const s = scanner; scanner = null;
  if (s) { try { await s.stop(); } catch (e) {} try { s.clear(); } catch (e) {} }
  document.getElementById('reader')?.remove();
}
async function scan(onCode) {
  await stopScan();
  if (!window.Html5Qrcode) return alert('السكانر ما تحملش. حل التطبيق مرة بالانترنت.');
  const box = document.createElement('div');
  box.id = 'reader';
  view.prepend(box);
  const s = scanner = new Html5Qrcode('reader');
  let done = false;
  try {
    await s.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 250, height: 150 } },
      async code => { if (done) return; done = true; await stopScan(); navigator.vibrate?.(100); onCode(code); });
  } catch (e) { await stopScan(); alert('ما قدرتش نحل الكاميرا: ' + e); }
}
function go(p) { stopScan(); page = p; render(); }

// ===== 3. السلعة =====
function productForm(p = {}) {
  stopScan();
  view.replaceChildren();
  el('h3', p.id ? 'بدل السلعة' : 'سلعة جديدة');
  const code = field('Code-barres', p.code || '');
  btn('📷 سكاني الكود', () => scan(c => code.value = c), view, 'gray');
  const name = field('الاسم', p.name || '');
  const buy = field('سومة الشرا', p.buy ?? '', 'number');
  const sell = field('سومة البيع', p.sell ?? '', 'number');
  const qty = field('الكمية', p.qty ?? '', 'number');
  btn('💾 سجل', async () => {
    const ok = await change(d => {
      const c = code.value.trim(), n = name.value.trim();
      if (!n) throw new Error('اكتب الاسم');
      if (c && d.products.some(x => x.code === c && x.id !== p.id)) throw new Error('هذا الكود مسجل من قبل');
      const o = { id: p.id || id(), code: c, name: n, buy: num(buy.value, 'الشرا'), sell: num(sell.value, 'البيع'), qty: num(qty.value, 'الكمية', true) };
      const i = d.products.findIndex(x => x.id === p.id);
      if (i < 0) d.products.push(o); else d.products[i] = o;
    });
    if (ok) go('products');
  });
  btn('رجوع', () => go('products'), view, 'gray');
}
function productsPage() {
  btn('➕ زيد سلعة', () => productForm());
  const q = field('🔎 قلب بالاسم ولا الكود');
  const list = el('div');
  const draw = () => {
    list.replaceChildren();
    S.products.filter(p => (p.name + p.code).toLowerCase().includes(q.value.toLowerCase())).forEach(p => {
      const c = el('div', null, { className: 'card' + (p.qty <= 5 ? ' low' : '') }, list);
      el('b', p.name, {}, c);
      el('div', `${money(p.sell)} · الستوك: ${p.qty}${p.qty <= 5 ? ' ⚠️' : ''}`, {}, c);
      const r = el('div', null, { className: 'row' }, c);
      btn('بدل', () => productForm(p), r, 'gray');
      btn('امسح', async () => {
        if (confirm('تمسح ' + p.name + '؟') && await change(d => d.products = d.products.filter(x => x.id !== p.id))) {
          cart = cart.filter(x => x.id !== p.id); render();
        }
      }, r, 'red');
    });
  };
  q.oninput = draw; draw();
}

// ===== 4. البيع =====
function addToCart(p) {
  const line = cart.find(x => x.id === p.id);
  if ((line ? line.n : 0) + 1 > p.qty) return alert('ما بقاش في الستوك: ' + p.name);
  if (line) line.n++; else cart.push({ id: p.id, n: 1 });
  render();
}
function onSaleCode(code) {
  code = code.trim();
  if (!code) return;
  const p = S.products.find(x => x.code === code);
  if (p) addToCart(p);
  else if (confirm('هذا الكود ما راهش مسجل. تزيدو؟')) productForm({ code });
}
// ينقص الستوك (يتحقق قبل)
function takeStock(d, items) {
  items.forEach(it => {
    const p = d.products.find(x => x.id === it.id);
    if (!p || p.qty < it.n) throw new Error('الستوك ما يكفيش: ' + it.name);
    p.qty -= it.n;
  });
}
function sellPage() {
  btn('📷 سكاني', () => scan(onSaleCode));
  const usb = field('ولا اكتب الكود واضغط Enter');
  usb.onkeydown = e => { if (e.key === 'Enter') onSaleCode(usb.value); };
  const sel = el('select');
  el('option', '— ولا خير سلعة من الليستة —', { value: '' }, sel);
  S.products.forEach(p => el('option', `${p.name} (${p.qty})`, { value: p.id }, sel));
  sel.onchange = () => { const p = S.products.find(x => x.id === sel.value); sel.value = ''; if (p) addToCart(p); };
  let total = 0;
  cart.forEach(l => {
    const p = S.products.find(x => x.id === l.id);
    if (!p) return;
    total += p.sell * l.n;
    const c = el('div', null, { className: 'card' });
    el('b', `${p.name} × ${l.n} = ${money(p.sell * l.n)}`, {}, c);
    const r = el('div', null, { className: 'row' }, c);
    btn('➕ زيد واحد', () => addToCart(p), r);
    btn('➖ نقص واحد', () => { if (--l.n < 1) cart = cart.filter(x => x !== l); render(); }, r, 'gray');
  });
  el('div', 'المجموع: ' + money(total), { className: 'big' });
  el('label', 'طريقة الخلاص');
  const m = el('select');
  [['cash', 'كاش'], ['credit', 'كريدي'], ['baridi', 'BaridiMob']].forEach(([v, t]) => el('option', t, { value: v }, m));
  const who = el('select');
  el('option', '— خير الزبون (للكريدي) —', { value: '' }, who);
  S.customers.forEach(c => el('option', c.name, { value: c.id }, who));
  btn('✅ بيع', async () => {
    if (!cart.length) return alert('الـpanier فارغ');
    let pending = false;
    const ok = await change(d => {
      const items = cart.map(l => { const p = d.products.find(x => x.id === l.id); if (!p) throw new Error('سلعة تمسحات'); return { id: p.id, name: p.name, n: l.n, buy: p.buy, sell: p.sell }; });
      const s = { id: id(), date: Date.now(), items, total: items.reduce((a, x) => a + x.sell * x.n, 0), method: m.value, status: 'done' };
      if (s.method === 'baridi') { s.status = 'pending'; pending = true; }
      else takeStock(d, items);
      if (s.method === 'credit') {
        if (!who.value) throw new Error('خير الزبون');
        s.customer = who.value;
        d.moves.push({ id: id(), customer: who.value, date: s.date, amount: s.total, sale: s.id, note: 'شرا بالكريدي' });
      }
      d.sales.push(s);
    });
    if (!ok) return;
    cart = [];
    if (pending) return go('reports');
    render(); alert('تسجل البيع ✅');
  });
}

// ===== 5. الكريدي =====
const balance = cid => S.moves.filter(x => x.customer === cid).reduce((a, x) => a + x.amount, 0);
function customersPage() {
  const name = field('اسم زبون جديد');
  const phone = field('نمرة التيليفون', '', 'tel');
  btn('➕ زيد زبون', async () => {
    if (await change(d => {
      if (!name.value.trim()) throw new Error('اكتب الاسم');
      d.customers.push({ id: id(), name: name.value.trim(), phone: phone.value.trim() });
    })) render();
  });
  el('div', 'المجموع اللي يسالك: ' + money(S.customers.reduce((a, c) => a + balance(c.id), 0)), { className: 'big' });
  S.customers.forEach(c => {
    const k = el('div', null, { className: 'card' });
    el('b', `${c.name} : ${money(balance(c.id))}`, {}, k);
    S.moves.filter(x => x.customer === c.id).slice(-5).forEach(x =>
      el('div', `${new Date(x.date).toLocaleDateString('fr-FR')} · ${x.note} · ${money(x.amount)}`, {}, k));
    const r = el('div', null, { className: 'row' }, k);
    const move = (sign, note) => async () => {
      const v = prompt('شحال؟'); if (v === null) return;
      if (await change(d => {
        const a = num(v, 'المبلغ'); if (!a) throw new Error('المبلغ لازم أكبر من 0');
        d.moves.push({ id: id(), customer: c.id, date: Date.now(), amount: sign * a, note });
      })) render();
    };
    btn('دّا', move(1, 'دين'), r, 'red');
    btn('خلص', move(-1, 'خلاص'), r);
    btn('واتساب', () => {
      let n = (c.phone || '').replace(/\D/g, '');
      if (/^0[567]\d{8}$/.test(n)) n = '213' + n.slice(1);
      if (!/^213[567]\d{8}$/.test(n)) return alert('النمرة ماشي صحيحة');
      window.open(`https://wa.me/${n}?text=` + encodeURIComponent(`سلام ${c.name}، تذكير: الكريدي تاعك ${money(balance(c.id))}. صحيت.`));
    }, r, 'gray');
    btn('تبديل الاسم والنمرة', async () => {
      const a = prompt('الاسم', c.name); if (!a || !a.trim()) return;
      const b = prompt('النمرة', c.phone); if (b === null) return;
      if (await change(d => Object.assign(d.customers.find(x => x.id === c.id), { name: a.trim(), phone: b.trim() }))) render();
    }, k, 'gray');
    btn('امسح الزبون', async () => {
      if (balance(c.id) !== 0) return alert('ما تقدرش تمسحو والحساب ماشي 0');
      if (confirm('تمسح ' + c.name + '؟') && await change(d => d.customers = d.customers.filter(x => x.id !== c.id))) render();
    }, k, 'gray');
  });
}

// ===== 6. التقارير =====
const names = { cash: 'كاش', credit: 'كريدي', baridi: 'BaridiMob' };
function reportsPage() {
  const today = new Date().toDateString();
  const day = S.sales.filter(s => s.status === 'done' && new Date(s.doneAt || s.date).toDateString() === today);
  const profit = day.reduce((a, s) => a + s.items.reduce((b, x) => b + (x.sell - x.buy) * x.n, 0), 0);
  const c = el('div', null, { className: 'card' });
  el('b', 'اليوم', {}, c);
  el('div', 'البيع: ' + money(day.reduce((a, s) => a + s.total, 0)), {}, c);
  el('div', 'الربح: ' + money(profit), {}, c);
  Object.entries(names).forEach(([k, t]) => el('div', t + ': ' + money(day.filter(s => s.method === k).reduce((a, s) => a + s.total, 0)), {}, c));
  el('h3', 'آخر العمليات');
  [...S.sales].reverse().filter((s, i) => s.status === 'pending' || i < 50).forEach(s => {
    const k = el('div', null, { className: 'card' });
    el('b', `${money(s.total)} · ${names[s.method]} · ${{ done: '✅', pending: '⏳ يستنى', cancelled: '❌ ملغي' }[s.status]}`, {}, k);
    el('div', new Date(s.date).toLocaleString('fr-FR') + ' · ' + s.items.map(x => `${x.name}×${x.n}`).join('، '), {}, k);
    if (s.status === 'pending') {
      if (S.settings.rip) {
        el('div', `${S.settings.shop || ''} · RIP: ${S.settings.rip}`, {}, k);
        btn('انسخ الـRIP', () => navigator.clipboard.writeText(S.settings.rip), k, 'gray');
      }
      if (S.settings.qr) el('img', null, { src: S.settings.qr, className: 'qr', alt: 'QR' }, k);
      btn('وصلني الخلاص (شفتو في حسابي)', async () => {
        if (await change(d => {
          const x = d.sales.find(y => y.id === s.id);
          if (x.status !== 'pending') throw new Error('تعالجت من قبل');
          takeStock(d, x.items); x.status = 'done'; x.doneAt = Date.now();
        })) render();
      }, k);
    }
    if (s.status !== 'cancelled') btn('ألغي', async () => {
      if (!confirm('تلغي هذا البيع؟')) return;
      if (await change(d => {
        const x = d.sales.find(y => y.id === s.id);
        if (x.status === 'cancelled') throw new Error('ملغي من قبل');
        if (x.status === 'done') x.items.forEach(it => { const p = d.products.find(z => z.id === it.id); if (p) p.qty += it.n; });
        d.moves = d.moves.filter(z => z.sale !== x.id);
        x.status = 'cancelled';
      })) render();
    }, k, 'red');
  });
}

// ===== 7. الإعدادات والـbackup =====
function validBackup(d) {
  return d && ['products', 'customers', 'sales', 'moves'].every(k => Array.isArray(d[k]) && d[k].every(x => x && typeof x.id === 'string'))
    && d.settings && typeof d.settings === 'object'
    && d.products.every(p => typeof p.name === 'string' && [p.buy, p.sell, p.qty].every(Number.isFinite))
    && d.moves.every(x => Number.isFinite(x.amount))
    && d.sales.every(s => Array.isArray(s.items) && Number.isFinite(s.total) && names[s.method]);
}
function settingsPage() {
  const shop = field('اسم الحانوت', S.settings.shop || '');
  const rip = field('الـRIP تاعك', S.settings.rip || '');
  const qr = field('صورة QR (إذا عندك)', '', 'file');
  qr.accept = 'image/*';
  btn('💾 سجل', async () => {
    let img = S.settings.qr;
    const f = qr.files[0];
    if (f) img = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
    if (await change(d => d.settings = { shop: shop.value.trim(), rip: rip.value.trim(), qr: img })) alert('تسجل ✅');
  });
  el('h3', 'Backup');
  btn('⬇️ Export', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' }));
    a.download = 'karni-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  const file = field('⬆️ Import (يعوض الداتا اللي راهي دابا)', '', 'file');
  file.accept = '.json,application/json';
  file.onchange = async () => {
    try {
      const d = JSON.parse(await file.files[0].text());
      if (!validBackup(d)) throw new Error();
      if (confirm('هذا يعوض كل الداتا تاعك. تكمل؟') && await change(n => Object.assign(n, d))) { cart = []; render(); alert('رجعت الداتا ✅'); }
    } catch (e) { alert('هذا الملف ماشي backup صحيح'); }
  };
}

// ===== 8. التشغيل =====
const pages = { sell: ['🛒 بيع', sellPage], products: ['📦 سلعة', productsPage], customers: ['👥 كريدي', customersPage], reports: ['📊 تقارير', reportsPage], settings: ['⚙️ إعدادات', settingsPage] };
function render() {
  view.replaceChildren();
  const nav = document.getElementById('nav');
  nav.replaceChildren();
  Object.entries(pages).forEach(([k, [t]]) => btn(t, () => go(k), nav, k === page ? 'on' : ''));
  pages[page][1]();
}
(async () => {
  try {
    idb = await openDB(); S = await load(); render();
    navigator.storage?.persist?.();
  } catch (e) { view.textContent = 'مشكل في قاعدة البيانات: ' + e; }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
})();
