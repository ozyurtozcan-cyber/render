// Lens - üst çubuktaki "Sahne" ve "Gruplar" modülleri.

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Sahne modülü: SketchUp sahneleri listelenir, tıklanınca SketchUp o sahneye
 * geçer (Lens kamerası izler). "Sahne ekle" SketchUp'a gerçek bir sahne ekler;
 * Lens'te kamera elle gezdirildiyse sahne o bakışla kaydedilir.
 */
export function initScenes({ send, isFollowing, setFollow, currentView, flash }) {
  let list = [];
  let selected = null;
  const box = $('sc-list');

  function render() {
    if (!list.length) {
      box.innerHTML = '<div class="note">Bu modelde henüz sahne yok. Aşağıdan ekleyebilirsiniz.</div>';
      return;
    }
    box.innerHTML = list.map((s, i) => `<button class="scene${s.name === selected ? ' on' : ''}" data-i="${i}" title="SketchUp'ta bu sahneye geç">${esc(s.name)}</button>`).join('');
  }

  const listeners = [];
  function go(name) {
    if (!list.some((s) => s.name === name)) return;
    if (!isFollowing()) setFollow(true);
    send({ t: 'scene_go', name });
    selected = name;
    render();
    listeners.forEach((cb) => cb());
  }
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button.scene');
    if (!b) return;
    const s = list[Number(b.dataset.i)];
    if (s) go(s.name);
  });

  function add(given) {
    const input = $('sc-name');
    const name = typeof given === 'string' ? given : input.value.trim();
    const msg = { t: 'scene_add', name };
    // Kamera SketchUp'ı izliyorsa SketchUp'ın bakışı zaten aynı; değilse Lens'teki bakış gider.
    if (!isFollowing()) Object.assign(msg, { cam: currentView() });
    send(msg);
    input.value = '';
    flash(isFollowing() ? 'Sahne SketchUp\'a eklendi.' : 'Lens\'teki bakış SketchUp\'a sahne olarak eklendi.');
    if (!isFollowing()) setFollow(true);
  }
  $('sc-add').addEventListener('click', () => add());
  $('sc-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });

  render();
  return {
    update(msg) {
      list = Array.isArray(msg.list) ? msg.list : [];
      selected = msg.selected ?? null;
      render();
      listeners.forEach((cb) => cb());
    },
    go, add,
    onChange: (cb) => listeners.push(cb),
    get list() { return list; },
    get selected() { return selected; },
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
