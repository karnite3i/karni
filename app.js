// ===== 0. إعدادات Supabase (المفتاح هذا عام، عادي يبان في الكود) =====
const SB_URL = 'https://lsvhxlvsylqrhtdsmxzk.supabase.co';
const SB_KEY = 'sb_publishable_mYyUrvbRGT99e7Q_akMA-Q_K1OWpwqg';
const DOM = '@karni.app'; // الـusername يتحول لـemail وهمي
const CONTACT = ''; // نمرة تيليفونك، تبان للي ينتظر الموافقة. مثلا '0550 00 00 00'
const sb = window.supabase.createClient(SB_URL, SB_KEY);

let S = { products: [], customers: [], sales: [], moves: [], members: [], invites: [], shop: null, me: null };
let cart = [], scanner = null, page = 'sell', dirty = false, editing = false, channel = null, busy = false;
const view = document.getElementById('view');
const isOwner = () => S.me && S.me.role === 'owner';

// ===== 1. أدوات =====
const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
const money = n => (Math.round(n * 100) / 100).toLocaleString('fr-FR') + ' دج';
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
// ترجمة الأخطاء
function msg(e) {
  const m = (e && e.message) || String(e);
  if (e && e.code === '23505') return 'هذا الكود مسجل من قبل';
  if (/row-level security|permission denied/i.test(m)) return 'ما عندكش صلاحية، ولا الـabonnement منتهي';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'ما كاينش انترنت';
  if (/Invalid login credentials/i.test(m)) return 'الـusername ولا الـpassword غلط';
  if (/already registered/i.test(m)) return 'هذا الـusername مستعمل، خير واحد آخر';
  return m;
}
async function run(p) { const r = await p; if (r.error) throw r.error; return r.data; }
// ينفذ عملية على السرفور، يبين الغلطة، ويحدث الداتا
async function act(fn) {
  if (busy) return false;
  busy = true;
  try { await fn(); await loadData(); return true; }
  catch (e) { if (!e.kicked) alert(msg(e)); return false; }
  finally { busy = false; }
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
function go(p) { stopScan(); editing = false; page = p; render(); }

// ===== 2. تحميل الداتا من السرفور =====
async function loadData() {
  const [products, customers, sales, moves, members, shops] = await Promise.all([
    run(sb.from('products').select('*').order('name')),
    run(sb.from('customers').select('*').order('name')),
    run(sb.from('sales').select('*, sale_items(*)').order('created_at', { ascending: false }).limit(300)),
    run(sb.from('moves').select('*').order('created_at')),
    run(sb.from('members').select('*')),
    run(sb.from('shops').select('*').limit(1)),
  ]);
  if (S.me && !S.isAdmin && !members.some(m => m.user_id === S.me.user_id)) {
    const err = new Error('تم إيقاف حسابك من طرف المالك'); err.kicked = true;
    await logout(); alert(err.message); throw err;
  }
  products.forEach(p => { p.buy = +p.buy; p.sell = +p.sell; p.qty = +p.qty; });
  sales.forEach(s => {
    s.total = +s.total; s.date = Date.parse(s.created_at); s.doneAt = s.done_at ? Date.parse(s.done_at) : null;
    s.items = (s.sale_items || []).map(i => ({ ...i, buy: +i.buy, sell: +i.sell, n: +i.n }));
  });
  moves.forEach(x => { x.amount = +x.amount; x.date = Date.parse(x.created_at); x.customer = x.customer_id; });
  let invites = [];
  if (S.me && S.me.role === 'owner') invites = await run(sb.from('invites').select('*').eq('used', false));
  S = { ...S, products, customers, sales, moves, members, invites, shop: shops[0] || null };
}
function subscribe() {
  if (channel) sb.removeChannel(channel);
  let t;
  const onChange = () => {
    clearTimeout(t);
    t = setTimeout(async () => { if (busy) return; try { await loadData(); softRender(); } catch (e) {} }, 500);
  };
  channel = sb.channel('shop').on('postgres_changes', { event: '*', schema: 'public' }, onChange).subscribe();
}
// ما يعاودش يرسم الصفحة إذا المستخدم راهو يكتب
function softRender() {
  const a = document.activeElement;
  if (scanner || editing || (a && view.contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) { dirty = true; return; }
  dirty = false; render();
}
document.addEventListener('focusout', () => setTimeout(() => {
  if (dirty && S.me && !scanner && !editing && !view.contains(document.activeElement)) { dirty = false; render(); }
}, 300));

// ===== 3. الدخول والحساب =====
function authScreen(mode = 'login', note = '') {
  stopScan();
  document.getElementById('nav').replaceChildren();
  view.replaceChildren();
  if (note) el('div', note, { className: 'card' });
  const tabs = el('div', null, { className: 'row' });
  [['login', 'دخول'], ['new', 'حانوت جديد'], ['join', 'عندي كود']].forEach(([k, t]) => btn(t, () => authScreen(k), tabs, k === mode ? '' : 'gray'));
  const user = field('Username (حروف إنجليزية صغيرة وأرقام)');
  user.autocapitalize = 'none'; user.autocomplete = 'username';
  const pass = field('Password (6 حروف على الأقل)', '', 'password');
  pass.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  const shop = mode === 'new' ? field('اسم الحانوت') : null;
  const code = mode === 'join' ? field('كود الدعوة (يعطيهولك المالك)') : null;
  const go1 = btn(mode === 'login' ? 'دخول' : 'سجل', async () => {
    const u = user.value.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(u)) return alert('الـusername: من 3 حتى 30 حرف إنجليزي صغير، أرقام أو . _ -');
    if (pass.value.length < 6) return alert('الـpassword قصير (6 حروف على الأقل)');
    if (shop && !shop.value.trim()) return alert('اكتب اسم الحانوت');
    if (code && !code.value.trim()) return alert('اكتب كود الدعوة');
    go1.disabled = true;
    try {
      if (mode === 'login') await run(sb.auth.signInWithPassword({ email: u + DOM, password: pass.value }));
      else {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) {
          const r = await run(sb.auth.signUp({ email: u + DOM, password: pass.value }));
          if (!r.session) throw new Error('لازم تطفي Confirm email في Supabase');
        }
        if (mode === 'new') await run(sb.rpc('create_shop', { p_name: shop.value.trim(), p_display: u }));
        else await run(sb.rpc('join_shop', { p_code: code.value.trim(), p_display: u }));
      }
      await boot();
    } catch (e) { alert(msg(e)); go1.disabled = false; }
  });
  if (mode === 'new') el('div', 'تولي المالك: تزيد السلعة، تلغي البيع، وتعطي الكود للخدام.', { className: 'note' });
}
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return authScreen();
  try {
    try { S.isAdmin = (await run(sb.rpc('is_admin'))) === true; } catch (e) { S.isAdmin = false; }
    const me = await run(sb.from('members').select('*').eq('user_id', session.user.id).maybeSingle());
    if (!me && !S.isAdmin) return authScreen('new', 'حسابك مازال ما عندوش حانوت. دير حانوت جديد، ولا اكتب كود الدعوة (تبويب "عندي كود").');
    S.me = me || { role: 'admin', shop_id: null, user_id: session.user.id };
    await loadData();
    subscribe();
    cart = []; page = 'sell';
    render();
  } catch (e) {
    if (e.kicked) return;
    view.replaceChildren();
    el('div', msg(e), { className: 'card' });
    btn('🔄 عاود', boot);
    btn('خروج', logout, view, 'gray');
  }
}
async function logout() {
  if (channel) { sb.removeChannel(channel); channel = null; }
  await sb.auth.signOut();
  S = { products: [], customers: [], sales: [], moves: [], members: [], invites: [], shop: null, me: null };
  authScreen();
}

// ===== 4. السلعة =====
function productForm(p = {}) {
  stopScan(); editing = true;
  view.replaceChildren();
  el('h3', p.id ? 'بدل السلعة' : 'سلعة جديدة');
  const code = field('Code-barres', p.code || '');
  btn('📷 سكاني الكود', () => scan(c => code.value = c), view, 'gray');
  const name = field('الاسم', p.name || '');
  const buy = field('سومة الشرا', p.buy ?? '', 'number');
  const sell = field('سومة البيع', p.sell ?? '', 'number');
  const qty = field('الكمية', p.qty ?? '', 'number');
  btn('💾 سجل', async () => {
    const ok = await act(async () => {
      const n = name.value.trim();
      if (!n) throw new Error('اكتب الاسم');
      const o = { code: code.value.trim(), name: n, buy: num(buy.value, 'الشرا'), sell: num(sell.value, 'البيع'), qty: num(qty.value, 'الكمية', true) };
      if (p.id) await run(sb.from('products').update(o).eq('id', p.id));
      else await run(sb.from('products').insert({ ...o, shop_id: S.me.shop_id }));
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
      if (!isOwner()) return;
      const r = el('div', null, { className: 'row' }, c);
      btn('بدل', () => productForm(p), r, 'gray');
      btn('امسح', async () => {
        if (confirm('تمسح ' + p.name + '؟') && await act(() => run(sb.from('products').delete().eq('id', p.id)))) {
          cart = cart.filter(x => x.id !== p.id); render();
        }
      }, r, 'red');
    });
  };
  q.oninput = draw; draw();
}

// ===== 5. البيع =====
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
    if (m.value === 'credit' && !who.value) return alert('خير الزبون');
    const method = m.value;
    const ok = await act(() => run(sb.rpc('create_sale', {
      p_items: cart.map(l => ({ product_id: l.id, n: l.n })),
      p_method: method,
      p_customer: method === 'credit' ? who.value : null,
    })));
    if (!ok) return;
    cart = [];
    if (method === 'baridi') return go('reports');
    render(); alert('تسجل البيع ✅');
  });
}

// ===== 6. الكريدي =====
const owe = b => b > 0 ? 'يسالك ' + money(b) : b < 0 ? 'راك مديولو ' + money(-b) : 'حسابو صافي (0)';
const balance = cid => S.moves.filter(x => x.customer === cid).reduce((a, x) => a + x.amount, 0);
function customersPage() {
  const name = field('اسم زبون جديد');
  const phone = field('نمرة التيليفون', '', 'tel');
  btn('➕ زيد زبون', async () => {
    if (await act(async () => {
      if (!name.value.trim()) throw new Error('اكتب الاسم');
      await run(sb.from('customers').insert({ shop_id: S.me.shop_id, name: name.value.trim(), phone: phone.value.trim() }));
    })) render();
  });
  el('div', 'المجموع اللي يسالك: ' + money(S.customers.reduce((a, c) => a + Math.max(0, balance(c.id)), 0)), { className: 'big' });
  S.customers.forEach(c => {
    const k = el('div', null, { className: 'card' });
    el('b', `${c.name} : ${owe(balance(c.id))}`, {}, k);
    S.moves.filter(x => x.customer === c.id).slice(-5).forEach(x =>
      el('div', `${new Date(x.date).toLocaleDateString('fr-FR')} · ${x.note} · ${money(Math.abs(x.amount))}`, {}, k));
    const r = el('div', null, { className: 'row' }, k);
    const move = (sign, note) => async () => {
      const v = prompt('شحال؟'); if (v === null) return;
      if (await act(async () => {
        const a = num(v, 'المبلغ'); if (!a) throw new Error('المبلغ لازم أكبر من 0');
        await run(sb.rpc('add_move', { p_customer: c.id, p_amount: sign * a, p_note: note }));
      })) render();
    };
    btn('دين', move(1, 'دين'), r, 'red');
    btn('خلص', move(-1, 'خلاص'), r);
    btn('واتساب', () => {
      let n = (c.phone || '').replace(/\D/g, '');
      if (/^0[567]\d{8}$/.test(n)) n = '213' + n.slice(1);
      if (!/^213[567]\d{8}$/.test(n)) return alert('النمرة ماشي صحيحة');
      window.open(`https://wa.me/${n}?text=` + encodeURIComponent(`سلام ${c.name}، تذكير: الكريدي تاعك ${money(Math.max(0, balance(c.id)))}. صحيت.`));
    }, r, 'gray');
    btn('تبديل الاسم والنمرة', async () => {
      const a = prompt('الاسم', c.name); if (!a || !a.trim()) return;
      const b = prompt('النمرة', c.phone); if (b === null) return;
      if (await act(() => run(sb.from('customers').update({ name: a.trim(), phone: b.trim() }).eq('id', c.id)))) render();
    }, k, 'gray');
    if (isOwner()) btn('امسح الزبون', async () => {
      if (balance(c.id) !== 0) return alert('ما تقدرش تمسحو والحساب ماشي 0');
      if (confirm('تمسح ' + c.name + '؟') && await act(() => run(sb.from('customers').delete().eq('id', c.id)))) render();
    }, k, 'gray');
  });
}

// ===== 7. التقارير =====
const names = { cash: 'كاش', credit: 'كريدي', baridi: 'BaridiMob' };
const qrImg = () => { try { return localStorage.getItem('karni_qr') || ''; } catch (e) { return ''; } };
function reportsPage() {
  const today = new Date().toDateString();
  const day = S.sales.filter(s => s.status === 'done' && new Date(s.doneAt || s.date).toDateString() === today);
  const profit = day.reduce((a, s) => a + s.items.reduce((b, x) => b + (x.sell - x.buy) * x.n, 0), 0);
  const c = el('div', null, { className: 'card' });
  el('b', 'اليوم', {}, c);
  el('div', 'البيع: ' + money(day.reduce((a, s) => a + s.total, 0)), {}, c);
  if (isOwner()) el('div', 'الربح: ' + money(profit), {}, c);
  Object.entries(names).forEach(([k, t]) => el('div', t + ': ' + money(day.filter(s => s.method === k).reduce((a, s) => a + s.total, 0)), {}, c));
  el('h3', 'آخر العمليات');
  if (isOwner() && S.sales.some(s => s.status === 'cancelled')) btn('🗑️ امسح كل الملغيين', async () => {
    if (confirm('تمسح كل العمليات الملغية؟ (ما يأثرش على الستوك ولا الأرباح)') && await act(() => run(sb.rpc('delete_cancelled')))) render();
  }, view, 'gray');
  S.sales.filter((s, i) => s.status === 'pending' || i < 50).forEach(s => {
    const k = el('div', null, { className: 'card' });
    el('b', `${money(s.total)} · ${names[s.method]} · ${{ done: '✅', pending: '⏳ يستنى', cancelled: '❌ ملغي' }[s.status]}`, {}, k);
    el('div', new Date(s.date).toLocaleString('fr-FR') + ' · ' + s.items.map(x => `${x.name}×${x.n}`).join('، '), {}, k);
    if (s.status === 'pending') {
      if (S.shop && S.shop.rip) {
        el('div', `${S.shop.name} · RIP: ${S.shop.rip}`, {}, k);
        btn('انسخ الـRIP', () => navigator.clipboard.writeText(S.shop.rip), k, 'gray');
      }
      if (qrImg()) el('img', null, { src: qrImg(), className: 'qr', alt: 'QR' }, k);
      if (isOwner()) btn('وصلني الخلاص (شفتو في حسابي)', async () => {
        if (await act(() => run(sb.rpc('confirm_sale', { p_id: s.id })))) render();
      }, k);
      else el('div', 'يستنى المالك يأكد الخلاص', {}, k);
    }
    if (s.status !== 'cancelled' && isOwner()) btn('ألغي', async () => {
      if (confirm('تلغي هذا البيع؟') && await act(() => run(sb.rpc('cancel_sale', { p_id: s.id })))) render();
    }, k, 'red');
  });
}

// ===== 8. الإعدادات =====
function readOld() { // يقرا الداتا القديمة (النسخة اللي كانت في التيليفون برك)
  return new Promise(ok => {
    let r;
    try { r = indexedDB.open('karni'); } catch (e) { return ok(null); }
    r.onupgradeneeded = () => r.transaction.abort(); // ما كانتش موجودة
    r.onerror = () => ok(null);
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('kv')) { db.close(); return ok(null); }
      const g = db.transaction('kv').objectStore('kv').get('state');
      g.onsuccess = () => { db.close(); ok(g.result || null); };
      g.onerror = () => { db.close(); ok(null); };
    };
  });
}
async function migrate(old) {
  let okP = 0, skipP = 0;
  for (const p of old.products || []) {
    try {
      await run(sb.from('products').insert({ shop_id: S.me.shop_id, code: p.code || '', name: String(p.name), buy: Math.max(0, +p.buy || 0), sell: Math.max(0, +p.sell || 0), qty: Math.max(0, Math.floor(+p.qty) || 0) }));
      okP++;
    } catch (e) { skipP++; }
  }
  let okC = 0;
  for (const c of old.customers || []) {
    const row = await run(sb.from('customers').insert({ shop_id: S.me.shop_id, name: String(c.name), phone: c.phone || '' }).select().single());
    const bal = (old.moves || []).filter(x => x.customer === c.id).reduce((a, x) => a + (+x.amount || 0), 0);
    if (bal) await run(sb.rpc('add_move', { p_customer: row.id, p_amount: bal, p_note: 'رصيد قديم' }));
    okC++;
  }
  if (old.settings && old.settings.rip && !(S.shop && S.shop.rip)) await run(sb.from('shops').update({ rip: String(old.settings.rip) }).eq('id', S.me.shop_id));
  try { localStorage.setItem('karni_migrated', '1'); } catch (e) {}
  return `تنقلو ${okP} سلعة (و${skipP} تخطاو) و${okC} زبون`;
}
function settingsPage() {
  editing = true;
  const sh = S.shop || {};
  const c = el('div', null, { className: 'card' });
  el('b', sh.name || '', {}, c);
  el('div', 'دورك: ' + (isOwner() ? 'مالك' : 'خدام') + ' · ' + (S.me.display_name || ''), {}, c);
  if (sh.expires_at) el('div', 'الـabonnement ينتهي: ' + new Date(sh.expires_at).toLocaleDateString('fr-FR'), {}, c);

  if (isOwner()) {
    const shop = field('اسم الحانوت', sh.name || '');
    const rip = field('الـRIP تاعك', sh.rip || '');
    const qr = field('صورة QR (تبقى في هذا التيليفون برك)', '', 'file');
    qr.accept = 'image/*';
    btn('💾 سجل', async () => {
      const f = qr.files[0];
      if (f) {
        if (f.size > 1500000) return alert('الصورة كبيرة بزاف');
        const img = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
        try { localStorage.setItem('karni_qr', img); } catch (e) { alert('ما قدرتش نسجل الصورة'); }
      }
      if (await act(() => run(sb.from('shops').update({ name: shop.value.trim() || sh.name, rip: rip.value.trim() }).eq('id', S.me.shop_id)))) alert('تسجل ✅');
    });

    el('h3', 'الخدامين');
    S.members.forEach(m => {
      const k = el('div', null, { className: 'card' });
      el('b', `${m.display_name || '—'} · ${m.role === 'owner' ? 'مالك' : 'عامل'}`, {}, k);
      if (m.role === 'staff') btn('🚫 إزالة العامل (يفقد الدخول)', async () => {
        if (confirm('تزيل ' + (m.display_name || 'العامل') + '؟ ما يقدرش يدخل مرة أخرى للحانوت.') && await act(() => run(sb.rpc('remove_member', { p_user: m.user_id })))) render();
      }, k, 'red');
    });
    S.invites.forEach(i => {
      const k = el('div', null, { className: 'card' });
      el('b', 'كود مازال ما استعملوش: ' + i.code, {}, k);
      btn('إلغاء الكود', async () => {
        if (await act(() => run(sb.rpc('revoke_invite', { p_code: i.code })))) render();
      }, k, 'gray');
    });
    btn('➕ كود دعوة جديد لخدام', async () => {
      let code;
      if (await act(async () => { code = await run(sb.rpc('create_invite')); })) {
        prompt('عطيو هذا الكود للخدام (يخدم مرة وحدة). انسخو:', code); render();
      }
    });
    el('div', 'الخدام يدير حساب من "عندي كود" ويكتب الكود.', { className: 'note' });

    readOld().then(old => {
      let done = false; try { done = localStorage.getItem('karni_migrated'); } catch (e) {}
      if (page !== 'settings' || done || !old || !((old.products || []).length || (old.customers || []).length)) return;
      el('h3', 'الداتا القديمة');
      el('div', `لقيت في هذا التيليفون ${(old.products || []).length} سلعة و${(old.customers || []).length} زبون من النسخة القديمة.`, { className: 'card' });
      btn('⬆️ انقلهم للحساب (مرة وحدة)', async () => {
        if (!confirm('تنقل السلع والزبائن وأرصدتهم؟ (سجل البيع القديم ما يتنقلش). دير هذا مرة وحدة برك.')) return;
        busy = true;
        try { const r = await migrate(old); busy = false; await loadData(); alert(r + ' ✅'); render(); }
        catch (e) { busy = false; await loadData().catch(() => {}); alert(msg(e)); render(); }
      });
    });
  }

  el('h3', 'Backup');
  btn('⬇️ Export (نسخة للقراءة)', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ shop: S.shop, products: S.products, customers: S.customers, moves: S.moves, sales: S.sales })], { type: 'application/json' }));
    a.download = 'karni-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, view, 'gray');
  btn('🚪 خروج', logout, view, 'red');
}

// ===== 9. التشغيل =====
function adminPage() {
  const box = el('div', 'جاري التحميل...', { className: 'note' });
  run(sb.rpc('admin_list_shops')).then(rows => {
    if (page !== 'admin') return;
    box.remove();
    el('div', `${rows.length} حانوت · ${rows.filter(r => !r.approved).length} ينتظر الموافقة`, { className: 'big' });
    rows.forEach(r => {
      const k = el('div', null, { className: 'card' + (r.approved ? '' : ' low') });
      el('b', `${r.name} · ${r.owner_name || '—'}`, {}, k);
      el('div', `${!r.approved ? '⏳ ينتظر الموافقة' : r.suspended ? '⛔ موقوف' : '✅ مفعل'} · عمال: ${r.staff_count} · ينتهي: ${new Date(r.expires_at).toLocaleDateString('fr-FR')}`, {}, k);
      const set = (args, ask) => async () => {
        if (ask && !confirm(ask)) return;
        if (await act(() => run(sb.rpc('admin_set_shop', { p_id: r.id, ...args })))) render();
      };
      const addFrom = (base, months) => { const d = new Date(Math.max(Date.now(), base)); d.setMonth(d.getMonth() + months); return d.toISOString(); };
      const row = el('div', null, { className: 'row' }, k);
      if (!r.approved) {
        btn('✅ موافقة (شهر)', set({ p_approved: true, p_expires: addFrom(Date.now(), 1) }), row, 'gray');
        btn('✅ موافقة (عام كامل)', set({ p_approved: true, p_expires: addFrom(Date.now(), 12) }), row);
      }
      else {
        btn('📅 زيد شهر', set({ p_expires: addFrom(Date.parse(r.expires_at), 1) }), row, 'gray');
        btn('📅 زيد عام', set({ p_expires: addFrom(Date.parse(r.expires_at), 12) }), row);
        btn(r.suspended ? '▶️ تشغيل' : '⏸️ إيقاف', set({ p_suspended: !r.suspended }, r.suspended ? '' : 'توقف ' + r.name + '؟'), row, r.suspended ? '' : 'gray');
        btn('🚫 سحب الموافقة', set({ p_approved: false }, 'تسحب الموافقة من ' + r.name + '؟'), k, 'red');
      }
      btn('🗑️ حذف الحانوت وحساباتو', async () => {
        if (!confirm('تمسح ' + r.name + ' نهائياً مع السلعة والمبيعات وكل الحسابات؟ ما ترجعش.')) return;
        if (prompt('للتأكيد اكتب اسم الحانوت بالضبط:') !== r.name) return alert('الاسم غلط، ما تمسحش والو');
        if (await act(() => run(sb.rpc('admin_delete_shop', { p_id: r.id })))) render();
      }, k, 'red');
    });
    btn('🔄 حدّث', () => render(), view, 'gray');
    btn('🚪 خروج', logout, view, 'red');
  }).catch(e => { box.textContent = msg(e); });
}
const pages = { sell: ['🛒 بيع', sellPage], products: ['📦 سلعة', productsPage], customers: ['👥 كريدي', customersPage], reports: ['📊 تقارير', reportsPage], settings: ['⚙️ إعدادات', settingsPage], admin: ['🛡️ إدارة', adminPage] };
function render() {
  if (!S.me) return;
  editing = false;
  view.replaceChildren();
  const nav = document.getElementById('nav');
  nav.replaceChildren();
  if (S.isAdmin) { // المسؤول يشوف لوحة التحكم برك
    page = 'admin';
    btn(pages.admin[0], () => render(), nav, 'on');
    return adminPage();
  }
  const sh0 = S.shop;
  if (sh0 && (!sh0.approved || sh0.suspended)) { // محظور: ينتظر موافقتك ولا موقوف
    el('div', sh0.suspended ? '⛔ حسابك موقوف. اتصل بمقدم التطبيق.' : '⏳ حسابك ينتظر موافقة مقدم التطبيق. لما يوافق، اضغط تحقق.', { className: 'card' });
    if (CONTACT) el('div', 'للتواصل: ' + CONTACT, { className: 'card' });
    btn('🔄 تحقق من جديد', async () => {
      try { await loadData(); } catch (e) { if (!e.kicked) alert(msg(e)); return; }
      if (S.shop && S.shop.approved && !S.shop.suspended) return render();
      alert(S.shop ? (S.shop.suspended ? 'الحساب موقوف' : 'مازال ما وافقوش على حسابك (approved = false)') : 'ما لقيتش الحانوت');
    });
    btn('🚪 خروج', logout, view, 'red');
    return;
  }
  Object.entries(pages).filter(([k]) => k !== 'admin' || S.isAdmin).forEach(([k, [t]]) => btn(t, () => go(k), nav, k === page ? 'on' : ''));
  const days = S.shop && S.shop.expires_at ? Math.ceil((Date.parse(S.shop.expires_at) - Date.now()) / 864e5) : null;
  if (days !== null && days <= 0) el('div', '⛔ الـabonnement منتهي: تقدر تشوف وتصدر الداتا برك. اتصل بالمسؤول باش يجدد.', { className: 'card low' });
  else if (days !== null && days <= 30) el('div', `⏰ الـabonnement ينتهي بعد ${days} يوم`, { className: 'card low' });
  pages[page][1]();
}
setInterval(() => { if (S.me && !busy && !document.hidden) loadData().then(softRender).catch(() => {}); }, 60000);
(async () => {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
  if (!window.supabase) { view.textContent = 'ما قدرتش نحمل المكتبة. تأكد من الانترنت وعاود.'; return; }
  authScreen();
  try { await boot(); } catch (e) {}
})();
