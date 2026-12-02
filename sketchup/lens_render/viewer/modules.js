// Lens - üst çubuktaki "Sahne" ve "Gruplar" modülleri.

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Sahne modülü (0.4.72, Özcan 02.12): iki tür sahne tek listede.
 * - SketchUp sahneleri: tıklanınca SketchUp o sahneye geçer (Lens kamerası izler). Lens'te silinmez.
 * - Lens sahneleri: SketchUp'ın sahne listesine geçmez; Lens'te eklenir, kartın sağ üstündeki
 *   kırmızı × ile silinir. Model kaydedilince .skp içinde saklanır. Tıklanınca SketchUp'ın
 *   bakışı o kameraya alınır (seçili SketchUp sahnesi değişmez).
 * Eski "Lens sahne N" SketchUp sahneleri "Lens'e taşı" ile Lens sahnesine çevrilir.
 */
export function initScenes({ send, isFollowing, setFollow, currentView, flash }) {
  let su = [];          // SketchUp sahneleri [{ name, cam, old_lens }]
  let lens = [];        // Lens sahneleri [{ name, cam }]
  let suSel = null;     // SketchUp'ta seçili sahne
  let lensSel = null;   // Lens'te seçili Lens sahnesi (varsa o öne çıkar)
  const box = $('sc-list');
  const listeners = [];
  const changed = () => { render(); listeners.forEach((cb) => cb()); };
  // Lens sahneleri varsa üstte (Özcan 02.12 "bunlar üstte"), SketchUp sahneleri altta.
  // SketchUp sahneleri üstte, Lens sahneleri altta (Özcan 02.12 "lenste açılanlar en alta açılsın").
  const all = () => [...su.map((s) => ({ ...s, kind: 'su' })), ...lens.map((s) => ({ ...s, kind: 'lens' }))];
  const selected = () => lensSel ?? suSel;

  function render() {
    if (!box) return;
    const items = all();
    box.innerHTML = items.length
      ? items.map((s, i) => `<button class="scene${s.name === selected() ? ' on' : ''}" data-i="${i}">${esc(s.name)}</button>`).join('')
      : '<div class="note">Bu modelde henüz sahne yok.</div>';
  }
  box?.addEventListener('click', (e) => {
    const b = e.target.closest('button.scene');
    const s = b && all()[Number(b.dataset.i)];
    if (s) go(s.name);
  });

  const saveLens = () => send({ t: 'lscenes', list: lens });
  const uniqueName = (base) => {
    const taken = new Set([...su, ...lens].map((s) => s.name));
    if (base && !taken.has(base)) return base;
    let n = 1;
    const root = base || 'Lens sahne';
    while (taken.has(base ? `${root} (${n + 1})` : `${root} ${n}`)) n++;
    return base ? `${root} (${n + 1})` : `${root} ${n}`;
  };

  function go(name) {
    const l = lens.find((s) => s.name === name);
    if (!isFollowing()) setFollow(true);
    if (l) {
      send({ t: 'camera_set', cam: l.cam });
      lensSel = name;
    } else {
      if (!su.some((s) => s.name === name)) return;
      send({ t: 'scene_go', name });
      suSel = name;
      lensSel = null;
    }
    changed();
  }

  // Yeşil +: Lens sahnesi ekler (SketchUp'a sahne eklemez).
  function add(given) {
    const input = $('sc-name');
    const typed = typeof given === 'string' ? given : (input?.value || '').trim();
    const name = uniqueName(typed.slice(0, 64));
    lens.push({ name, cam: currentView() });
    lensSel = name;
    if (input) input.value = '';
    saveLens();
    flash('Lens sahnesi eklendi.');
    changed();
    return name;
  }

  function remove(name) {
    const i = lens.findIndex((s) => s.name === name);
    if (i < 0) return;
    lens.splice(i, 1);
    if (lensSel === name) lensSel = null;
    saveLens();
    flash(`"${name}" silindi.`);
    changed();
  }

  // Eski "Lens sahne N" SketchUp sahnesini Lens'e taşı: eklenti kamerasını yollar, SketchUp'tan siler.
  const move = (name) => { if (su.some((s) => s.name === name && s.old_lens)) send({ t: 'scene_move', name }); };
  // Lens sahnesini SketchUp'a taşı (Özcan 02.12 "yukarı ok upload gibi"): SketchUp'ta o bakışla sahne açılır,
  // Lens listesinden çıkar. Elle basılmadıkça Lens sahneleri SketchUp'a geçmez.
  function up(name) {
    const i = lens.findIndex((s) => s.name === name);
    if (i < 0) return;
    const [s] = lens.splice(i, 1);
    if (lensSel === name) lensSel = null;
    send({ t: 'scene_add', name: s.name, cam: s.cam });
    saveLens();
    flash(`"${name}" SketchUp'a taşındı.`);
    changed();
  }

  $('sc-add')?.addEventListener('click', () => add());
  $('sc-name')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });

  render();
  return {
    update(msg) {
      su = Array.isArray(msg.list) ? msg.list : [];
      const sel = msg.selected ?? null;
      if (sel !== suSel) lensSel = null; // SketchUp'ta başka sahneye geçildi
      suSel = sel;
      changed();
    },
    setLens(list) {
      lens = Array.isArray(list) ? list.filter((s) => s && typeof s.name === 'string' && s.cam) : [];
      if (lensSel && !lens.some((s) => s.name === lensSel)) lensSel = null;
      changed();
    },
    moved(name, cam) {
      if (!cam) return;
      su = su.filter((s) => s.name !== name); // SketchUp'tan silindi (liste birazdan eklentiden de gelir)
      // Aynı adlı başka bir Lens sahnesi varsa taşınan "(2)" gibi yeni adla eklenir; aynı kamera ise tekrar eklenmez.
      const same = lens.find((s) => s.name === name && JSON.stringify(s.cam) === JSON.stringify(cam));
      const nm = same ? same.name : uniqueName(name);
      if (!same) lens.push({ name: nm, cam });
      lensSel = nm;
      saveLens();
      flash(`"${name}" Lens'e taşındı.`);
      changed();
    },
    go, add, remove, move, up,
    onChange: (cb) => listeners.push(cb),
    get list() { return all(); },
    get lensList() { return lens; },
    get selected() { return selected(); },
  };
}

/**
 * Lens grupları: Lens'in sahneye kattığı nesneler türüne göre gruplanır ve
 * buradan gösterilip gizlenir. Aydınlatma ve kütüphane modülleri geldikçe
 * kendi öğelerini register() ile ekler.
 */
export function initGroups() {
  const groups = [];
  const box = $('gr-list');

  function render() {
    box.innerHTML = groups.map((g, gi) => {
      const items = g.items;
      const on = items.filter((it) => it.get()).length;
      const head = `<label class="grp-head"><input type="checkbox" data-g="${gi}" ${items.length && on === items.length ? 'checked' : ''} ${items.length ? '' : 'disabled'}> <b>${esc(g.label)}</b> <span class="cnt">${items.length ? `${on}/${items.length}` : ''}</span></label>`;
      const body = items.length
        ? items.map((it, ii) => `<label class="chk grp-item"><input type="checkbox" data-g="${gi}" data-i="${ii}" ${it.get() ? 'checked' : ''}> ${esc(it.label)}</label>`).join('')
        : `<div class="note grp-item">${esc(g.empty || 'Henüz öğe yok.')}</div>`;
      return `<div class="grp">${head}${body}</div>`;
    }).join('');
  }

  box.addEventListener('change', (e) => {
    const el = e.target;
    const g = groups[Number(el.dataset.g)];
    if (!g) return;
    if (el.dataset.i === undefined) for (const it of g.items) { if (it.get() !== el.checked) it.set(el.checked); }
    else g.items[Number(el.dataset.i)].set(el.checked);
    render();
  });

  return {
    group(key, label, empty) {
      let g = groups.find((x) => x.key === key);
      if (!g) { g = { key, label, empty, items: [] }; groups.push(g); }
      return g;
    },
    register(key, item) { this.group(key, key).items.push(item); render(); },
    refresh: render,
    get groups() { return groups; },
  };
}
