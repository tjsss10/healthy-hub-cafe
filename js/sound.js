/* Tiny synthesized UI sound kit (Web Audio). No audio files, ~0 KB to load. */
window.SFX = (() => {
  let ctx = null, master = null;
  let enabled = true;
  try { enabled = localStorage.getItem('hh-sound') !== 'off'; } catch (e) {}

  function ac() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
      master = ctx.createGain();
      master.gain.value = 0.55;
      // gentle room: short feedback delay for a soft, glassy tail
      const delay = ctx.createDelay(); delay.delayTime.value = 0.045;
      const fb = ctx.createGain(); fb.gain.value = 0.18;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      master.connect(ctx.destination);
      master.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone({ f = 600, f2 = null, t = 0.12, type = 'sine', vol = 0.25, at = 0, attack = 0.004 }) {
    const c = ac(); if (!c) return;
    const now = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, now);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, now + t);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + t);
    o.connect(g); g.connect(master);
    o.start(now); o.stop(now + t + 0.02);
  }

  function noise({ t = 0.18, from = 400, to = 2400, vol = 0.12, at = 0, q = 1.2 }) {
    const c = ac(); if (!c) return;
    const now = c.currentTime + at;
    const len = Math.floor(c.sampleRate * t);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(); s.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(from, now);
    bp.frequency.exponentialRampToValueAtTime(to, now + t);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + t * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, now + t);
    s.connect(bp); bp.connect(g); g.connect(master);
    s.start(now);
  }

  const kit = {
    // soft water-drop pop
    tap()    { tone({ f: 880, f2: 420, t: 0.09, vol: 0.22 }); tone({ f: 1760, f2: 1200, t: 0.04, vol: 0.05 }); },
    // crisp glass tick
    tick()   { tone({ f: 2200, f2: 1800, t: 0.035, type: 'triangle', vol: 0.09 }); },
    // two-step select
    select() { tone({ f: 660, t: 0.08, vol: 0.18 }); tone({ f: 990, t: 0.12, vol: 0.16, at: 0.055 }); },
    // airy sheet whoosh up
    open()   { noise({ t: 0.22, from: 300, to: 2600, vol: 0.10 }); tone({ f: 520, f2: 780, t: 0.16, vol: 0.06 }); },
    close()  { noise({ t: 0.18, from: 2200, to: 300, vol: 0.08 }); },
    // bright rising chime triad (added to tray)
    add()    { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ f, t: 0.32, vol: 0.13, at: i * 0.055, type: 'sine' })); tone({ f: 2093, t: 0.25, vol: 0.03, at: 0.2 }); },
    remove() { tone({ f: 520, f2: 260, t: 0.14, type: 'triangle', vol: 0.12 }); },
    toggle() { tone({ f: 740, t: 0.05, type: 'square', vol: 0.04 }); tone({ f: 1100, t: 0.06, vol: 0.12, at: 0.03 }); },
    // celebratory shimmer (counter mode)
    reveal() { [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone({ f, t: 0.5, vol: 0.09, at: i * 0.06 })); noise({ t: 0.5, from: 3000, to: 8000, vol: 0.03, q: 0.6 }); },
    swipe()  { noise({ t: 0.12, from: 900, to: 1800, vol: 0.06 }); },
  };

  function play(name) {
    if (!enabled) return;
    try { (kit[name] || kit.tap)(); } catch (e) {}
  }
  function buzz(ms = 8) { if (enabled && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) {} } }

  return {
    play, buzz,
    get enabled() { return enabled; },
    set(on) { enabled = on; try { localStorage.setItem('hh-sound', on ? 'on' : 'off'); } catch (e) {} if (on) ac(); },
    unlock() { if (enabled) ac(); },
  };
})();
