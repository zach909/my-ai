// What NeuroClaw does inside a web page. One self-contained function: the extension injects it into the page with
// chrome.scripting.executeScript (in the extension's own isolated world, so the page cannot see or change it) every
// time it needs to read or touch the page. Nothing is injected into pages unless a job, a recording or a button the
// person pressed asks for it.
//
// It must not use anything from outside its own body: executeScript sends only the function's text.
//
//   pageAgent('read', { filter })            the page as an outline, each element you can act on with a ref (r12)
//   pageAgent('text')                         title, address and readable text
//   pageAgent('find', { query })              the elements that best match a description
//   pageAgent('describe', { ref })            what an element is (for the safety check before acting on it)
//   pageAgent('point', { ref })               scroll it into view and say where its middle is (for a real click)
//   pageAgent('click' | 'type' | 'select' | 'scroll' | 'fill' | 'upload' | 'key', ...)   act without real input
//   pageAgent('tables', { index })            tables, grids and repeated lists as rows of cells
//   pageAgent('links', { match })             links with their text and address
//   pageAgent('inspect', { selector | ref })  live DOM, attributes and computed styles of one element
//   pageAgent('gate')                         is this a sign-in page or a CAPTCHA (the job pauses for the person)
//   pageAgent('waitText', { text })           is that text on the page yet
//   pageAgent('locate', { selector, text })   a recorded step's element, as a ref
//   pageAgent('record', { on })               start or stop recording the person's clicks and typing (for shortcuts)
export function pageAgent(op, args) {
  args = args || {};
  const S = (window.__ncAgent = window.__ncAgent || { byRef: new Map(), refOf: new WeakMap(), n: 0, rec: null });
  const MAX_LINES = 600, MAX_CHARS = 40000;

  const clean = (t, n) => { t = String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); return n && t.length > n ? t.slice(0, n - 1) + '…' : t; };
  const refFor = (el) => {
    let r = S.refOf.get(el);
    if (!r) { r = 'r' + (++S.n); S.refOf.set(el, r); }
    S.byRef.set(r, new WeakRef(el));
    return r;
  };
  const byRef = (r) => {
    const w = S.byRef.get(String(r || '').replace(/^\[|\]$/g, ''));
    const el = w && w.deref();
    if (!el || !el.isConnected) throw new Error(`No element ${r} on the page now. Call read_page again: the page has changed.`);
    return el;
  };
  const visible = (el) => {
    if (!(el instanceof Element)) return false;
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const textOf = (id) => { const e = document.getElementById(id); return e ? e.innerText || e.textContent || '' : ''; };
  const nameOf = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria, 100);
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = lb.split(/\s+/).map(textOf).join(' '); if (clean(t)) return clean(t, 100); }
    if (el.id) { try { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l && clean(l.innerText)) return clean(l.innerText, 100); } catch (e) { /* odd id */ } }
    const wrap = el.closest('label');
    if (wrap && wrap !== el && clean(wrap.innerText)) return clean(wrap.innerText, 100);
    for (const a of ['placeholder', 'alt', 'title', 'name']) { const v = el.getAttribute(a); if (v && clean(v)) return clean(v, 100); }
    if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type)) return clean(el.value, 100);
    return clean(el.innerText || el.textContent, 100);
  };
  const roleOf = (el) => {
    const r = el.getAttribute('role');
    if (r) return r;
    const t = el.tagName;
    if (t === 'A' && el.hasAttribute('href')) return 'link';
    if (t === 'BUTTON' || t === 'SUMMARY') return 'button';
    if (t === 'SELECT') return 'combobox';
    if (t === 'TEXTAREA') return 'textbox';
    if (t === 'INPUT') {
      const ty = (el.type || 'text').toLowerCase();
      if (ty === 'hidden') return null;
      if (/^(button|submit|reset|image)$/.test(ty)) return 'button';
      if (ty === 'checkbox' || ty === 'radio' || ty === 'range' || ty === 'file') return ty === 'range' ? 'slider' : ty === 'file' ? 'file' : ty;
      if (ty === 'search') return 'searchbox';
      return 'textbox';
    }
    if (/^H[1-6]$/.test(t)) return 'heading';
    if (t === 'IMG' && el.getAttribute('alt')) return 'img';
    if (el.isContentEditable && (!el.parentElement || !el.parentElement.isContentEditable)) return 'textbox';
    if (t === 'NAV') return 'navigation';
    if (t === 'MAIN') return 'main';
    if (t === 'FORM') return 'form';
    if (t === 'DIALOG') return 'dialog';
    if (el.hasAttribute('onclick') || (el.tabIndex >= 0 && el.hasAttribute('tabindex'))) return 'clickable';
    return null;
  };
  const ACTIONABLE = /^(link|button|textbox|searchbox|combobox|checkbox|radio|slider|file|switch|tab|menuitem|menuitemcheckbox|menuitemradio|option|clickable|spinbutton|treeitem|gridcell)$/;
  const LANDMARK = /^(navigation|main|form|dialog|banner|contentinfo|search|region|complementary|alertdialog|alert)$/;
  const isPassword = (el) => el.tagName === 'INPUT' && el.type === 'password';
  const isCard = (el) => {
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    const hint = `${el.name || ''} ${el.id || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''}`.toLowerCase();
    return /^cc-(number|csc|exp)/.test(ac) || /(card.?number|cc-?num|cvv|cvc|security code|one.?time code|otp)/.test(hint) || ac === 'one-time-code';
  };
  const stateOf = (el) => {
    const bits = [];
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') bits.push('disabled');
    if (el.checked || el.getAttribute('aria-checked') === 'true') bits.push('checked');
    if (el.getAttribute('aria-expanded') === 'true') bits.push('expanded');
    if (el.getAttribute('aria-selected') === 'true') bits.push('selected');
    if (el.required) bits.push('required');
    if (isPassword(el)) bits.push('password: the person types it');
    else if (isCard(el)) bits.push('card or code: the person types it');
    return bits.length ? ` (${bits.join(', ')})` : '';
  };
  const valueOf = (el) => {
    if (isPassword(el) || isCard(el)) return el.value ? ' value=•••' : '';
    if (el.tagName === 'SELECT') { const o = el.selectedOptions && el.selectedOptions[0]; return o ? ` value="${clean(o.text, 60)}"` : ''; }
    if ('value' in el && typeof el.value === 'string' && el.value && el.tagName !== 'BUTTON' && el.tagName !== 'A') return ` value="${clean(el.value, 80)}"`;
    if (el.isContentEditable) { const t = clean(el.innerText, 80); return t ? ` text="${t}"` : ''; }
    return '';
  };
  const directText = (el) => { let t = ''; for (const c of el.childNodes) if (c.nodeType === 3) t += c.textContent; return clean(t); };

  // Every element in document order, through open shadow roots.
  function* walk(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let n = w.currentNode;
    while (n) {
      if (n !== root || root.nodeType === 1) yield n;
      if (n.shadowRoot) yield* walk(n.shadowRoot);
      n = w.nextNode();
    }
  }
  const skipTag = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|PATH|META|LINK|HEAD)$/;

  function outline(filter) {
    const lines = [];
    let chars = 0, frames = 0, skipUnder = null;
    const push = (l) => { if (lines.length < MAX_LINES && chars < MAX_CHARS) { lines.push(l); chars += l.length + 1; } };
    for (const el of walk(document.body || document.documentElement)) {
      if (skipUnder && skipUnder.contains(el)) continue;
      skipUnder = null;
      if (skipTag.test(el.tagName.toUpperCase())) { skipUnder = el; continue; }
      if (el.tagName === 'IFRAME') { frames++; continue; }
      const role = roleOf(el);
      if (role && ACTIONABLE.test(role)) {
        if (!visible(el)) continue;
        push(`[${refFor(el)}] ${role} "${nameOf(el)}"${valueOf(el)}${stateOf(el)}${role === 'link' ? ` -> ${clean(el.getAttribute('href'), 80)}` : ''}`);
        if (role !== 'clickable') skipUnder = el;
        continue;
      }
      if (role === 'heading') { if (visible(el)) push(`${'#'.repeat(Number(el.tagName[1]) || Number(el.getAttribute('aria-level')) || 2)} ${clean(el.innerText, 150)}`); skipUnder = el; continue; }
      if (role && LANDMARK.test(role)) { if (visible(el)) push(`-- ${role}${nameOf(el) && role !== 'main' ? ` "${clean(nameOf(el), 50)}"` : ''} --`); }
      if (filter === 'interactive') continue;
      if (role === 'img') { if (visible(el)) push(`img "${clean(el.getAttribute('alt'), 100)}"`); continue; }
      const t = directText(el);
      if (t.length >= 2 && visible(el)) push(clean(t, 300));
    }
    const head = `Page: ${clean(document.title, 120)}\nAddress: ${location.href}\nScrolled ${Math.round(scrollY)} of ${Math.max(0, document.documentElement.scrollHeight - innerHeight)} px`;
    const tail = (lines.length >= MAX_LINES || chars >= MAX_CHARS ? '\n[... more below: scroll or use find ...]' : '') + (frames ? `\n(${frames} embedded frame(s) not read)` : '');
    return `${head}\n\n${lines.join('\n')}${tail}`;
  }

  function find(query) {
    const words = clean(query).toLowerCase().split(/\s+/).filter(w => w.length > 1 && !/^(the|a|an|to|of|on|in|for|button|link|field|box)$/.test(w));
    const typeHint = /\b(box|field|input|search)\b/i.test(query) ? 'text' : /\bbutton\b/i.test(query) ? 'button' : /\blink\b/i.test(query) ? 'link' : '';
    const scored = [];
    for (const el of walk(document.body)) {
      const role = roleOf(el);
      if (!role || !ACTIONABLE.test(role) || !visible(el)) continue;
      const hay = `${nameOf(el)} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('title') || ''} ${el.id} ${el.name || ''}`.toLowerCase();
      let score = 0;
      for (const w of words) if (hay.includes(w)) score += 2;
      if (words.length && hay.includes(words.join(' '))) score += 3;
      if (typeHint === 'text' && /textbox|searchbox|combobox/.test(role)) score += 1.5;
      if (typeHint === 'button' && role === 'button') score += 1;
      if (typeHint === 'link' && role === 'link') score += 1;
      if (score > 0) scored.push({ el, role, score });
    }
    scored.sort((a, b) => b.score - a.score);
    if (!scored.length) return `Nothing on the page matched "${clean(query, 80)}". Try read_page.`;
    return scored.slice(0, 10).map(x => `[${refFor(x.el)}] ${x.role} "${nameOf(x.el)}"${valueOf(x.el)}${stateOf(x.el)}`).join('\n');
  }

  function describe(el) {
    const form = el.form || el.closest('form');
    const submitText = form ? clean([...form.querySelectorAll('button, input[type=submit]')].map(b => b.innerText || b.value).join(' '), 200) : '';
    const formHasSecret = form ? [...form.querySelectorAll('input')].some(i => isPassword(i) || isCard(i)) : false;
    const tag = el.tagName.toLowerCase();
    const type = (el.type || '').toLowerCase();
    return {
      tag, type, role: roleOf(el) || tag, name: nameOf(el),
      password: isPassword(el), card: isCard(el),
      submits: !!form && (type === 'submit' || (tag === 'button' && type !== 'button' && type !== 'reset')),
      inForm: !!form, formAction: form ? clean(form.getAttribute('action'), 200) : '', formText: submitText, formHasSecret,
      href: el.getAttribute('href') ? new URL(el.getAttribute('href'), location.href).href : '',
      download: el.hasAttribute('download'), target: el.getAttribute('target') || '',
      editable: el.isContentEditable || /^(input|textarea|select)$/.test(tag),
    };
  }

  function point(el) {
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) };
  }

  const setValue = (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, 'value') && Object.getOwnPropertyDescriptor(proto, 'value').set;
    if (set) set.call(el, v); else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const refuseSecret = (el) => { if (isPassword(el) || isCard(el)) throw new Error('That is a password, card or code field. NeuroClaw never types those: ask the person (wait_for_person).'); };

  function typeInto(el, text, clear) {
    refuseSecret(el);
    el.focus();
    if (el.isContentEditable) {
      if (clear) { document.execCommand('selectAll', false); document.execCommand('delete', false); }
      document.execCommand('insertText', false, text);
      return;
    }
    if (!('value' in el)) throw new Error('That element does not take text.');
    setValue(el, (clear ? '' : el.value) + text);
  }

  function selectorFor(el) {
    if (el.id && /^[A-Za-z][\w-]{0,60}$/.test(el.id) && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
    for (const a of ['data-testid', 'data-test', 'name', 'aria-label']) {
      const v = el.getAttribute(a);
      if (v) { const sel = `${el.tagName.toLowerCase()}[${a}="${CSS.escape(v)}"]`; try { if (document.querySelectorAll(sel).length === 1) return sel; } catch (e) { /* skip */ } }
    }
    const parts = [];
    let n = el;
    while (n && n.nodeType === 1 && n !== document.body && parts.length < 6) {
      let p = n.tagName.toLowerCase();
      const sib = n.parentElement ? [...n.parentElement.children].filter(c => c.tagName === n.tagName) : [];
      if (sib.length > 1) p += `:nth-of-type(${sib.indexOf(n) + 1})`;
      parts.unshift(p);
      n = n.parentElement;
    }
    return parts.join(' > ');
  }

  function tables(index) {
    const found = [];
    for (const t of document.querySelectorAll('table')) {
      if (!visible(t)) continue;
      const rows = [...t.rows].map(r => [...r.cells].map(c => clean(c.innerText, 500))).filter(r => r.some(Boolean));
      if (rows.length >= 1) found.push({ kind: 'table', name: clean((t.caption && t.caption.innerText) || t.getAttribute('aria-label') || '', 80), rows });
    }
    for (const g of document.querySelectorAll('[role=grid], [role=table], [role=treegrid]')) {
      if (g.tagName === 'TABLE' || !visible(g)) continue;
      const rows = [...g.querySelectorAll('[role=row]')].map(r => [...r.querySelectorAll('[role=cell], [role=gridcell], [role=columnheader], [role=rowheader]')].map(c => clean(c.innerText, 500))).filter(r => r.some(Boolean));
      if (rows.length) found.push({ kind: 'grid', name: clean(g.getAttribute('aria-label') || '', 80), rows });
    }
    // Repeated lists with no table (search results, product cards, inbox rows): siblings with the same shape.
    for (const list of document.querySelectorAll('ul, ol, [role=list], [role=feed], tbody, div')) {
      if (found.length >= 30) break;
      const kids = [...list.children].filter(visible);
      if (kids.length < 3 || list.closest('table')) continue;
      const sig = (k) => `${k.tagName}.${[...k.classList].sort().join('.')}`;
      const first = sig(kids[0]);
      if (kids.filter(k => sig(k) === first).length < Math.max(3, kids.length * 0.8)) continue;
      if (list.tagName === 'DIV' && kids[0].children.length < 2) continue;
      const rows = kids.map(k => { const parts = [...k.querySelectorAll('h1,h2,h3,h4,a,span,p,time,strong,td')].filter(e => !e.children.length).map(e => clean(e.innerText, 200)).filter(Boolean); return [...new Set(parts)].slice(0, 12); }).filter(r => r.length);
      if (rows.length >= 3 && !found.some(f => f.rows.length === rows.length && f.rows[0].join() === rows[0].join())) found.push({ kind: 'list', name: clean(list.getAttribute('aria-label') || '', 80), rows });
    }
    if (index === undefined || index === null || index === '') {
      if (!found.length) return { text: 'No tables, grids or repeated lists found on this page. Use page_text or read_page.', data: { tables: [] } };
      return { text: found.map((f, i) => `${i}: ${f.kind}${f.name ? ` "${f.name}"` : ''}, ${f.rows.length} rows, first row: ${f.rows[0].slice(0, 6).join(' | ')}`).join('\n') + '\nCall extract_table with index to get one.', data: { count: found.length } };
    }
    const f = found[Number(index)];
    if (!f) return { text: `There is no table ${index}; there are ${found.length}.`, ok: false };
    const shown = f.rows.slice(0, 300);
    return { text: `${f.kind}${f.name ? ` "${f.name}"` : ''}: ${f.rows.length} rows${f.rows.length > shown.length ? ' (first 300 shown)' : ''}\n` + shown.map(r => r.join(' | ')).join('\n'), data: { rows: f.rows } };
  }

  function gate() {
    const pw = [...document.querySelectorAll('input[type=password]')].some(visible);
    const capFrame = [...document.querySelectorAll('iframe')].some(f => /recaptcha|hcaptcha|challenges\.cloudflare|turnstile|arkoselabs|funcaptcha|captcha/i.test(f.src || f.title || ''));
    const capEl = !!document.querySelector('.g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form, #cf-challenge-running, [data-sitekey]');
    const body = clean(document.body ? document.body.innerText : '', 3000).toLowerCase();
    const capText = /verify (that )?you are (a )?human|are you a robot|i'm not a robot|complete the security check|unusual traffic/.test(body);
    if (capFrame || capEl || capText) return { kind: 'captcha', why: 'This page shows a CAPTCHA or a "verify you are human" check.' };
    if (pw) return { kind: 'login', why: 'This page asks for a password (a sign-in page).' };
    return { kind: null };
  }

  function record(on) {
    if (!on) { if (S.rec) { document.removeEventListener('click', S.rec.click, true); document.removeEventListener('change', S.rec.change, true); document.removeEventListener('keydown', S.rec.key, true); S.rec = null; } return 'stopped'; }
    if (S.rec) return 'already recording';
    const send = (step) => { try { chrome.runtime.sendMessage({ type: 'rec-step', step: { ...step, url: location.href } }); } catch (e) { /* the extension reloaded */ } };
    const target = (e) => { const p = e.composedPath ? e.composedPath()[0] : e.target; return p instanceof Element ? (p.closest('a,button,input,select,textarea,[role],[onclick],[contenteditable=true],label,summary') || p) : null; };
    S.rec = {
      click: (e) => { const el = target(e); if (!el || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(button|submit|checkbox|radio)$/i.test(el.type || '')) return; send({ kind: 'click', selector: selectorFor(el), text: nameOf(el) }); },
      change: (e) => { const el = target(e); if (!el) return; if (isPassword(el) || isCard(el)) { send({ kind: 'wait', reason: `Type your ${isPassword(el) ? 'password' : 'card or code'} (not recorded)` }); return; } if (el.tagName === 'SELECT') send({ kind: 'select', selector: selectorFor(el), text: nameOf(el), value: el.value }); else if ('value' in el && !/^(checkbox|radio|button|submit|file)$/i.test(el.type || '')) send({ kind: 'type', selector: selectorFor(el), text: nameOf(el), value: el.value }); },
      key: (e) => { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') { const el = target(e); if (el && !isPassword(el)) { if ('value' in el) send({ kind: 'type', selector: selectorFor(el), text: nameOf(el), value: el.value }); send({ kind: 'key', keys: 'Enter', selector: selectorFor(el) }); } } },
    };
    document.addEventListener('click', S.rec.click, true);
    document.addEventListener('change', S.rec.change, true);
    document.addEventListener('keydown', S.rec.key, true);
    return 'recording';
  }

  const ok = (text, data) => ({ ok: true, text, data });
  try {
    switch (op) {
      case 'read': return ok(outline(args.filter === 'interactive' ? 'interactive' : 'all'));
      case 'text': {
        const main = document.querySelector('main, article, [role=main]') || document.body;
        const t = (main.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
        return ok(`Page: ${clean(document.title, 120)}\nAddress: ${location.href}\n\n${t.length > 60000 ? t.slice(0, 60000) + '\n[... cut ...]' : t}`);
      }
      case 'find': return ok(find(args.query));
      case 'describe': return ok('', describe(byRef(args.ref)));
      case 'point': { const el = byRef(args.ref); return ok('', { ...point(el), focusable: el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) }); }
      case 'focus': { const el = byRef(args.ref); refuseSecret(el); point(el); el.focus(); if (args.clear) { if (el.isContentEditable) { document.execCommand('selectAll', false); document.execCommand('delete', false); } else if ('value' in el) setValue(el, ''); } return ok('', { editable: el.isContentEditable || 'value' in el }); }
      case 'focused': { const el = document.activeElement; return ok('', el && el !== document.body ? describe(el) : null); }
      case 'click': {
        if (args.ref) { const el = byRef(args.ref); point(el); el.focus && el.focus(); el.click(); return ok(`Clicked ${roleOf(el) || el.tagName.toLowerCase()} "${nameOf(el)}".`); }
        const el = document.elementFromPoint(Number(args.x), Number(args.y));
        if (!el) throw new Error('Nothing is at that point.');
        el.click();
        return ok(`Clicked ${el.tagName.toLowerCase()} "${nameOf(el)}" at ${args.x},${args.y}.`);
      }
      case 'type': { const el = byRef(args.ref); typeInto(el, String(args.text || ''), !!args.clear); if (args.submit) { const f = el.form; if (f && f.requestSubmit) f.requestSubmit(); else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); } return ok(`Typed ${String(args.text || '').length} characters into "${nameOf(el)}"${args.submit ? ' and pressed Enter' : ''}.`); }
      case 'select': {
        const el = byRef(args.ref);
        const want = clean(args.value).toLowerCase();
        if (el.tagName === 'SELECT') {
          const o = [...el.options].find(x => x.value.toLowerCase() === want || clean(x.text).toLowerCase() === want) || [...el.options].find(x => clean(x.text).toLowerCase().includes(want));
          if (!o) throw new Error(`No option "${args.value}". Options: ${[...el.options].map(x => clean(x.text)).slice(0, 30).join(', ')}`);
          setValue(el, o.value);
          return ok(`Chose "${clean(o.text)}" in "${nameOf(el)}".`);
        }
        el.click();
        const opt = [...document.querySelectorAll('[role=option], [role=menuitem], li')].find(x => visible(x) && clean(x.innerText).toLowerCase() === want) || [...document.querySelectorAll('[role=option], [role=menuitem]')].find(x => visible(x) && clean(x.innerText).toLowerCase().includes(want));
        if (!opt) return ok(`Opened "${nameOf(el)}"; read_page to see its options.`);
        opt.click();
        return ok(`Chose "${clean(opt.innerText, 60)}".`);
      }
      case 'scroll': {
        if (args.ref) { point(byRef(args.ref)); return ok('Scrolled to the element.'); }
        const d = args.direction;
        if (d === 'top') scrollTo(0, 0); else if (d === 'bottom') scrollTo(0, document.documentElement.scrollHeight);
        else scrollBy(0, (d === 'up' ? -1 : 1) * Math.round(innerHeight * 0.8));
        return ok(`Scrolled ${d || 'down'}; now ${Math.round(scrollY)} of ${Math.max(0, document.documentElement.scrollHeight - innerHeight)} px.`);
      }
      case 'fill': {
        const done = [];
        for (const f of args.fields || []) {
          let el = null;
          if (f.ref) el = byRef(f.ref);
          else if (f.label) {
            const want = clean(f.label).toLowerCase();
            el = [...walk(document.body)].find(e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && visible(e) && nameOf(e).toLowerCase() === want)
              || [...walk(document.body)].find(e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && visible(e) && nameOf(e).toLowerCase().includes(want));
          }
          if (!el) { done.push(`- "${f.label || f.ref}": not found`); continue; }
          if (isPassword(el) || isCard(el)) { done.push(`- "${nameOf(el)}": left for the person (password, card or code)`); continue; }
          if (el.tagName === 'SELECT') { const o = [...el.options].find(x => clean(x.text).toLowerCase() === clean(f.value).toLowerCase() || x.value === f.value); if (o) setValue(el, o.value); done.push(`- "${nameOf(el)}": ${o ? 'chose ' + clean(o.text) : 'no such option'}`); continue; }
          if (el.type === 'checkbox' || el.type === 'radio') { const want = /^(true|yes|on|1|checked)$/i.test(String(f.value)); if (el.checked !== want) el.click(); done.push(`- "${nameOf(el)}": ${want ? 'checked' : 'unchecked'}`); continue; }
          typeInto(el, String(f.value ?? ''), true);
          done.push(`- "${nameOf(el)}": filled`);
        }
        return ok(`Filled the form:\n${done.join('\n')}`);
      }
      case 'upload': {
        const el = byRef(args.ref);
        if (!(el.tagName === 'INPUT' && el.type === 'file')) throw new Error('That is not a file field. Look for an input of role "file" in read_page.');
        const dt = new DataTransfer();
        for (const f of args.files || []) {
          const bin = atob(f.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          dt.items.add(new File([bytes], f.name, { type: f.type || 'application/octet-stream' }));
        }
        el.files = dt.files;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return ok(`Put ${dt.files.length} file(s) into "${nameOf(el)}": ${[...dt.files].map(f => f.name).join(', ')}.`);
      }
      case 'key': {
        const el = document.activeElement || document.body;
        const key = String(args.keys || '');
        el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
        if (key === 'Enter' && el.form && el.form.requestSubmit) el.form.requestSubmit();
        return ok(`Pressed ${key}.`);
      }
      case 'tables': { const r = tables(args.index); return r.ok === false ? { ok: false, text: r.text } : ok(r.text, r.data); }
      case 'links': {
        const m = clean(args.match).toLowerCase();
        const out = [...document.querySelectorAll('a[href]')].filter(visible).map(a => ({ text: clean(a.innerText || a.getAttribute('aria-label'), 120), href: a.href })).filter(l => !m || l.text.toLowerCase().includes(m) || l.href.toLowerCase().includes(m));
        const seen = new Set();
        const uniq = out.filter(l => (seen.has(l.href + l.text) ? false : seen.add(l.href + l.text)));
        return ok(`${uniq.length} link(s)${uniq.length > 300 ? ' (first 300)' : ''}:\n` + uniq.slice(0, 300).map(l => `${l.text || '(no text)'} -> ${l.href}`).join('\n'), { rows: [['text', 'address'], ...uniq.map(l => [l.text, l.href])] });
      }
      case 'inspect': {
        let el = null;
        if (args.ref) el = byRef(args.ref);
        else if (args.selector) { try { el = document.querySelector(String(args.selector)); } catch (e) { throw new Error('That is not a valid CSS selector.'); } }
        if (!el) return { ok: false, text: 'No element matches.' };
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const keys = ['display', 'position', 'width', 'height', 'margin', 'padding', 'color', 'background-color', 'font-size', 'font-family', 'font-weight', 'line-height', 'border', 'border-radius', 'opacity', 'visibility', 'z-index', 'overflow', 'flex-direction', 'justify-content', 'align-items', 'gap', 'grid-template-columns'];
        const html = el.outerHTML.replace(/\s+/g, ' ');
        return ok([
          `<${el.tagName.toLowerCase()}> selector: ${selectorFor(el)}${args.ref ? '' : ` (${document.querySelectorAll(String(args.selector)).length} match)`}`,
          `box: x ${Math.round(r.left)}, y ${Math.round(r.top)}, ${Math.round(r.width)} x ${Math.round(r.height)} px; visible: ${visible(el)}`,
          `attributes: ${[...el.attributes].map(a => `${a.name}="${clean(a.value, 80)}"`).join(' ') || '(none)'}`,
          `styles: ${keys.map(k => `${k}: ${cs.getPropertyValue(k)}`).join('; ')}`,
          `children: ${el.children.length}; text: "${clean(el.innerText, 200)}"`,
          `html: ${html.length > 3000 ? html.slice(0, 3000) + '…' : html}`,
        ].join('\n'));
      }
      case 'gate': return ok('', gate());
      case 'waitText': return ok('', { found: (document.body ? document.body.innerText : '').toLowerCase().includes(clean(args.text).toLowerCase()) });
      case 'locate': {
        let el = null;
        try { if (args.selector) el = document.querySelector(args.selector); } catch (e) { /* not a selector any more */ }
        if (el && args.text && nameOf(el) && !nameOf(el).toLowerCase().includes(clean(args.text).toLowerCase().slice(0, 20))) el = null;
        if (!el && args.text) { const want = clean(args.text).toLowerCase(); el = [...walk(document.body)].find(e => { const r = roleOf(e); return r && ACTIONABLE.test(r) && visible(e) && nameOf(e).toLowerCase() === want; }) || null; }
        if (!el) return { ok: false, text: `Could not find "${args.text || args.selector}" on this page.` };
        return ok(refFor(el), { ref: refFor(el) });
      }
      case 'record': return ok(record(!!args.on));
      default: return { ok: false, text: `Unknown page operation ${op}.` };
    }
  } catch (e) {
    return { ok: false, text: String((e && e.message) || e) };
  }
}
