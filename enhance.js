;(function () {
  'use strict';
  if (document.__claudeRtlEnhanced) return;
  document.__claudeRtlEnhanced = true;

  /* ── RTL detection ── */
  function detectDir(text) {
    var rtl = (text.match(/[֐-׿؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g) || []).length;
    var ltr = (text.match(/[a-zA-Z]/g) || []).length;
    return rtl > ltr ? 'rtl' : 'ltr';
  }

  /* ── Apply RTL to lists and tables (CSS alone can't flip list markers) ── */
  function enhanceBlock(root) {
    root.querySelectorAll('ul, ol').forEach(function (list) {
      var dir = detectDir(list.textContent || '');
      if (dir === 'rtl') {
        list.setAttribute('dir', 'rtl');
        list.querySelectorAll('li').forEach(function (li) { li.setAttribute('dir', 'rtl'); });
      }
    });
    root.querySelectorAll('table').forEach(function (table) {
      var dir = detectDir(table.textContent || '');
      table.setAttribute('dir', dir);
    });
    root.querySelectorAll('blockquote').forEach(function (bq) {
      var dir = detectDir(bq.textContent || '');
      if (dir === 'rtl') bq.setAttribute('dir', 'rtl');
    });
  }

  /* ── Pin conversations ── */
  var PINS_KEY = 'claude-rtl-pins-v1';

  function getPins() {
    try { return JSON.parse(localStorage.getItem(PINS_KEY) || '[]'); } catch (e) { return []; }
  }
  function savePins(pins) {
    try { localStorage.setItem(PINS_KEY, JSON.stringify(pins)); } catch (e) {}
  }
  function togglePin(id) {
    var pins = getPins();
    var idx = pins.indexOf(id);
    if (idx >= 0) pins.splice(idx, 1); else pins.push(id);
    savePins(pins);
    return pins.includes ? pins.includes(id) : (pins.indexOf(id) >= 0);
  }

  function injectPinBtn(item) {
    if (item.querySelector('.crtl-pin')) return;
    var id = (item.getAttribute('data-id') ||
              item.getAttribute('aria-label') ||
              (item.textContent || '').trim().slice(0, 40));
    if (!id) return;

    var pinned = getPins().indexOf(id) >= 0;
    var btn = document.createElement('button');
    btn.className = 'crtl-pin';
    btn.title = pinned ? 'Unpin' : 'Pin conversation';
    btn.textContent = pinned ? '📌' : '⊙';
    btn.style.cssText = [
      'position:absolute', 'top:6px', 'inset-inline-end:6px',
      'background:none', 'border:none', 'cursor:pointer',
      'font-size:13px', 'opacity:' + (pinned ? '1' : '0.35'),
      'padding:2px', 'border-radius:3px', 'z-index:10',
      'transition:opacity .15s'
    ].join(';');

    btn.addEventListener('mouseenter', function () { btn.style.opacity = '1'; });
    btn.addEventListener('mouseleave', function () { btn.style.opacity = getPins().indexOf(id) >= 0 ? '1' : '0.35'; });

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      e.preventDefault();
      var nowPinned = togglePin(id);
      btn.textContent = nowPinned ? '📌' : '⊙';
      btn.style.opacity = nowPinned ? '1' : '0.35';
      btn.title = nowPinned ? 'Unpin' : 'Pin conversation';
    });

    item.style.position = 'relative';
    item.appendChild(btn);
  }

  function scanPinTargets() {
    /* Claude Code sidebar conversation items — try multiple selector patterns
       since CSS modules hash the class names; we look for structural clues */
    var candidates = document.querySelectorAll([
      '[class*="historyItem"]',
      '[class*="conversationItem"]',
      '[class*="chatItem"]',
      '[class*="sessionItem"]',
      '[class*="thread"]',
      '[role="listitem"]',
      '[role="option"]'
    ].join(','));
    candidates.forEach(injectPinBtn);
  }

  /* ── Floating quick-nav (jump between H1/H2/H3 in current response) ── */
  function buildQuickNav() {
    var existing = document.getElementById('crtl-quicknav');
    if (existing) existing.remove();

    var headings = Array.from(document.querySelectorAll('h1,h2,h3'));
    if (headings.length < 2) return;

    var nav = document.createElement('div');
    nav.id = 'crtl-quicknav';
    nav.style.cssText = [
      'position:fixed', 'bottom:80px', 'inset-inline-end:16px',
      'background:#1e1e1e', 'border:1px solid #ffffff20',
      'border-radius:8px', 'padding:6px 0', 'z-index:9999',
      'max-height:220px', 'overflow-y:auto',
      'box-shadow:0 4px 16px #00000060', 'min-width:160px',
      'font-family:var(--vscode-font-family,Segoe UI,Arial,sans-serif)',
      'font-size:11px'
    ].join(';');

    var header = document.createElement('div');
    header.style.cssText = 'padding:4px 10px 6px;color:#d97757;font-weight:700;font-size:10px;letter-spacing:.5px;border-bottom:1px solid #ffffff15;margin-bottom:4px;';
    header.textContent = '▸ ניווט מהיר';
    nav.appendChild(header);

    headings.forEach(function (h, i) {
      var item = document.createElement('div');
      var indent = h.tagName === 'H1' ? 0 : h.tagName === 'H2' ? 10 : 20;
      item.style.cssText = 'padding:3px 10px 3px ' + (10 + indent) + 'px;cursor:pointer;color:#ccc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;';
      var prefix = h.tagName === 'H1' ? '●' : h.tagName === 'H2' ? '◆' : '◇';
      item.textContent = prefix + ' ' + (h.textContent || '').trim().slice(0, 30);
      item.addEventListener('mouseenter', function () { item.style.background = '#ffffff10'; item.style.color = '#fff'; });
      item.addEventListener('mouseleave', function () { item.style.background = ''; item.style.color = '#ccc'; });
      item.addEventListener('click', function () { h.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      nav.appendChild(item);
    });

    var closeBtn = document.createElement('button');
    closeBtn.textContent = '✕';
    closeBtn.style.cssText = 'position:absolute;top:4px;inset-inline-end:6px;background:none;border:none;cursor:pointer;color:#666;font-size:11px;';
    closeBtn.addEventListener('click', function () { nav.remove(); });
    nav.appendChild(closeBtn);

    document.body.appendChild(nav);
  }

  /* Keyboard: Ctrl+Shift+N = quick nav */
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey && e.shiftKey && e.key === 'N') { e.preventDefault(); buildQuickNav(); }
  });

  /* ── MutationObserver: watch for new content ── */
  function init() {
    enhanceBlock(document.body);
    scanPinTargets();

    var obs = new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        m.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1) return;
          enhanceBlock(n);
          scanPinTargets();
        });
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    setTimeout(init, 300);
  }
})();
