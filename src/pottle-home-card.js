/* pottle-home-card: a phone-first home dashboard in one card.
   Tabs Home / Rooms / Camera / Climate, alerts from your own rules, a house mode picker that
   asks before it runs anything, and a background that follows the weather and light/dark mode.
   Every entity ID comes from the card's YAML; nothing here is specific to one house. */

const PHC_VERSION = '__VERSION__';
const PHC_BG = /*__BACKGROUNDS__*/ { dark: {}, light: {} };
const PHC_WX = {
  sunny: 'clear', 'clear-night': 'clear', partlycloudy: 'partly', cloudy: 'cloudy', fog: 'cloudy',
  rainy: 'rain', pouring: 'rain', lightning: 'storm', 'lightning-rainy': 'storm', hail: 'storm',
  snowy: 'snow', 'snowy-rainy': 'snow', windy: 'windy', 'windy-variant': 'windy', exceptional: 'windy',
};
const PHC_WXWORD = {
  sunny: 'sunny', 'clear-night': 'clear', partlycloudy: 'partly cloudy', cloudy: 'cloudy', fog: 'foggy', rainy: 'rainy',
  pouring: 'pouring', lightning: 'stormy', 'lightning-rainy': 'stormy', hail: 'hailing', snowy: 'snowy', 'snowy-rainy': 'sleeting',
  windy: 'windy', 'windy-variant': 'windy', exceptional: 'unusual weather',
};
const PHC_TABS = [
  ['home', 'Home', 'mdi:home-variant'],
  ['rooms', 'Rooms', 'mdi:sofa'],
  ['camera', 'Camera', 'mdi:cctv'],
  ['climate', 'Climate', 'mdi:thermostat'],
];
const OFF_STATES = ['off', 'closed', 'idle', 'standby', 'unavailable', 'unknown', 'locked', 'docked', ''];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

class PottleHomeCard extends HTMLElement {
  static getStubConfig() {
    return { weather: 'weather.home', people: [], alerts: [], rooms: [] };
  }

  setConfig(config) {
    if (!config || typeof config !== 'object') throw new Error('pottle-home-card: missing config');
    this._c = {
      idle_seconds: 120,
      snapshot_seconds: 10,
      background: true,
      ...config,
    };
    this._tab = this._tab || 'home';
    this._sheet = null;          // {kind:'mode'|'room'|'alert', ...}
    this._modePick = null;
    this._sig = '';
    this._camEls = {};           // persistent child cards (light/full)
    this._stream = 'light';
    this._dismissed = '';        // doorbell event that was dismissed
    if (this.shadowRoot) this._render(true);
  }

  set hass(hass) {
    this._hass = hass;
    for (const el of Object.values(this._camEls)) el.hass = hass;
    if (!this.shadowRoot) this._setup();
    const sig = this._c ? this._signature() : '';
    if (!this._c) return;
    if (sig !== this._sig && !this._busy) { this._sig = sig; this._render(); }
  }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: 'full', rows: 'auto' }; }

  connectedCallback() {
    if (!this.shadowRoot) this._setup();
    this._tick = setInterval(() => { if (!this._busy) this._render(); }, 30000);
    this._snapTick = setInterval(() => this._refreshSnapshot(), Math.max(3, this._c?.snapshot_seconds || 10) * 1000);
    this._touch();
  }

  disconnectedCallback() {
    clearInterval(this._tick); clearInterval(this._snapTick); clearTimeout(this._idle);
  }

  /* ---------- setup and events ---------- */
  _setup() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${PHC_CSS}</style><div class="wrap" part="wrap"><div class="bg"></div><div class="body"></div><nav class="tabs"></nav><div class="scrim"></div><aside class="sheet" role="dialog" aria-modal="true"></aside><div class="takeover"></div></div>`;
    root.addEventListener('click', (e) => this._onClick(e));
    root.addEventListener('input', (e) => this._onInput(e));
    root.addEventListener('change', (e) => this._onChange(e));
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) root.addEventListener(ev, () => this._touch(), { passive: true });
    root.addEventListener('pointerdown', (e) => { if (e.target.closest('input[type=range]')) this._busy = true; });
    window.addEventListener('pointerup', () => { if (this._busy) { this._busy = false; setTimeout(() => this._render(), 50); } });
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this._sheet) { this._sheet = null; this._render(); } });
    // swipe down on the bottom sheet closes it
    let y0 = null;
    root.addEventListener('touchstart', (e) => { const h = e.target.closest('.sheet .grab'); y0 = h ? e.touches[0].clientY : null; }, { passive: true });
    root.addEventListener('touchend', (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 60) { this._sheet = null; this._render(); } y0 = null; }, { passive: true });
    new ResizeObserver((ents) => {
      const w = ents[0].contentRect.width; const wide = w >= 700;
      if (wide !== this._wide) { this._wide = wide; this._render(); }
    }).observe(this);
  }

  _touch() {
    clearTimeout(this._idle);
    const s = Number(this._c?.idle_seconds) || 0;
    if (s > 0) this._idle = setTimeout(() => {
      if (this._tab !== 'home' || this._sheet) { this._tab = 'home'; this._sheet = null; this._render(); }
      this.shadowRoot?.querySelector('.body')?.scrollTo?.({ top: 0 });
    }, s * 1000);
  }

  _onClick(e) {
    const t = e.target.closest('[data-a]');
    if (!t) { if (e.target.classList.contains('scrim')) { this._sheet = null; this._render(); } return; }
    const a = t.dataset.a, v = t.dataset.v, id = t.dataset.e;
    const h = this._hass;
    switch (a) {
      case 'tab': this._tab = v; this._sheet = null; break;
      case 'close': this._sheet = null; this._modePick = null; break;
      case 'more': this._more(id); return;
      case 'toggle': h.callService('homeassistant', 'toggle', { entity_id: id }); return;
      case 'off': h.callService('homeassistant', 'turn_off', { entity_id: arr(JSON.parse(v)) }); return;
      case 'room': this._sheet = { kind: 'room', i: Number(v) }; break;
      case 'mode': this._sheet = { kind: 'mode' }; this._modePick = null; break;
      case 'modepick': this._modePick = v; break;
      case 'modego': this._runMode(); return;
      case 'ack': this._ack(v); break;
      case 'alert-act': this._alertAction(Number(v)); return;
      case 'fanpct': h.callService('fan', 'set_percentage', { entity_id: id, percentage: Number(v) }); return;
      case 'temp': this._nudgeTemp(Number(v)); return;
      case 'hvac': h.callService('climate', 'set_hvac_mode', { entity_id: this._c.climate.entity, hvac_mode: v }); return;
      case 'stream': this._stream = v; break;
      case 'live': this._tab = 'camera'; break;
      case 'dismiss': this._dismissed = this._doorbellKey(); break;
      case 'nav': history.pushState(null, '', v); window.dispatchEvent(new CustomEvent('location-changed')); return;
      case 'service': {
        const [d, s] = v.split('.'); h.callService(d, s, JSON.parse(t.dataset.d || '{}')); return;
      }
      default: return;
    }
    this._render();
  }

  _onInput(e) {
    const r = e.target.closest('input[type=range][data-e]');
    if (r) { const lab = r.parentElement.querySelector('.val'); if (lab) lab.textContent = r.value + '%'; }
  }

  _onChange(e) {
    const r = e.target.closest('input[type=range][data-e]');
    if (!r) return;
    const v = Number(r.value), id = r.dataset.e;
    if (id.startsWith('light.')) this._hass.callService('light', 'turn_on', { entity_id: id, brightness_pct: v });
    else if (id.startsWith('fan.')) this._hass.callService('fan', 'set_percentage', { entity_id: id, percentage: v });
    this._busy = false;
  }

  _more(entityId) {
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  /* ---------- state helpers ---------- */
  _s(id) { return this._hass?.states?.[id]; }
  _st(id) { return this._s(id)?.state ?? 'unavailable'; }
  _name(id, fallback) { return fallback || this._s(id)?.attributes?.friendly_name || id; }
  _fmt(id) {
    const so = this._s(id); if (!so) return 'unavailable';
    try { if (this._hass.formatEntityState) return this._hass.formatEntityState(so); } catch (_) { /* old HA */ }
    const raw = so.state === 'not_home' ? 'away' : so.state.replace(/_/g, ' ').replace(/^cycle |^running /, '');
    return raw.charAt(0).toUpperCase() + raw.slice(1) + (so.attributes.unit_of_measurement ? ' ' + so.attributes.unit_of_measurement : '');
  }
  _isOn(id) { return !OFF_STATES.includes(this._st(id)); }
  _bgOn() { return !!this._c.background && this._tab === 'home'; }
  _dark() { const t = this._c.theme; return t === 'dark' ? true : t === 'light' ? false : !!this._hass?.themes?.darkMode; }
  _sunDown() { return this._st(this._c.sun || 'sun.sun') === 'below_horizon'; }
  _nobodyHome() { const p = arr(this._c.people); return p.length > 0 && p.every((id) => this._st(id) !== 'home'); }

  /* Away = this device isn't on a home Wi-Fi network (per signed-in user), else the person isn't home. */
  _away() {
    const n = this._c.network; const uid = this._hass?.user?.id; const uname = (this._hass?.user?.name || '').toLowerCase();
    if (n && Array.isArray(n.devices)) {
      const d = n.devices.find((x) => x.user === uid || String(x.user || '').toLowerCase() === uname);
      if (d) {
        const ssid = this._st(d.ssid);
        if (!['unknown', 'unavailable'].includes(ssid)) return !arr(n.home_ssids).includes(ssid);
        if (d.person) return this._st(d.person) !== 'home';
      }
    }
    return false;
  }

  /* A rule: {entity, attribute, state, not_state, above, below, for (minutes), when: dark|day|away|home}.
     With attribute, state/above/below compare that attribute instead of the state. */
  _match(r) {
    if (!r || !r.entity) return false;
    const so = this._s(r.entity); if (!so) return false;
    const st = r.attribute ? String(so.attributes[r.attribute] ?? '') : so.state;
    if (r.state != null && !arr(r.state).map(String).includes(st)) return false;
    if (r.not_state != null && arr(r.not_state).map(String).includes(st)) return false;
    if (r.above != null || r.below != null) {
      const n = parseFloat(st); if (isNaN(n)) return false;
      if (r.above != null && !(n > Number(r.above))) return false;
      if (r.below != null && !(n < Number(r.below))) return false;
    }
    if (!r.attribute && r.state == null && r.not_state == null && r.above == null && r.below == null && !this._isOn(r.entity)) return false;
    if (r.for) { const since = Date.parse(so.last_changed); if (Date.now() - since < Number(r.for) * 60000) return false; }
    return !r.when || this._whenOk(r.when);
  }

  _whenOk(w) {
    if (w === 'dark') return this._sunDown();
    if (w === 'day') return !this._sunDown();
    if (w === 'away') return this._nobodyHome();
    if (w === 'home') return !this._nobodyHome();
    return true;
  }

  _tpl(text, id) {
    const so = this._s(id);
    return String(text ?? '').replace(/\{(\w+)(?::(\w+))?\}/g, (m, k, a) => {
      if (k === 'state') return so ? (a === 'lower' ? this._fmt(id).toLowerCase() : this._fmt(id)) : '';
      if (k === 'raw') return so ? so.state : '';
      if (k === 'name') return this._name(id);
      if (k === 'attr' && so) return so.attributes[a] ?? '';
      return m;
    });
  }

  _ackKey(i) { const a = arr(this._c.alerts)[i]; const so = this._s(a?.entity); return `phc-ack:${i}:${a?.entity}:${so?.last_changed}`; }
  _acked(i) { try { return localStorage.getItem(this._ackKey(i)) === '1'; } catch (_) { return false; } }
  _ack(i) { try { localStorage.setItem(this._ackKey(Number(i)), '1'); } catch (_) { /* private mode */ } }

  _alerts() {
    return arr(this._c.alerts).map((a, i) => ({ ...a, i }))
      .filter((a) => this._match(a) && !this._acked(a.i))
      .sort((x, y) => (x.level === 'red' ? 0 : 1) - (y.level === 'red' ? 0 : 1));
  }

  _alertAction(i) {
    const a = arr(this._c.alerts)[i]; const act = a?.action; if (!act) return;
    const [d, s] = act.service.split('.');
    this._hass.callService(d, s, act.data || { entity_id: act.entity || a.entity });
  }

  _runMode() {
    const m = arr(this._c.modes).find((x) => x.name === this._modePick); if (!m) return;
    if (m.script) this._hass.callService('script', 'turn_on', { entity_id: m.script });
    else if (m.service) { const [d, s] = m.service.split('.'); this._hass.callService(d, s, m.data || {}); }
    else if (this._c.house_mode) this._hass.callService('input_select', 'select_option', { entity_id: this._c.house_mode, option: m.name });
    this._sheet = null; this._modePick = null; this._render();
  }

  _nudgeTemp(d) {
    const id = this._c.climate?.entity; const so = this._s(id); if (!so) return;
    const step = so.attributes.target_temp_step || 1;
    this._pendingTemp = (this._pendingTemp ?? so.attributes.temperature) + d * step;
    const lab = this.shadowRoot.querySelector('.setpoint .num'); if (lab) lab.textContent = this._pendingTemp + '°';
    clearTimeout(this._tempT);
    this._tempT = setTimeout(() => {
      this._hass.callService('climate', 'set_temperature', { entity_id: id, temperature: this._pendingTemp });
      this._pendingTemp = null;
    }, 900);
  }

  _doorbellKey() {
    const db = this._c.doorbell; if (!db) return '';
    return arr(db.triggers).filter((id) => this._st(id) === 'on').map((id) => id + '@' + this._s(id).last_changed).join('|');
  }

  _watched() {
    const c = this._c; const ids = new Set([c.weather, c.house_mode, c.sun || 'sun.sun', c.camera]);
    arr(c.people).forEach((x) => ids.add(x));
    for (const r of [...arr(c.alerts), ...arr(c.now), ...arr(c.checks), ...arr(c.camera_side)]) ids.add(r.entity);
    for (const r of arr(c.rooms)) [r.light, r.fan, ...arr(r.entities)].forEach((x) => ids.add(x));
    if (c.climate) { ids.add(c.climate.entity); ids.add(c.climate.next_change); arr(c.climate.rooms).forEach((r) => ids.add(r.entity)); }
    if (c.doorbell) { arr(c.doorbell.triggers).forEach((x) => ids.add(x)); ids.add(c.doorbell.light); }
    for (const d of arr(c.network?.devices)) { ids.add(d.ssid); ids.add(d.person); }
    ids.delete(undefined); ids.delete(null);
    return [...ids];
  }

  _signature() {
    const st = this._hass?.states || {};
    return this._watched().map((id) => {
      const s = st[id]; if (!s) return '-';
      const a = s.attributes;
      return [s.state, s.last_changed, a.brightness, a.percentage, a.temperature, a.current_temperature, a.hvac_action].join(',');
    }).join('|') + '|' + (this._hass?.themes?.darkMode ? 'd' : 'l');
  }

  /* ---------- rendering ---------- */
  _render(force) {
    const root = this.shadowRoot; if (!root || !this._hass || !this._c) return;
    const wrap = root.querySelector('.wrap');
    const dark = this._dark();
    wrap.classList.toggle('dark', dark); wrap.classList.toggle('light', !dark);
    wrap.classList.toggle('wide', !!this._wide);
    const away = this._away();
    // background
    const bg = root.querySelector('.bg');
    if (this._c.background && this._tab === 'home') {
      const kind = PHC_WX[this._st(this._c.weather)] || 'clear';
      const over = this._c.background_images?.[kind]?.[dark ? 'dark' : 'light'];
      const svg = PHC_BG[dark ? 'dark' : 'light'][kind];
      const url = over || (svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : '');
      if (bg.dataset.url !== url) { bg.style.backgroundImage = url ? `url("${url}")` : ''; bg.dataset.url = url; }
      bg.hidden = !url;
    } else bg.hidden = true;

    const body = root.querySelector('.body');
    const html = this._tab === 'home' ? this._homeTab(away) : this._tab === 'rooms' ? this._roomsTab()
      : this._tab === 'camera' ? this._cameraTab() : this._climateTab();
    if (body.dataset.html !== html || force) { body.innerHTML = html; body.dataset.html = html; }
    root.querySelector('.tabs').innerHTML = PHC_TABS.map(([k, label, icon]) =>
      `<button data-a="tab" data-v="${k}" class="${this._tab === k ? 'on' : ''}" aria-current="${this._tab === k ? 'page' : 'false'}"><ha-icon icon="${icon}"></ha-icon><span>${label}</span></button>`).join('');

    // sheet / side panel
    const sheet = root.querySelector('.sheet'); const scrim = root.querySelector('.scrim');
    const sh = this._sheetHtml();
    wrap.classList.toggle('sheet-open', !!sh);
    if (sheet.dataset.html !== sh) { sheet.innerHTML = sh; sheet.dataset.html = sh; }
    scrim.hidden = !sh;

    // doorbell takeover
    const tk = root.querySelector('.takeover');
    const key = this._doorbellKey();
    const show = !!key && key !== this._dismissed;
    wrap.classList.toggle('door', show);
    if (show && !tk.dataset.on) {
      const db = this._c.doorbell;
      const light = db.light ? `<button class="big" data-a="toggle" data-e="${esc(db.light)}"><ha-icon icon="mdi:outdoor-lamp"></ha-icon>Porch light ${this._isOn(db.light) ? 'on' : 'off'}</button>` : '';
      tk.innerHTML = `<div class="tk-head"><div><div class="eyebrow">Front door</div><div class="h1">${esc(db.title || 'Someone is at the door')}</div></div><button class="pill" data-a="dismiss">Dismiss</button></div><div class="cam-slot" data-slot="door"></div><div class="tk-actions">${light}</div>`;
      tk.dataset.on = '1';
    } else if (!show && tk.dataset.on) { tk.innerHTML = ''; delete tk.dataset.on; }
    tk.hidden = !show;

    this._placeCamera(show ? 'door' : this._tab === 'camera' ? 'tab' : null);
    if (this._tab === 'home') this._refreshSnapshot(true);
  }

  async _cameraEl(which) {
    const cfg = which === 'full' && this._c.camera_card_full ? this._c.camera_card_full : this._c.camera_card;
    if (!cfg) return null;
    if (!this._camEls[which]) {
      const helpers = await window.loadCardHelpers?.();
      if (!helpers) return null;
      const el = helpers.createCardElement(cfg); el.hass = this._hass; this._camEls[which] = el;
    }
    return this._camEls[which];
  }

  async _placeCamera(where) {
    const which = where === 'door' ? 'light' : this._stream;
    for (const [k, el] of Object.entries(this._camEls)) if (k !== which || !where) el.remove();
    if (!where) return;
    const slot = this.shadowRoot.querySelector(`.cam-slot[data-slot="${where}"]`); if (!slot) return;
    const el = await this._cameraEl(which);
    if (el && el.parentElement !== slot) slot.replaceChildren(el);
  }

  _refreshSnapshot(now) {
    if (this._tab !== 'home' || !this._c.camera) return;
    const img = this.shadowRoot?.querySelector('img.snap'); if (!img) return;
    const pic = this._s(this._c.camera)?.attributes?.entity_picture; if (!pic) return;
    if (now && img.dataset.base === pic) return;
    img.dataset.base = pic;
    img.src = pic + (pic.includes('?') ? '&' : '?') + 't=' + Date.now();
  }

  _ago(id) {
    const t = Date.parse(this._s(id)?.last_changed); if (isNaN(t)) return '';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60); if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  _greeting() {
    const h = new Date().getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  _quietLine(away) {
    const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const parts = [t];
    if (away) {
      const home = arr(this._c.people).filter((p) => this._st(p) === 'home').map((p) => this._name(p));
      parts.push(home.length ? home.join(' and ') + (home.length > 1 ? ' are' : ' is') + ' home' : 'nobody is home');
      if (this._c.climate?.entity) { const ct = this._s(this._c.climate.entity)?.attributes?.current_temperature; if (ct != null) parts.push(ct + '° inside'); }
    } else {
      const w = this._s(this._c.weather);
      if (w) parts.push(`${Math.round(w.attributes.temperature)}° and ${PHC_WXWORD[w.state] || this._fmt(this._c.weather).toLowerCase()}`);
      const p = arr(this._c.people); const out = p.filter((x) => this._st(x) !== 'home');
      if (p.length) parts.push(out.length === 0 ? 'everyone home' : out.map((x) => this._name(x)).join(' and ') + ' away');
    }
    return parts.join(' · ');
  }

  _header(away, alerts) {
    const mode = this._c.house_mode ? this._st(this._c.house_mode) : null;
    const modeCfg = arr(this._c.modes).find((m) => m.name === mode);
    const badge = mode ? `<button class="mode-badge ${mode === (this._c.normal_mode || 'Home') ? '' : 'alt'}" data-a="mode" aria-label="House mode: ${esc(mode)}. Change">
      <ha-icon icon="${esc(modeCfg?.icon || 'mdi:home')}"></ha-icon>${esc(mode)}<span class="caret">▾</span></button>` : '';
    let title, sub, cls = '';
    if (alerts.length) {
      cls = alerts[0].level === 'red' ? 'red' : 'amber';
      title = alerts.length === 1 ? '1 thing needs you' : `${alerts.length} things need you`;
      sub = this._tpl(alerts[0].title, alerts[0].entity) + (alerts.length > 1 ? ` and ${alerts.length - 1} more` : '');
    } else { title = this._greeting(); sub = this._quietLine(away); }
    return `<header class="hdr"><div class="hdr-text"><div class="h1 ${cls} ${alerts.length ? 'strong' : ''}">${esc(title)}</div><div class="sub">${esc(sub)}</div></div>${badge}</header>`;
  }

  _alertsHtml(alerts) {
    if (!alerts.length) return '';
    return `<section class="alerts">${alerts.map((a) => `<div class="alert ${a.level === 'red' ? 'red' : 'amber'}">
      <ha-icon icon="${esc(a.icon || (a.level === 'red' ? 'mdi:alert-octagon' : 'mdi:alert'))}"></ha-icon>
      <button class="alert-text" data-a="more" data-e="${esc(a.entity)}"><span class="t">${esc(this._tpl(a.title, a.entity))}</span>${a.detail ? `<span class="d">${esc(this._tpl(a.detail, a.entity))}</span>` : ''}</button>
      ${a.action ? `<button class="pill solid" data-a="alert-act" data-v="${a.i}">${esc(a.action.label || 'Fix')}</button>` : ''}
      <button class="pill" data-a="ack" data-v="${a.i}">Got it</button></div>`).join('')}</section>`;
  }

  _nowHtml() {
    const alerting = new Set(this._alerts().map((a) => a.entity));
    const chips = arr(this._c.now).filter((n) => !alerting.has(n.entity) && this._match({ ...n, ...(n.show || {}), entity: n.entity }));
    if (!chips.length) return '';
    return `<section><div class="label">Right now</div><div class="row-scroll">${chips.map((n) => `<button class="chip" data-a="more" data-e="${esc(n.entity)}">
      <ha-icon icon="${esc(n.icon || 'mdi:information-outline')}"></ha-icon><span><span class="cn">${esc(n.name || this._name(n.entity))}</span><span class="cv">${esc(this._tpl(n.text || '{state}', n.entity))}</span></span></button>`).join('')}</div></section>`;
  }

  _camTile(away) {
    if (!this._c.camera) return '';
    const name = this._c.camera_name || this._name(this._c.camera);
    return `<section class="cam-tile"><img class="snap" alt="${esc(name)} snapshot" loading="lazy"><div class="cam-bar"><span class="live-dot"></span><span>${esc(name)}</span>
      <span class="grow"></span><button class="pill solid" data-a="live">${away ? 'Watch live' : 'Live'}</button></div></section>`;
  }

  _roomOnIds(r) { return [r.light, r.fan, ...arr(r.entities)].filter(Boolean).filter((id) => this._isOn(id)); }

  _activeRooms() {
    const rooms = arr(this._c.rooms).map((r, i) => ({ r, i, on: this._roomOnIds(r) })).filter((x) => x.on.length && !x.r.hide_from_home);
    if (!rooms.length) return '';
    return `<section><div class="label">On right now</div><div class="list">${rooms.map(({ r, i, on }) => `<div class="li">
      <button class="li-main" data-a="room" data-v="${i}"><ha-icon icon="${esc(r.icon || 'mdi:lightbulb-on')}"></ha-icon><span><span class="t">${esc(r.name)}</span><span class="d">${on.length} on</span></span></button>
      <button class="pill" data-a="off" data-v='${esc(JSON.stringify(on))}'>Turn off</button></div>`).join('')}</div></section>`;
  }

  _climateQuick() {
    const c = this._c.climate; const so = c && this._s(c.entity); if (!so) return '';
    const act = so.attributes.hvac_action; const set = so.attributes.temperature;
    return `<button class="quick" data-a="tab" data-v="climate"><ha-icon icon="mdi:thermostat"></ha-icon><span><span class="d">Thermostat · ${esc(this._fmt(c.entity))}${act && act !== 'idle' ? ' · ' + esc(act) : ''}</span>
      <span class="t">${so.attributes.current_temperature ?? '–'}° inside${set != null ? ` · set to ${set}°` : ''}</span></span><ha-icon class="chev" icon="mdi:chevron-right"></ha-icon></button>`;
  }

  _people() {
    const p = arr(this._c.people); if (!p.length) return '';
    return `<section><div class="label">People</div><div class="row-scroll">${p.map((id) => {
      const so = this._s(id); const pic = so?.attributes?.entity_picture; const home = this._st(id) === 'home';
      return `<button class="person ${home ? 'home' : ''}" data-a="more" data-e="${esc(id)}">${pic ? `<img src="${esc(pic)}" alt="">` : `<span class="initial">${esc(this._name(id).slice(0, 1))}</span>`}
        <span><span class="t">${esc(this._name(id))}</span><span class="d">${esc(this._fmt(id))}</span></span></button>`;
    }).join('')}</div></section>`;
  }

  /* Dark cockpit: only checks that are not normal get a row; normal ones collapse into one quiet line. */
  _checks() {
    const alerting = new Set(this._alerts().map((a) => a.entity));
    const cs = arr(this._c.checks).filter((c) => this._s(c.entity) && !alerting.has(c.entity) && (!c.when || this._whenOk(c.when)));
    if (!cs.length) return '';
    const bad = cs.filter((c) => !(c.ok ? this._match({ ...c.ok, entity: c.entity }) : !this._isOn(c.entity)));
    const okN = cs.length - bad.length;
    const quiet = okN ? `<div class="all-clear"><ha-icon icon="mdi:check-circle"></ha-icon><span>${bad.length ? `${okN} other ${okN === 1 ? 'check' : 'checks'} normal` : `All clear · ${okN} ${okN === 1 ? 'thing' : 'things'} checked`}</span></div>` : '';
    if (!bad.length) return quiet;
    return `<section><div class="label">Needs a look</div><div class="list">${bad.map((c) => `<button class="li li-main check bad" data-a="more" data-e="${esc(c.entity)}"><ha-icon icon="mdi:alert-circle"></ha-icon>
        <span><span class="t">${esc(this._tpl(c.bad_text || c.name, c.entity))}</span></span></button>`).join('')}</div>${quiet}</section>`;
  }

  _homeTab(away) {
    const alerts = this._alerts();
    const top = `${this._header(away, alerts)}${this._alertsHtml(alerts)}`;
    if (away) {
      return `<div class="home away ${this._bgOn() ? 'bgd' : ''} ${alerts.length ? 'has-alerts' : ''}">${top}<div class="cols"><div class="col">${this._people()}${this._checks()}${this._nowHtml()}</div>
        <div class="col">${this._camTile(true)}${this._climateQuick()}</div></div></div>`;
    }
    return `<div class="home ${this._bgOn() ? 'bgd' : ''} ${alerts.length ? 'has-alerts' : ''}">${top}<div class="cols"><div class="col">${this._nowHtml()}${this._activeRooms()}${this._climateQuick()}</div>
      <div class="col">${this._camTile(false)}</div></div></div>`;
  }

  _roomsTab() {
    const rooms = arr(this._c.rooms);
    return `<div class="page"><div class="h2">Rooms</div><div class="list rooms">${rooms.map((r, i) => {
      const btn = (id, icon, word) => id ? `<button class="tbtn ${this._isOn(id) ? 'on' : ''}" data-a="toggle" data-e="${esc(id)}" aria-pressed="${this._isOn(id)}" aria-label="${esc(r.name)} ${word}"><ha-icon icon="${icon}"></ha-icon></button>` : '';
      const on = this._roomOnIds(r).length;
      return `<div class="li"><button class="li-main" data-a="room" data-v="${i}"><ha-icon icon="${esc(r.icon || 'mdi:door')}"></ha-icon>
        <span><span class="t">${esc(r.name)}</span><span class="d">${on ? on + ' on' : 'All off'}</span></span></button>${btn(r.light, 'mdi:lightbulb', 'light')}${btn(r.fan, 'mdi:fan', 'fan')}</div>`;
    }).join('')}</div></div>`;
  }

  _cameraTab() {
    const full = !!this._c.camera_card_full;
    const sw = full ? `<div class="seg" role="group" aria-label="Stream"><button data-a="stream" data-v="light" class="${this._stream === 'light' ? 'on' : ''}">Light · any network</button>
      <button data-a="stream" data-v="full" class="${this._stream === 'full' ? 'on' : ''}">Full · home Wi‑Fi</button></div>` : '';
    const note = this._c.camera_card ? '' : '<p class="muted">Add <code>camera_card</code> to the card config to show live video here.</p>';
    const db = this._c.doorbell;
    const light = db?.light ? `<div class="li"><button class="li-main" data-a="more" data-e="${esc(db.light)}"><ha-icon icon="mdi:outdoor-lamp"></ha-icon><span><span class="t">${esc(this._name(db.light))}</span><span class="d">${esc(this._fmt(db.light))}</span></span></button>
      <button class="switch ${this._isOn(db.light) ? 'on' : ''}" data-a="toggle" data-e="${esc(db.light)}" role="switch" aria-checked="${this._isOn(db.light)}" aria-label="${esc(this._name(db.light))}"><span></span></button></div>` : '';
    const rows = arr(this._c.camera_side).filter((r) => this._s(r.entity)).map((r) => `<button class="li li-main side-row" data-a="more" data-e="${esc(r.entity)}"><ha-icon icon="${esc(r.icon || 'mdi:information-outline')}"></ha-icon>
      <span><span class="t">${esc(r.name || this._name(r.entity))}</span><span class="d">${esc(this._tpl(r.text || '{state}', r.entity))} · ${esc(this._ago(r.entity))}</span></span></button>`).join('');
    const side = sw || light || rows ? `<div class="cam-side">${sw}${light || rows ? `<div class="list">${light}${rows}</div>` : ''}</div>` : '';
    return `<div class="page"><div class="h2">${esc(this._c.camera_name || 'Camera')}</div><div class="cam-page"><div class="cam-main"><div class="cam-slot" data-slot="tab"></div>${note}</div>${side}</div></div>`;
  }

  _climateTab() {
    const c = this._c.climate; const so = c && this._s(c.entity);
    if (!so) return '<div class="page"><div class="h2">Climate</div><p class="muted">Add <code>climate.entity</code> to the card config.</p></div>';
    const a = so.attributes; const set = this._pendingTemp ?? a.temperature;
    const modes = arr(a.hvac_modes).map((m) => `<button data-a="hvac" data-v="${esc(m)}" class="${so.state === m ? 'on' : ''}">${esc(m[0].toUpperCase() + m.slice(1).replace('_', ' '))}</button>`).join('');
    let next = '';
    if (c.next_change && this._s(c.next_change)) {
      const d = new Date(this._st(c.next_change));
      if (!isNaN(d)) next = `<div class="muted center">Next schedule change ${d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</div>`;
    }
    const lo = c.scale_min ?? 65, hi = c.scale_max ?? 75;
    const rooms = arr(c.rooms).map((r) => {
      const v = parseFloat(this._st(r.entity)); const pct = isNaN(v) ? 0 : Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
      return `<button class="temp-row" data-a="more" data-e="${esc(r.entity)}"><span class="t">${esc(r.name || this._name(r.entity))}</span><span class="bar"><span style="width:${pct.toFixed(0)}%"></span></span><span class="v">${isNaN(v) ? '–' : v.toFixed(1) + '°'}</span></button>`;
    }).join('');
    const sched = c.schedule_path ? `<button class="quick" data-a="nav" data-v="${esc(c.schedule_path)}"><ha-icon icon="mdi:calendar-clock"></ha-icon><span><span class="t">Schedule and Hold</span></span><ha-icon class="chev" icon="mdi:chevron-right"></ha-icon></button>` : '';
    return `<div class="page climate"><div class="h2">Climate</div>
      <div class="setpoint"><button class="round" data-a="temp" data-v="-1" aria-label="Lower">–</button><div><div class="num">${set ?? '–'}°</div><div class="muted center">${a.current_temperature ?? '–'}° inside · ${esc(a.hvac_action || this._fmt(c.entity))}</div></div><button class="round" data-a="temp" data-v="1" aria-label="Raise">+</button></div>
      <div class="seg">${modes}</div>${next}${rooms ? `<div class="label">Rooms (${lo}–${hi}°)</div><div class="temps">${rooms}</div>` : ''}${sched}</div>`;
  }

  _sheetHtml() {
    const s = this._sheet; if (!s) return '';
    const head = (title) => `<div class="grab" aria-hidden="true"></div><div class="sheet-head"><div class="h2">${esc(title)}</div><button class="x" data-a="close" aria-label="Close"><ha-icon icon="mdi:close"></ha-icon></button></div>`;
    if (s.kind === 'mode') {
      const cur = this._st(this._c.house_mode);
      const list = arr(this._c.modes).map((m) => `<button class="mode-opt ${this._modePick === m.name ? 'pick' : ''} ${cur === m.name ? 'cur' : ''}" data-a="modepick" data-v="${esc(m.name)}" ${cur === m.name ? 'disabled' : ''}>
        <ha-icon icon="${esc(m.icon || 'mdi:home')}"></ha-icon><span><span class="t">${esc(m.name)}${cur === m.name ? ' · now' : ''}</span>${m.description ? `<span class="d">${esc(m.description)}</span>` : ''}</span></button>`).join('');
      const m = arr(this._c.modes).find((x) => x.name === this._modePick);
      const go = m ? `${m.warning ? `<div class="warn"><ha-icon icon="mdi:alert"></ha-icon>${esc(m.warning)}</div>` : ''}<button class="go" data-a="modego">Switch to ${esc(m.name)}</button>`
        : '<div class="muted center">Pick a mode. Nothing runs until you tap Switch.</div>';
      return `${head('House mode')}<div class="sheet-body">${list}${go}</div>`;
    }
    if (s.kind === 'room') {
      const r = arr(this._c.rooms)[s.i]; if (!r) return '';
      const ids = [r.light, r.fan, ...arr(r.entities)].filter(Boolean);
      const rows = ids.map((id) => {
        const so = this._s(id); if (!so) return '';
        const on = this._isOn(id); const a = so.attributes;
        let extra = '';
        const dims = id.startsWith('light.') && arr(a.supported_color_modes).some((m) => m !== 'onoff');
        if (dims) { const pct = on && a.brightness ? Math.round((a.brightness / 255) * 100) : 0; extra = `<div class="slider"><input type="range" min="1" max="100" value="${pct || 50}" data-e="${esc(id)}" aria-label="${esc(this._name(id))} brightness"><span class="val">${on ? pct + '%' : 'Off'}</span></div>`; }
        if (id.startsWith('fan.') && a.percentage_step) {
          const steps = []; for (let p = a.percentage_step; p <= 100.01; p += a.percentage_step) steps.push(Math.round(p));
          if (steps.length <= 6) extra = `<div class="seg small">${steps.map((p, k) => `<button data-a="fanpct" data-e="${esc(id)}" data-v="${p}" class="${on && Math.abs((a.percentage || 0) - p) < 2 ? 'on' : ''}">${['Low', 'Medium', 'High'].length === steps.length ? ['Low', 'Medium', 'High'][k] : p + '%'}</button>`).join('')}</div>`;
        }
        return `<div class="ctl"><div class="ctl-top"><button class="li-main" data-a="more" data-e="${esc(id)}"><span class="t">${esc(this._name(id).replace(new RegExp('^' + r.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '') || this._name(id))}</span><span class="d">${esc(this._fmt(id))}</span></button>
          <button class="switch ${on ? 'on' : ''}" data-a="toggle" data-e="${esc(id)}" role="switch" aria-checked="${on}" aria-label="${esc(this._name(id))}"><span></span></button></div>${extra}</div>`;
      }).join('');
      const on = this._roomOnIds(r);
      return `${head(r.name)}<div class="sheet-body">${rows}${on.length ? `<button class="go ghost" data-a="off" data-v='${esc(JSON.stringify(on))}'>Turn off everything</button>` : ''}</div>`;
    }
    return '';
  }
}

const PHC_CSS = `
:host{display:block}
.wrap{--bg:#070c16;--card:#0d1626;--card2:#111d33;--line:#1a2740;--fg:#e6edf7;--muted:#8fa1bb;--blue:#2563eb;--blue-fg:#93c5fd;--blue-bg:rgba(37,99,235,.18);
  --red:#f87171;--red-bg:rgba(239,68,68,.16);--red-line:rgba(248,113,113,.45);--amber:#fbbf24;--amber-bg:rgba(245,158,11,.14);--amber-line:rgba(251,191,36,.4);--ok:#4ade80;
  --chip:rgba(13,22,38,.78);--shadow:0 1px 8px rgba(0,0,0,.55);
  position:relative;background:var(--bg);color:var(--fg);font-family:var(--paper-font-body1_-_font-family,Inter,system-ui,sans-serif);
  min-height:calc(100vh - var(--header-height,56px));display:flex;flex-direction:column;border-radius:var(--ha-card-border-radius,12px);overflow:clip;-webkit-tap-highlight-color:transparent}
[hidden]{display:none!important}
.wrap.light{--bg:#f3f5f9;--card:#ffffff;--card2:#f6f8fb;--line:#dfe5ee;--fg:#0f1726;--muted:#5b6b82;--blue-fg:#1d4ed8;--blue-bg:rgba(37,99,235,.1);
  --red:#b91c1c;--red-bg:rgba(239,68,68,.1);--red-line:rgba(185,28,28,.35);--amber:#a16207;--amber-bg:rgba(245,158,11,.12);--amber-line:rgba(161,98,7,.35);--ok:#15803d;
  --chip:rgba(255,255,255,.85);--shadow:0 1px 6px rgba(255,255,255,.7)}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
button:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
ha-icon{--mdc-icon-size:20px;flex:0 0 auto}
.bg{position:absolute;left:0;right:0;top:0;height:330px;background-size:cover;background-position:center bottom;pointer-events:none}
.bg::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,transparent 0%,transparent 55%,color-mix(in srgb,var(--bg) 45%,transparent) 80%,var(--bg) 100%)}
.body{position:relative;flex:1;width:100%;box-sizing:border-box;padding:16px 16px 24px;max-width:1100px;margin:0 auto;container-type:inline-size}
.home>*+*,.page>*+*{margin-top:14px}
.home .hdr{margin-top:0}
.home.bgd .hdr{min-height:226px}.home.bgd.has-alerts .hdr{min-height:110px}
.cols{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}.col{display:flex;flex-direction:column;gap:14px;min-width:0}
@container (min-width:700px){.cols{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.home.bgd .hdr{min-height:270px}.home.bgd.has-alerts .hdr{min-height:140px}}
.wide .bg{height:370px}
.hdr{display:flex;align-items:flex-start;gap:12px}.hdr-text{flex:1;min-width:0}
.h1{font-size:28px;line-height:1.15;font-weight:500;text-shadow:var(--shadow);text-wrap:balance}.h1.strong{font-weight:700}.h1.red{color:var(--red)}.h1.amber{color:var(--amber)}
.sub{margin-top:4px;font-size:14px;color:var(--fg);opacity:.85;text-shadow:var(--shadow)}
.h2{font-size:22px;font-weight:600}
.label{font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:600;margin-bottom:8px;text-shadow:var(--shadow)}
.muted{color:var(--muted);font-size:13px}.center{text-align:center}
.mode-badge{flex:0 0 auto;min-height:36px;display:flex;align-items:center;gap:6px;padding:0 10px 0 9px;border-radius:999px;border:1px solid var(--line);background:var(--chip);font-size:13px;font-weight:600;backdrop-filter:blur(6px)}
.mode-badge.alt{background:var(--blue-bg);border-color:var(--blue);color:var(--blue-fg)}.mode-badge ha-icon{--mdc-icon-size:16px}.caret{opacity:.7;font-size:10px}
.alerts{display:flex;flex-direction:column;gap:8px}
.alert{display:flex;align-items:center;gap:10px;padding:10px 10px 10px 12px;border-radius:14px;border:1px solid var(--amber-line);background:color-mix(in srgb,var(--card) 80%,transparent);backdrop-filter:blur(8px)}
.alert.red{border-color:var(--red-line);background:linear-gradient(var(--red-bg),var(--red-bg)),color-mix(in srgb,var(--card) 85%,transparent)}.alert.red>ha-icon{color:var(--red)}
.alert.amber{background:linear-gradient(var(--amber-bg),var(--amber-bg)),color-mix(in srgb,var(--card) 85%,transparent)}.alert.amber>ha-icon{color:var(--amber)}
.alert-text{flex:1;min-width:0;display:flex;flex-direction:column}.alert .t{font-weight:600;font-size:15px}.alert .d{font-size:12.5px;color:var(--muted)}
.pill{flex:0 0 auto;min-height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--line);background:var(--card2);font-size:13px;font-weight:600}
.pill.solid{background:var(--blue);border-color:var(--blue);color:#fff}
.row-scroll{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}.row-scroll::-webkit-scrollbar{display:none}
.chip{flex:0 0 auto;display:flex;align-items:center;gap:8px;min-height:52px;padding:6px 12px 6px 10px;border-radius:14px;border:1px solid var(--line);background:var(--chip);backdrop-filter:blur(8px)}
.chip>span{display:flex;flex-direction:column}.cn{font-size:11.5px;color:var(--muted)}.cv{font-size:14px;font-weight:600;white-space:nowrap}
.list{display:flex;flex-direction:column;gap:8px}
.li{display:flex;align-items:center;gap:8px;padding:6px 8px 6px 12px;min-height:56px;border-radius:14px;border:1px solid var(--line);background:var(--card)}
.li-main{flex:1;min-width:0;display:flex;align-items:center;gap:12px;min-height:44px}.li-main>span{display:flex;flex-direction:column;min-width:0}
.t{font-size:15px;font-weight:600}.d{font-size:12.5px;color:var(--muted)}
.all-clear{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13.5px;color:var(--muted)}.all-clear ha-icon{--mdc-icon-size:18px;color:var(--ok)}
.check.ok ha-icon{color:var(--ok)}.check.bad ha-icon{color:var(--amber)}.check{padding-right:12px}
.tbtn{width:48px;height:44px;border-radius:12px;display:grid;place-items:center;border:1px solid var(--line);background:var(--card2);color:var(--muted)}
.tbtn.on{background:var(--blue-bg);border-color:var(--blue);color:var(--blue-fg)}
.cam-tile{border-radius:16px;overflow:hidden;border:1px solid var(--line);background:#000;position:relative}
.snap{display:block;width:100%;aspect-ratio:1/1;max-height:420px;object-fit:cover;background:#05080f}
.cam-bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:8px;padding:10px 10px 10px 12px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.7));font-weight:600;font-size:14px}
.live-dot{width:8px;height:8px;border-radius:50%;background:#ef4444}.grow{flex:1}
.quick{display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;min-height:64px;padding:8px 12px;border-radius:14px;border:1px solid var(--line);background:var(--card)}
.quick>span{flex:1;display:flex;flex-direction:column;min-width:0}.chev{color:var(--muted)}
.person{flex:0 0 auto;display:flex;align-items:center;gap:10px;min-height:56px;padding:6px 14px 6px 6px;border-radius:999px;border:1px solid var(--line);background:var(--chip)}
.person img,.person .initial{width:40px;height:40px;border-radius:50%;object-fit:cover;flex:0 0 auto;background:var(--card2)}
.person .initial{display:grid;place-items:center;font-weight:700;font-size:16px;line-height:1}
.person.home img,.person.home .initial{box-shadow:0 0 0 2px var(--ok)}.person>span:not(.initial){display:flex;flex-direction:column;justify-content:center}
.seg{display:flex;gap:6px;flex-wrap:wrap}.seg button{flex:1;min-height:44px;padding:0 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);font-weight:600;text-align:center;font-size:14px}
.seg button.on{background:var(--blue);border-color:var(--blue);color:#fff}.seg.small button{min-height:38px;font-size:13px}
.cam-slot{border-radius:16px;overflow:hidden;min-height:120px}
.cam-page{display:flex;flex-direction:column;gap:14px}.cam-side{display:flex;flex-direction:column;gap:12px;min-width:0}.cam-main{min-width:0}
.side-row{padding-right:12px}
@container (min-width:700px){
  .cam-page{display:grid;grid-template-columns:minmax(0,auto) minmax(260px,1fr);align-items:start;gap:16px}
  .cam-main{width:min(62cqw,calc(100vh - 260px));min-width:320px}
  .cam-side .seg{flex-direction:column}
}
.setpoint{display:flex;align-items:center;justify-content:center;gap:28px;padding:18px 0}.num{font-size:64px;font-weight:300;text-align:center;line-height:1}
.round{width:56px;height:56px;border-radius:50%;border:1px solid var(--line);background:var(--card);font-size:28px;text-align:center}
.temps{display:flex;flex-direction:column;gap:6px}
.temp-row{display:grid;grid-template-columns:minmax(0,1fr) 40% 52px;align-items:center;gap:10px;min-height:40px;padding:0 4px}
.temp-row .bar{height:8px;border-radius:4px;background:var(--card2);border:1px solid var(--line);overflow:hidden}.temp-row .bar>span{display:block;height:100%;background:var(--blue);border-radius:4px}
.temp-row .v{text-align:right;font-variant-numeric:tabular-nums;font-weight:600}.temp-row .t{font-weight:500;font-size:14px}
nav.tabs{position:sticky;bottom:0;z-index:5;display:flex;justify-content:space-around;padding:6px 8px calc(6px + env(safe-area-inset-bottom,0px));background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(12px);border-top:1px solid var(--line)}
nav.tabs button{flex:1;max-width:120px;display:flex;flex-direction:column;align-items:center;gap:2px;min-height:48px;justify-content:center;font-size:11.5px;color:var(--muted);text-align:center}
nav.tabs button.on{color:var(--blue-fg);font-weight:600}
.scrim{position:fixed;inset:0;z-index:6;background:rgba(0,0,0,.45)}
.sheet{position:fixed;z-index:7;left:0;right:0;bottom:0;max-height:85vh;overflow:auto;background:var(--card);border-top-left-radius:20px;border-top-right-radius:20px;border:1px solid var(--line);
  padding:0 16px calc(16px + env(safe-area-inset-bottom,0px));transform:translateY(105%);transition:transform .22s ease;box-sizing:border-box}
.sheet-open .sheet{transform:none}
.wide .sheet{left:auto;top:0;bottom:0;width:400px;max-height:none;border-radius:0;border-width:0 0 0 1px;transform:translateX(105%)}.wide.sheet-open .sheet{transform:none}
.wide .grab{display:none}
.grab{width:40px;height:5px;border-radius:3px;background:var(--line);margin:8px auto 4px}
.sheet-head{display:flex;align-items:center;justify-content:space-between;padding:8px 0 12px;position:sticky;top:0;background:var(--card)}
.x{width:44px;height:44px;display:grid;place-items:center;border-radius:50%}
.sheet-body{display:flex;flex-direction:column;gap:8px}
.mode-opt{display:flex;align-items:flex-start;gap:12px;padding:12px;border-radius:14px;border:1px solid var(--line);background:var(--card2)}
.mode-opt>span{display:flex;flex-direction:column;gap:2px}.mode-opt.pick{border-color:var(--blue);background:var(--blue-bg)}.mode-opt.cur{opacity:.6;cursor:default}
.warn{display:flex;gap:8px;align-items:center;color:var(--amber);font-size:13.5px;padding:4px 2px}
.go{margin-top:6px;min-height:50px;border-radius:14px;background:var(--blue);color:#fff;font-weight:700;text-align:center;font-size:16px}
.go.ghost{background:var(--card2);color:var(--fg);border:1px solid var(--line)}
.ctl{padding:10px 12px;border-radius:14px;border:1px solid var(--line);background:var(--card2);display:flex;flex-direction:column;gap:8px}
.ctl-top{display:flex;align-items:center;gap:10px}
.switch{width:52px;height:32px;border-radius:16px;background:var(--line);position:relative;flex:0 0 auto}.switch span{position:absolute;top:3px;left:3px;width:26px;height:26px;border-radius:50%;background:#fff;transition:left .15s}
.switch.on{background:var(--blue)}.switch.on span{left:23px}
.slider{display:flex;align-items:center;gap:10px}.slider input{flex:1;accent-color:var(--blue);height:32px}.val{width:44px;text-align:right;font-size:13px;color:var(--muted)}
.takeover{position:fixed;inset:0;z-index:9;background:var(--bg);padding:calc(14px + env(safe-area-inset-top,0px)) 16px calc(16px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:12px;overflow:auto}
.takeover[hidden]{display:none}.tk-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.eyebrow{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:600}
.tk-actions{display:flex;gap:8px}.big{flex:1;min-height:56px;border-radius:14px;border:1px solid var(--line);background:var(--card);display:flex;align-items:center;justify-content:center;gap:8px;font-weight:600}
code{font-size:12px}
@media (prefers-reduced-motion:reduce){.sheet{transition:none}}
`;

customElements.define('pottle-home-card', PottleHomeCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'pottle-home-card', name: 'Pottle Home', description: 'Phone-first home dashboard: alerts, rooms, camera, climate, house mode and weather backgrounds.', preview: false });
