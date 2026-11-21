// Copy this file and replace only the marked VISUAL LAYER when creating a dog,
// fox or other player. Keep the public methods, states and events unchanged.
const template = document.createElement('template');

// ---- VISUAL LAYER: safe to redesign ---------------------------------------
template.innerHTML = `
  <style>
    :host {
      --player-color: #d8cef2;
      display: block;
      width: min(344px, 100%);
      font-family: Inter, "Microsoft YaHei", system-ui, sans-serif;
    }
    * { box-sizing: border-box; }
    .player {
      height: 76px;
      padding: 0 18px;
      display: grid;
      grid-template-columns: 46px minmax(0, 1fr) 48px;
      align-items: center;
      gap: 14px;
      border: 1px solid color-mix(in srgb, var(--player-color) 58%, white);
      border-radius: 24px;
      color: color-mix(in srgb, var(--player-color) 32%, #302a3b);
      background: linear-gradient(150deg, white, color-mix(in srgb, var(--player-color) 78%, white));
      box-shadow: 0 12px 26px color-mix(in srgb, var(--player-color) 24%, transparent);
    }
    .control {
      width: 44px;
      height: 44px;
      display: grid;
      place-items: center;
      border: 1px solid rgba(255,255,255,.8);
      border-radius: 16px;
      color: inherit;
      background: rgba(255,255,255,.56);
      cursor: pointer;
    }
    .control:disabled { cursor: wait; opacity: .5; }
    .control svg { width: 20px; fill: currentColor; }
    .wave { height: 32px; display: flex; align-items: center; justify-content: space-between; }
    .bar {
      width: 3px;
      height: var(--height);
      border-radius: 999px;
      background: currentColor;
      opacity: .65;
      transform-origin: center;
    }
    .time { text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; opacity: .72; }
    :host([state="loading"]) .bar { animation: breathe .8s ease-in-out infinite alternate; }
    :host([state="loading"]) .control svg { animation: spin 1s linear infinite; }
    :host([state="playing"]) .bar {
      animation: wave .68s ease-in-out infinite alternate;
      animation-delay: calc(var(--index) * -48ms);
    }
    :host([state="paused"]) .bar { opacity: .3; }
    :host([state="ended"]) .bar { height: 3px; opacity: .25; transition: .3s ease; }
    @keyframes breathe { to { opacity: .25; transform: scaleY(.6); } }
    @keyframes wave { from { transform: scaleY(.45); } to { transform: scaleY(1.25); } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 1ms !important; transition-duration: 1ms !important; }
    }
  </style>
  <section class="player" aria-label="语音播放器">
    <button class="control" type="button" aria-label="播放"></button>
    <div class="wave" aria-hidden="true"></div>
    <span class="time">00:00</span>
  </section>
`;
// ---- END VISUAL LAYER ------------------------------------------------------

const icons = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2a1.2 1.2 0 0 1 1.8-1l9 5.8a1.2 1.2 0 0 1 0 2l-9 5.8A1.2 1.2 0 0 1 8 16.8V5.2Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a7 7 0 1 1-6.4 4.2l1.7.7A5.2 5.2 0 1 0 12 6.8H9.8V5H12Zm-1.3 4 5.4 3-5.4 3V9Z"/></svg>',
  loading: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 8.5 12h-2.2A7 7 0 1 1 12 5V3Z"/></svg>'
};
const labels = { idle: '播放', loading: '正在生成语音', playing: '暂停', paused: '继续播放', ended: '重新播放' };
const heights = [8, 18, 27, 13, 30, 20, 11, 25, 16, 29, 13, 21];

// ---- BEHAVIOR CONTRACT: preserve when replacing the visual layer ----------
class CustomAuralisPlayer extends HTMLElement {
  static get observedAttributes() { return ['color']; }

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.append(template.content.cloneNode(true));
    this.audio = new Audio();
    this._objectUrl = null;
    this._requestController = null;
    this._control = this.shadowRoot.querySelector('.control');
    this._wave = this.shadowRoot.querySelector('.wave');
    this._time = this.shadowRoot.querySelector('.time');
    heights.forEach((height, index) => {
      const bar = document.createElement('i');
      bar.className = 'bar';
      bar.style.setProperty('--height', `${height}px`);
      bar.style.setProperty('--index', index);
      this._wave.append(bar);
    });
    this._control.addEventListener('click', () => this.toggle());
    this.audio.addEventListener('play', () => this._setState('playing'));
    this.audio.addEventListener('pause', () => {
      if (!this.audio.ended && this.state !== 'loading') {
        this._setState(this.audio.currentTime > 0 ? 'paused' : 'idle');
      }
    });
    this.audio.addEventListener('ended', () => this._setState('ended'));
    this.audio.addEventListener('loadedmetadata', () => this._renderDuration());
    this.audio.addEventListener('durationchange', () => this._renderDuration());
    this.audio.addEventListener('error', () => {
      this._setState('idle');
      this.dispatchEvent(new CustomEvent('playererror', {
        detail: { code: 'AUDIO_PLAYBACK_ERROR' }, bubbles: true
      }));
    });
    this._setState('idle');
  }

  connectedCallback() { this._applyColor(); }
  disconnectedCallback() {
    this._requestController?.abort();
    this.audio.pause();
    this._revokeObjectUrl();
  }
  attributeChangedCallback() { this._applyColor(); }
  get state() { return this.getAttribute('state') || 'idle'; }
  _applyColor() {
    this.style.setProperty('--player-color', this.getAttribute('color') || '#D8CEF2');
  }
  _setState(state) {
    if (!Object.hasOwn(labels, state)) return;
    this.setAttribute('state', state);
    this._control.disabled = state === 'loading';
    this._control.setAttribute('aria-label', labels[state]);
    this._control.innerHTML = state === 'playing' ? icons.pause
      : state === 'loading' ? icons.loading : state === 'ended' ? icons.replay : icons.play;
    if (state === 'loading') this._time.textContent = '···';
    else this._renderDuration();
    this.dispatchEvent(new CustomEvent('statechange', { detail: { state }, bubbles: true }));
  }
  _renderDuration() {
    const total = Math.max(0, Math.round(Number.isFinite(this.audio.duration) ? this.audio.duration : 0));
    this._time.textContent = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }
  _revokeObjectUrl() {
    if (!this._objectUrl) return;
    URL.revokeObjectURL(this._objectUrl);
    this._objectUrl = null;
  }
  setLoading(loading) { this.audio.pause(); this._setState(loading ? 'loading' : 'idle'); }
  setAudioBlob(blob) {
    if (!(blob instanceof Blob) || !blob.type.startsWith('audio/')) throw new TypeError('setAudioBlob requires an audio Blob');
    this.audio.pause();
    this._revokeObjectUrl();
    this._objectUrl = URL.createObjectURL(blob);
    this.audio.src = this._objectUrl;
    this.audio.load();
    this._setState('idle');
  }
  setSource(url) {
    if (typeof url !== 'string' || !url.trim()) throw new TypeError('setSource requires a non-empty URL');
    this.audio.pause();
    this._revokeObjectUrl();
    this.audio.src = url;
    this.audio.load();
    this._setState('idle');
  }
  async synthesize(text, { endpoint = '/api/tts' } = {}) {
    const normalized = typeof text === 'string' ? text.trim() : '';
    if (normalized.length < 1 || normalized.length > 1000) throw new TypeError('text must contain 1 to 1000 characters');
    this._requestController?.abort();
    const controller = new AbortController();
    this._requestController = controller;
    this.setLoading(true);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: normalized }), signal: controller.signal
      });
      if (!response.ok) throw new Error('TTS_REQUEST_FAILED');
      const blob = await response.blob();
      if (!blob.type.startsWith('audio/')) throw new Error('INVALID_AUDIO_RESPONSE');
      this.setAudioBlob(blob);
      return blob;
    } catch (error) {
      if (this._requestController === controller) this._setState('idle');
      throw error;
    } finally {
      if (this._requestController === controller) this._requestController = null;
    }
  }
  async play() {
    if (!this.audio.src || this.state === 'loading') return;
    if (this.audio.ended) this.audio.currentTime = 0;
    await this.audio.play();
  }
  pause() { this.audio.pause(); }
  toggle() { if (this.state === 'playing') this.pause(); else void this.play(); }
  reset() { this.audio.pause(); if (this.audio.src) this.audio.currentTime = 0; this._setState('idle'); }
  previewState(state) { this.audio.pause(); this._setState(state); }
}

if (!customElements.get('cat-ear-player')) {
  customElements.define('cat-ear-player', CustomAuralisPlayer);
}

export { CustomAuralisPlayer };
