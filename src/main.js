// Entry point: bootstraps Apex Turbo 3D with graceful WebGL detection

import { RacingGame } from './game.js';

function boot() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) return;

  try {
    window.__APEX_GAME__ = new RacingGame(canvas);
  } catch (err) {
    console.error('Failed to initialize 3D Racing Game:', err);
    const box = document.createElement('div');
    box.style.cssText = [
      'position:fixed', 'inset:0', 'display:grid', 'place-items:center',
      'background:#090d16', 'color:#f8fafc', 'padding:24px', 'text-align:center',
      'font-family:system-ui,sans-serif', 'z-index:999'
    ].join(';');
    box.innerHTML = `
      <div style="max-width:440px;background:#111827;border:1px solid rgba(255,255,255,.15);border-radius:16px;padding:24px;">
        <h2 style="margin-bottom:10px;color:#ef4444;">خطا در اجرای گرافیک سه‌بعدی (WebGL)</h2>
        <p style="font-size:14px;color:#cbd5e1;line-height:1.7;">
          لطفاً مطمئن شوید مرورگر شما از WebGL پشتیبانی می‌کند و شتاب‌دهنده سخت‌افزاری فعال است.
        </p>
        <p style="margin-top:10px;font-size:12px;color:#94a3b8;direction:ltr;">${String(err && err.message || err)}</p>
      </div>
    `;
    document.body.appendChild(box);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
