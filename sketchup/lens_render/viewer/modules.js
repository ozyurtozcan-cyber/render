// Lens - sahneler (sol alttaki sahne paneli scene_stage.js'te çizer) ve Lens grupları kaydı (sağ sütun düğmeleri).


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
  let sinir = 200;      // en çok Lens sahnesi (eklenti söyler; 0.4.98)
  let suSel = null;     // SketchUp'ta seçili sahne
  let lensSel = null;   // Lens'te seçili Lens sahnesi (varsa o öne çıkar)
  const listeners = [];
  const changed = () => listeners.forEach((cb) => cb());
  // Lens sahneleri varsa üstte (Özcan 02.12 "bunlar üstte"), SketchUp sahneleri altta.
  // SketchUp sahneleri üstte, Lens sahneleri altta (Özcan 02.12 "lenste açılanlar en alta açılsın").
  const all = () => [...su.map((s) => ({ ...s, kind: 'su' })), ...lens.map((s) => ({ ...s, kind: 'lens' }))];
  const selected = () => lensSel ?? suSel;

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
    const typed = typeof given === 'string' ? given.trim() : '';
    if (lens.length >= sinir) { flash(`En çok ${sinir} Lens sahnesi eklenebilir.`); return null; }
    const name = uniqueName(typed.slice(0, 64));
    lens.push({ name, cam: currentView() });
    lensSel = name;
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

  return {
    update(msg) {
      su = Array.isArray(msg.list) ? msg.list : [];
      const sel = msg.selected ?? null;
      if (sel !== suSel) lensSel = null; // SketchUp'ta başka sahneye geçildi
      suSel = sel;
      changed();
    },
    setLens(list, enCok) {
      if (enCok > 0) sinir = enCok;
      lens = Array.isArray(list) ? list.filter((s) => s && typeof s.name === 'string' && s.cam) : [];
      if (lensSel && !lens.some((s) => s.name === lensSel)) lensSel = null;
      changed();
    },
    moved(name, cam) {
      if (!cam) return;
      su = su.filter((s) => s.name !== name); // SketchUp'tan silindi (liste birazdan eklentiden de gelir)
      // Aynı adlı başka bir Lens sahnesi varsa taşınan "(2)" gibi yeni adla eklenir; aynı kamera ise tekrar eklenmez.
      const same = lens.find((s) => s.name === name && JSON.stringify(s.cam) === JSON.stringify(cam));
      if (!same && lens.length >= sinir) { flash(`En çok ${sinir} Lens sahnesi olabilir; "${name}" taşınamadı.`); return; }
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
 * Lens grupları: Lens'in sahneye kattığı nesneler türüne göre gruplanır; sağ sütundaki
 * düğmeler buradan gösterip gizler. Aydınlatma ve kütüphane modülleri geldikçe
 * kendi öğelerini register() ile ekler.
 */
export function initGroups() {
  const groups = [];
  const render = () => {}; // sağ sütun düğmeleri railRefresh ile güncellenir (viewer.js)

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
