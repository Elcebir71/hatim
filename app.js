import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getDatabase, ref, onValue, set, update, remove, runTransaction } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const TOTAL = 604; // pages in the mushaf
const $ = id => document.getElementById(id);
const norm = s => (s || '').trim().toLowerCase();
const todayStr = () => new Date().toLocaleDateString('sv');
const myName = () => $('myname').value.trim();

let db = null, round = 1, A = {}, logs = [], loaded = false;

function el(tag, cls, text){ const e = document.createElement(tag); if(cls) e.className = cls; if(text != null) e.textContent = text; return e; }
function toast(msg){ const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2800); }
const rid = () => Date.now() + '_' + Math.random().toString(36).slice(2, 6);

try{ const s = localStorage.getItem('hatim-name'); if(s) $('myname').value = s; }catch(e){}
$('myname').addEventListener('input', () => {
  $('myname').classList.remove('need');
  try{ localStorage.setItem('hatim-name', myName()); }catch(e){}
  render();
});
[1, 5, 10, 20].forEach(n => {
  const c = el('button', 'chip', n === 20 ? '1 cüz' : n + ' sayfa'); c.type = 'button';
  c.addEventListener('click', () => { $('count').value = n; });
  $('chips').appendChild(c);
});

// surahs with their first page in the Diyanet mushaf (printed page numbers); "+" = starts below the end of the previous surah
// page data: github.com/alperenugus/Kuran (CC BY 4.0)
const SURAHS = `Fâtiha 1, Bakara 1+, Âl-i İmrân 49, Nisâ 76, Mâide 105+, En'âm 127, A'râf 150, Enfâl 176, Tevbe 186, Yûnus 207,
Hûd 220+, Yûsuf 234+, Ra'd 248, İbrâhim 254+, Hicr 261, Nahl 266+, İsrâ 281, Kehf 292+, Meryem 304, Tâhâ 311+,
Enbiyâ 321, Hac 331, Mü'minûn 341, Nûr 349, Furkân 358+, Şuarâ 366, Neml 376, Kasas 384+, Ankebût 395+, Rûm 403+,
Lokmân 410, Secde 414, Ahzâb 417, Sebe' 427, Fâtır 433+, Yâsîn 439+, Sâffât 445, Sâd 452, Zümer 457+, Mü'min 466+,
Fussilet 476, Şûrâ 482, Zuhruf 488+, Duhân 495, Câsiye 498, Ahkâf 501+, Muhammed 506, Fetih 510, Hucurât 514+, Kâf 517,
Zâriyât 519+, Tûr 522+, Necm 525, Kamer 527+, Rahmân 530+, Vâkıa 533+, Hadîd 536+, Mücâdele 541, Haşr 544+, Mümtehine 548,
Saf 550+, Cuma 552, Münâfikûn 553+, Teğâbün 555, Talâk 557, Tahrîm 559, Mülk 561, Kalem 563+, Hâkka 565+, Meâric 567+,
Nûh 569+, Cin 571, Müzzemmil 573, Müddessir 574+, Kıyâme 576+, İnsan 577+, Mürselât 579+, Nebe' 581, Nâziât 582+, Abese 584,
Tekvîr 585+, İnfitâr 586+, Mutaffifîn 587, İnşikâk 588+, Bürûc 589+, Târık 590+, A'lâ 591, Gâşiye 591+, Fecr 592+, Beled 593+,
Şems 594+, Leyl 595, Duhâ 595+, İnşirâh 596+, Tîn 596+, Alak 597+, Kadir 598, Beyyine 598+, Zilzâl 599, Âdiyât 599+,
Kâria 600, Tekâsür 600+, Asr 601, Hümeze 601+, Fîl 601+, Kureyş 602, Mâûn 602+, Kevser 602+, Kâfirûn 603, Nasr 603+,
Tebbet 603+, İhlâs 604, Felak 604+, Nâs 604+`.split(/,\s*/).map(s => { const m = s.match(/^(.+) (\d+)(\+?)$/); return {name: m[1], page: +m[2], mid: m[3] === '+'}; });
const lastSurah = p => SURAHS.filter(s => s.page <= p).pop().name;
const firstSurah = p => (SURAHS.find(s => s.page === p && !s.mid) || SURAHS.filter(s => s.page < p).pop()).name;

// the 14 prostration verses (tilavet secdesi) by page
const SECDE = {175: "A'râf 206", 250: "Ra'd 15", 271: "Nahl 50", 292: "İsrâ 109", 308: "Meryem 58", 333: "Hac 18", 364: "Furkân 60", 378: "Neml 26", 415: "Secde 15", 453: "Sâd 24", 479: "Fussilet 38", 527: "Necm 62", 589: "İnşikâk 21", 597: "Alak 19"};
const secdeIn = (from, to) => Object.keys(SECDE).map(Number).filter(p => p >= from && p <= to);
const secdeText = p => p + '. sayfa (' + SECDE[p] + ')';
// alloc.secde[page]: false = page read, prostration still to do; true = done
const secdeWaiting = a => secdeIn(a.start, a.start + (a.read || 0) - 1).filter(p => a.secde && a.secde[p] === false);

const len = a => a.end - a.start + 1;
const isMine = a => myName() !== '' && norm(a.name) === norm(myName());
const allocsOf = (all, r) => Object.values(all).filter(a => a && a.round === r).sort((x, y) => x.start - y.start);
const allocs = () => allocsOf(A, round);

// may this person take more pages? returns the unread count if not, otherwise 0
// blocked while a take of more than FREE_LIMIT pages is unfinished, or while more than FREE_LIMIT pages in total are unread
const FREE_LIMIT = 5;
function blockedBy(all, r, name){
  const takes = {}; let unread = 0;
  allocsOf(all, r).filter(a => norm(a.name) === norm(name)).forEach(a => {
    const k = String(a.id).replace(/_\d+$/, ''), t = takes[k] || (takes[k] = {size: 0, left: 0}); // one take can be split over several ranges
    const left = Math.max(0, len(a) - (a.read || 0));
    t.size += len(a); t.left += left; unread += left;
  });
  return unread > FREE_LIMIT || Object.values(takes).some(t => t.size > FREE_LIMIT && t.left > 0) ? unread : 0;
}

function pageStates(){ // 0 free, 1 taken, 2 read, 3 mine unread
  const st = new Array(TOTAL + 2).fill(0);
  allocs().forEach(a => { for(let p = a.start; p <= a.end; p++){ const read = p < a.start + (a.read || 0); st[p] = read ? 2 : (isMine(a) ? 3 : 1); } });
  return st;
}
function freeRanges(all, r){
  const used = new Array(TOTAL + 2).fill(false);
  allocsOf(all, r).forEach(a => { for(let p = a.start; p <= a.end; p++) used[p] = true; });
  const out = []; let s = 0;
  for(let p = 1; p <= TOTAL + 1; p++){
    if(p <= TOTAL && !used[p]){ if(!s) s = p; }
    else if(s){ out.push([s, p - 1]); s = 0; }
  }
  return out;
}

const takeHint = $('takeBtn').closest('.card').querySelector('.hint');
const takeHintText = 'Sayfalar sıradaki boş yerden otomatik verilir. ' + FREE_LIMIT + ' sayfadan fazla alırsan, yenisini almadan önce onları bitirmen gerekir.';
function render(){
  const st = pageStates();
  const cls = ['s-free', 's-taken', 's-read', 's-mine'];
  const strip = $('strip'); strip.textContent = '';
  let p = 1;
  while(p <= TOTAL){ let q = p; while(q + 1 <= TOTAL && st[q + 1] === st[p]) q++; const seg = el('i', cls[st[p]]); seg.style.width = ((q - p + 1) / TOTAL * 100) + '%'; strip.appendChild(seg); p = q + 1; }
  let read = 0, free = 0; for(let i = 1; i <= TOTAL; i++){ if(st[i] === 2) read++; if(st[i] === 0) free++; }
  const rl = logs.filter(l => l.round === round);
  $('roundlabel').textContent = 'Hatim #' + round;
  $('st-read').textContent = read; $('st-free').textContent = free; $('st-left').textContent = TOTAL - read - free; // taken but not read yet
  $('allDone').hidden = read < TOTAL;
  const wait = myName() ? blockedBy(A, round, myName()) : 0;
  $('takeBtn').disabled = wait > 0;
  takeHint.textContent = wait ? 'Önce elindeki ' + wait + ' sayfayı bitir, sonra yeni sayfa alabilirsin. Okuyamayacaksan aşağıdan "Kalanını bırak"a bas.' : takeHintText;
  renderMine(); renderPeople(); renderLog(rl);
}

// online mushaf with the same page numbers; it shows Fâtiha separately as page 0, here Fâtiha belongs to page 1
const readUrl = p => 'https://kuran.hayrat.com.tr/kuran-oku/?sayfa=' + (p === 1 ? 0 : p);
function addSecdeWaiting(c, a){
  secdeWaiting(a).forEach(p => {
    const w = el('div', 'secde wait'); w.appendChild(el('span', '', '۩ Tilavet secdesi bekliyor: ' + secdeText(p)));
    const ok = el('button', 'btn sm', 'Yaptım'); ok.type = 'button'; ok.disabled = !loaded;
    ok.addEventListener('click', () => secdeDone(a.id, [p])); w.appendChild(ok); c.appendChild(w);
  });
}
let oldOpen = false; // keeps the list open when live data redraws the page
function renderMine(){
  const box = $('mine'); box.textContent = '';
  const list = allocs().filter(isMine);
  if(!list.length){ box.appendChild(el('div', 'empty', myName() ? 'Henüz sayfa almadın. Yukarıdan bir sayı seç.' : 'Önce adını yaz, sonra sayfa al.')); return; }
  // finished pages are not listed one by one: only the total and the surah of the last page read
  const done = list.filter(a => (a.read || 0) >= len(a));
  if(done.length){
    const started = list.filter(a => a.read > 0), when = a => a.readTs || a.ts || 0;
    const last = started.reduce((x, y) => when(y) >= when(x) ? y : x);
    const c = el('div', 'mine sum'), top = el('div', 'top');
    top.appendChild(el('span', 'rng', 'Toplam okunan'));
    top.appendChild(el('span', 'total', started.reduce((n, a) => n + a.read, 0) + ' sayfa'));
    c.append(top, el('div', 'sure', 'Son okunan sure: ' + lastSurah(last.start + last.read - 1)));
    done.forEach(a => addSecdeWaiting(c, a));
    const old = el('details', 'old'), ul = el('ul');
    old.open = oldOpen; old.addEventListener('toggle', () => { oldOpen = old.open; });
    old.appendChild(el('summary', '', 'Önceki sayfalarımı göster (' + done.length + ')'));
    done.forEach(a => {
      const li = el('li'), s1 = firstSurah(a.start), s2 = lastSurah(a.end);
      li.append(el('b', '', a.start === a.end ? String(a.start) : a.start + '–' + a.end), el('span', '', s1 === s2 ? s1 : s1 + ' → ' + s2), el('span', 'n', len(a) + ' sayfa'));
      ul.appendChild(li);
    });
    old.appendChild(ul); c.appendChild(old);
    box.appendChild(c);
  }
  list.filter(a => !done.includes(a)).forEach(a => {
    const L = len(a), r = a.read || 0;
    const c = el('div', 'mine');
    const top = el('div', 'top');
    top.appendChild(el('span', 'rng', 'Sayfa ' + (L === 1 ? a.start : a.start + '–' + a.end)));
    top.appendChild(el('span', 'cnt', r + ' / ' + L + ' okundu'));
    c.appendChild(top);
    const s1 = firstSurah(a.start), s2 = lastSurah(a.end);
    c.appendChild(el('div', 'sure', s1 === s2 ? 'Sure: ' + s1 : 'Başlangıç: ' + s1 + ' · Bitiş: ' + s2));
    const ahead = secdeIn(a.start + r, a.end);
    if(ahead.length) c.appendChild(el('div', 'secde', '۩ Secde ayeti var: ' + ahead.map(secdeText).join(', ')));
    addSecdeWaiting(c, a);
    const mb = el('div', 'mbar'); const f = el('i'); f.style.width = (r / L * 100) + '%'; mb.appendChild(f); c.appendChild(mb);
    const next = a.start + r; // first unread page
    const go = el('a', 'oku', '📖 Oku / dinle: ' + next + '. sayfadan ' + (r ? 'devam et' : 'başla'));
    go.href = readUrl(next); go.target = '_blank'; go.rel = 'noopener'; c.appendChild(go);
    go.addEventListener('click', () => startReading(a.id));
    const row = el('div', 'btns');
    [['−1', -1], ['+1', 1], ['+5', 5], ['+10', 10]].forEach(([lbl, d]) => {
      const b = el('button', 'btn sm ghost', lbl); b.type = 'button'; b.disabled = !loaded || (d < 0 && r <= 0) || (d > 0 && r >= L);
      b.addEventListener('click', () => d > 1 && r + d >= L ? confirmFinish(a.id) : addPages(a.id, d)); row.appendChild(b);
    });
    const all = el('button', 'btn sm', 'Hepsi bitti'); all.type = 'button'; all.disabled = !loaded;
    all.addEventListener('click', () => confirmFinish(a.id)); row.appendChild(all);
    const rel = el('button', 'btn sm warn', 'Kalanını bırak'); rel.type = 'button'; rel.disabled = !loaded;
    rel.addEventListener('click', () => release(a.id)); row.appendChild(rel);
    c.appendChild(row);
    box.appendChild(c);
  });
}

function renderPeople(){
  const people = new Map();
  const get = name => { const k = norm(name); if(!people.has(k)) people.set(k, {name, got: 0, read: 0}); return people.get(k); };
  allocs().forEach(a => { const p = get(a.name); p.got += len(a); p.read += a.read || 0; });
  const box = $('people'); box.textContent = '';
  if(!people.size){ box.appendChild(el('div', 'empty', 'Henüz kimse sayfa almadı. İlk alan sen ol.')); return; }
  const tb = el('table'), hr = el('tr');
  [['İsim', ''], ['Aldığı', 'n'], ['Okuduğu', 'n'], ['Okunacak', 'n']].forEach(([x, c]) => hr.appendChild(el('th', c, x)));
  tb.appendChild(hr);
  [...people.values()].sort((a, b) => b.read - a.read).forEach(p => {
    const r = el('tr');
    r.appendChild(el('td', '', p.name));
    r.appendChild(el('td', 'n', String(p.got)));
    r.appendChild(el('td', 'n', String(p.read)));
    const left = p.got - p.read;
    r.appendChild(el('td', 'n' + (left > 0 ? ' todo' : ''), String(left)));
    tb.appendChild(r);
  });
  box.appendChild(tb);
}

function renderLog(rl){
  const ul = $('log'); ul.textContent = '';
  const items = rl.slice().sort((a, b) => b.ts - a.ts).slice(0, 12);
  if(!items.length){ ul.appendChild(el('li', 'empty', 'Henüz kayıt yok.')); return; }
  items.forEach(l => {
    const li = el('li'); li.appendChild(el('span', '', l.name + ' · ' + (l.pages > 0 ? '+' : '') + l.pages + ' sayfa'));
    const d = new Date(l.ts);
    const lab = l.date === todayStr() ? 'bugün ' : d.toLocaleDateString('tr-TR', {day: 'numeric', month: 'short'}) + ' ';
    li.appendChild(el('span', 't', lab + d.toLocaleTimeString('tr-TR', {hour: '2-digit', minute: '2-digit'})));
    ul.appendChild(li);
  });
}

// ---- writes ----
$('takeBtn').addEventListener('click', claim);
async function claim(){
  const n = myName();
  if(!n){ $('myname').classList.add('need'); $('myname').focus(); toast('Önce adını yaz'); return; }
  if(!loaded){ toast('Bağlantı henüz hazır değil'); return; }
  let want = Math.floor(Number($('count').value));
  if(!(want >= 1)){ toast('Kaç sayfa alacağını yaz'); return; }
  want = Math.min(want, TOTAL);
  const base = rid(), r = round, ts = Date.now(); let wait = 0;
  try{
    // atomic: the free pages are computed inside the transaction, so two people can never get the same pages
    const res = await runTransaction(ref(db, 'alloc'), cur => {
      const all = cur || {};
      wait = blockedBy(all, r, n); if(wait) return; // unread pages left: abort
      let left = want, i = 0; const out = Object.assign({}, all);
      for(const [s, e] of freeRanges(all, r)){
        if(left <= 0) break;
        const take = Math.min(left, e - s + 1), id = base + '_' + i++;
        out[id] = {id, name: n, start: s, end: s + take - 1, read: 0, round: r, ts};
        left -= take;
      }
      if(i === 0) return; // nothing free: abort
      return out;
    });
    if(res.committed){
      const mine = Object.values(res.snapshot.val() || {}).filter(a => a && String(a.id).startsWith(base + '_'));
      const pages = mine.flatMap(a => secdeIn(a.start, a.end)).sort((x, y) => x - y);
      if(pages.length) openSecde('Secde ayeti var', 'Aldığın sayfalarda secde ayeti var: ' + pages.map(secdeText).join(', ') + '. Okuduğunda tilavet secdesi yapman gerekiyor.', null);
    }
    toast(res.committed ? 'Sayfalar sana verildi' : wait ? 'Önce elindeki ' + wait + ' sayfayı bitir' : 'Boş sayfa kalmadı');
  }catch(e){ toast('Kaydedilemedi, tekrar dene'); }
}
async function addPages(id, delta){
  const a = A[id]; if(!a || !isMine(a)) return;
  const next = Math.max(0, Math.min(len(a), (a.read || 0) + delta)), d = next - (a.read || 0);
  if(!d) return;
  try{
    const change = {read: next};
    if(d > 0) change.readTs = Date.now(); // used to find the last page read
    const secde = d > 0 ? secdeIn(a.start + next - d, a.start + next - 1) : []; // prostration pages read in this step
    secde.forEach(p => { change['secde/' + p] = false; });
    if(d < 0) secdeIn(a.start + next, a.end).forEach(p => { change['secde/' + p] = null; }); // unread again: forget the answer
    await update(ref(db, 'alloc/' + id), change);
    await set(ref(db, 'log/' + rid()), {name: a.name, pages: d, date: todayStr(), round, ts: Date.now()});
    if(next >= len(a)) toast('Bitti, Allah kabul etsin');
    if(secde.length) openSecde('Tilavet secdesi yaptın mı?', 'Okuduğun yerde secde ayeti vardı: ' + secde.map(secdeText).join(', ') + '.', () => secdeDone(id, secde));
  }catch(e){ toast('Kaydedilemedi, tekrar dene'); }
}
async function secdeDone(id, pages){
  const a = A[id]; if(!a || !isMine(a)) return;
  const change = {}; pages.forEach(p => { if(a.secde && a.secde[p] === false) change['secde/' + p] = true; });
  if(!Object.keys(change).length) return;
  try{ await update(ref(db, 'alloc/' + id), change); toast('Allah kabul etsin'); }
  catch(e){ toast('Kaydedilemedi, tekrar dene'); }
}
async function release(id){
  const a = A[id]; if(!a || !isMine(a)) return;
  try{
    if((a.read || 0) <= 0) await remove(ref(db, 'alloc/' + id));
    else await update(ref(db, 'alloc/' + id), {end: a.start + a.read - 1});
    toast('Kalan sayfalar bırakıldı');
  }catch(e){ toast('Kaydedilemedi, tekrar dene'); }
}

// ---- "Okudun mu?" after coming back from the online mushaf ----
// the other site cannot tell us what was read, so we remember that "Oku" was tapped and ask on return
const READ_KEY = 'hatim-reading';
let roundKnown = false; // do not judge an old entry before the round number has arrived
let reading = null, wasAway = true; // wasAway starts true: the phone may have closed and reloaded this page meanwhile
try{ reading = localStorage.getItem(READ_KEY); }catch(e){}
function setReading(id){
  reading = id;
  try{ if(id) localStorage.setItem(READ_KEY, id); else localStorage.removeItem(READ_KEY); }catch(e){}
}
function startReading(id){ setReading(id); wasAway = false; }

const ask = el('div', 'ask'); ask.hidden = true;
const askBox = el('div', 'askbox'); askBox.setAttribute('role', 'dialog'); askBox.setAttribute('aria-modal', 'true'); askBox.setAttribute('aria-labelledby', 'askTitle');
const askTitle = el('h2', '', 'Okudun mu?'); askTitle.id = 'askTitle';
const askLabel = el('label', 'lbl'); askLabel.htmlFor = 'askTo';
const askTo = el('select', 'field'); askTo.id = 'askTo';
const askBtns = el('div', 'btns');
const askYes = el('button', 'btn', 'Evet, okudum'), askNo = el('button', 'btn ghost', 'Hayır, okumadım'); askYes.type = askNo.type = 'button';
askBtns.append(askYes, askNo); askBox.append(askTitle, askLabel, askTo, askBtns); ask.appendChild(askBox); document.body.appendChild(ask);

// second dialog: tells about a prostration verse (onYes = null) or asks whether the prostration was done
const sec = el('div', 'ask'); sec.hidden = true;
const secBox = el('div', 'askbox'); secBox.setAttribute('role', 'dialog'); secBox.setAttribute('aria-modal', 'true'); secBox.setAttribute('aria-labelledby', 'secTitle');
const secTitle = el('h2'); secTitle.id = 'secTitle';
const secText = el('p', 'asktext'), secBtns = el('div', 'btns');
const secYes = el('button', 'btn'), secNo = el('button', 'btn ghost', 'Henüz yapmadım'); secYes.type = secNo.type = 'button';
secBtns.append(secYes, secNo); const secHow = el('details', 'how'), secSteps = el('ol');
secHow.appendChild(el('summary', '', 'Tilavet secdesi nasıl yapılır?'));
['Abdestli olmak, üstünün başının temiz ve avret yerlerinin örtülü olması şarttır.',
 'Tilavet secdesi niyetiyle kıbleye dönülür. Eller kaldırılmadan "Allâhüekber" denip secdeye varılır.',
 'Secdede üç kere "Sübhâne rabbiye\'l-a\'lâ" denir.',
 '"Allâhüekber" denerek kalkılır. Kalkarken "Gufrâneke rabbenâ ve ileyke\'l-masîr" demek müstehaptır.'].forEach(t => secSteps.appendChild(el('li', '', t)));
secHow.append(secSteps, el('p', '', 'Ayaktan secdeye inmek ve secdeden sonra ayağa kalkmak müstehaptır. Hemen yapmak zorunlu değildir, ama mümkünse o anda yapılması uygundur. Arabada giden kişi ima ile yapabilir.'));
secBox.append(secTitle, secText, secHow, secBtns); sec.appendChild(secBox); document.body.appendChild(sec);
let secOnYes = null, secOnNo = null;
function openSecde(title, text, onYes){
  secTitle.textContent = '۩ ' + title; secText.textContent = text; secOnYes = onYes;
  secYes.textContent = onYes ? 'Evet, yaptım' : 'Tamam'; secNo.hidden = !onYes; secNo.textContent = 'Henüz yapmadım'; secHow.hidden = false;
  secOnNo = () => toast('Kartında hatırlatma olarak duracak');
  secHow.open = false; sec.hidden = false; secYes.focus();
}
secYes.addEventListener('click', () => { sec.hidden = true; if(secOnYes) secOnYes(); askIfBack(); });
secNo.addEventListener('click', () => { sec.hidden = true; if(secOnNo) secOnNo(); askIfBack(); });
// finishing cannot be undone, so ask first (same dialog, other texts)
function confirmFinish(id){
  const a = A[id]; if(!a || !isMine(a)) return;
  const from = a.start + (a.read || 0), n = a.end - from + 1; if(n < 1) return;
  secTitle.textContent = 'Hepsini okudun mu?';
  secText.textContent = (n === 1 ? from + '. sayfa' : from + '–' + a.end + ' arası ' + n + ' sayfa') + ' okundu olarak işaretlenecek. Bu sonradan geri alınamaz.';
  secHow.hidden = true; secNo.hidden = false; secYes.textContent = 'Evet, okudum'; secNo.textContent = 'Vazgeç'; secOnNo = null;
  secOnYes = () => { const b = A[id]; if(b) addPages(id, a.end - b.start + 1 - (b.read || 0)); };
  sec.hidden = false; secNo.focus();
}

function askIfBack(){
  if(!sec.hidden || !reading || !wasAway || !loaded || !roundKnown || !ask.hidden || document.hidden) return;
  const a = A[reading];
  if(!a || a.round !== round || (a.read || 0) >= len(a)){ setReading(null); return; } // released, finished or an old round
  if(!isMine(a)) return;
  const from = a.start + (a.read || 0);
  askLabel.textContent = from + '. sayfadan okumaya başlamıştın. Hangi sayfanın sonuna kadar okudun?';
  askTo.textContent = '';
  for(let p = from; p <= a.end; p++){ const o = el('option', '', p + '. sayfa (' + (p - from + 1) + ' sayfa okudum)'); o.value = p; askTo.appendChild(o); }
  ask.hidden = false; askYes.focus();
}
askYes.addEventListener('click', () => {
  const id = reading, a = A[id], to = Number(askTo.value);
  ask.hidden = true; setReading(null);
  if(!a) return;
  const d = to - a.start + 1 - (a.read || 0); // counted from the current value, so pages marked elsewhere are not added twice
  if(d > 0) addPages(id, d);
});
askNo.addEventListener('click', () => { ask.hidden = true; setReading(null); });
document.addEventListener('visibilitychange', () => { if(document.hidden) wasAway = true; else askIfBack(); });
addEventListener('blur', () => { wasAway = true; });
addEventListener('focus', askIfBack);
addEventListener('pageshow', e => { if(e.persisted){ wasAway = true; askIfBack(); } });

// ---- new round: old entries are ignored by round number ----
// the reset button and the activity log are only shown on the admin address (#yonetici); this hides them, it is not real security
const syncAdmin = () => { $('adminFoot').hidden = $('logCard').hidden = location.hash !== '#yonetici'; };
syncAdmin(); addEventListener('hashchange', syncAdmin);
$('resetBtn').addEventListener('click', () => { $('resetConfirm').hidden = false; });
$('resetNo').addEventListener('click', () => { $('resetConfirm').hidden = true; });
$('resetYes').addEventListener('click', async () => {
  try{ await set(ref(db, 'meta/round'), round + 1); $('resetConfirm').hidden = true; toast('Yeni hatim başladı'); }
  catch(e){ toast('Kaydedilemedi, tekrar dene'); }
});

// ---- live data ----
render();
if(String(firebaseConfig.apiKey).startsWith('PASTE')){
  toast('firebase-config.js henüz doldurulmadı');
}else{
  db = getDatabase(initializeApp(firebaseConfig));
  const timer = setTimeout(() => { if(!loaded) toast('Bağlantı kurulamadı. Sayfayı yenile.'); }, 10000);
  onValue(ref(db, 'meta/round'), s => { round = s.val() || 1; roundKnown = true; render(); askIfBack(); });
  onValue(ref(db, 'alloc'), s => { A = s.val() || {}; loaded = true; clearTimeout(timer); render(); askIfBack(); });
  onValue(ref(db, 'log'), s => { logs = Object.values(s.val() || {}).filter(x => x && typeof x.pages === 'number'); render(); });
}
