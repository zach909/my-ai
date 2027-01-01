/**
 * Several people in one chat, for the chat page at `/` (docs/PEOPLE_CHAT.md).
 *
 * The People button puts a row of everybody in the chat above the message box. You are always on somebody's side: tap
 * a name, swipe the chat sideways, or press Alt+Left / Alt+Right. What you send is that person's message, also on an
 * AI's side, where you are the AI. Sending only adds to the chat. "/go" is the one thing that makes an AI write.
 *
 * It is a property of the one chat (interface/chat-list.ts saves it with the messages), not another kind of chat. Each
 * message carries who wrote it: `from: { id, name, hand }`, `hand` when it was typed here and not by the AI.
 *
 * Plain DOM, no library. The client script lives inside the page's template string, so it holds no backtick, and every
 * backslash in it is doubled.
 */
import { MAX_PEOPLE, ME, NAME_MAX, NEUROCLAW } from '../models && skills/core/people-chat.js';

export const PEOPLE_CSS = `
  #ncp-toggle { background: none; border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 4px 12px; min-height: 44px; font: inherit; font-size: 13px; cursor: pointer; }
  #ncp-toggle[aria-pressed="true"] { background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); }
  #ncp-bar { position: relative; z-index: 2; padding: 10px 24px 4px; display: flex; flex-direction: column; gap: 6px; }
  #ncp-bar[hidden], #ncp-form[hidden], #ncp-form [hidden] { display: none; }
  .ncp-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  #ncp-sides { display: contents; }
  .ncp-side, .ncp-btn {
    display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 5px 14px 5px 6px; max-width: 100%;
    background: rgba(240,240,240,.07); border: 1px solid var(--border); border-radius: 999px; color: var(--text);
    font: inherit; font-size: 13px; cursor: pointer; transition: all .3s cubic-bezier(.34,1.56,.64,1);
  }
  .ncp-btn { padding: 5px 14px; }
  .ncp-btn.primary { background: rgba(185,185,185,.16); border-color: rgba(185,185,185,.5); color: #d8d8d8; }
  .ncp-side:hover, .ncp-btn:hover { background: rgba(185,185,185,.28); }
  .ncp-side:active, .ncp-btn:active { transform: scale(.95); }
  .ncp-side[aria-checked="true"] { background: rgba(230,230,230,.9); border-color: #f0f0f0; color: #151515; }
  .ncp-face { flex: 0 0 auto; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-weight: 600; background: rgba(185,185,185,.22); }
  .ncp-side[aria-checked="true"] .ncp-face { background: rgba(20,20,20,.14); }
  .ncp-who { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ncp-tag { font-size: 11px; opacity: .7; }
  #ncp-hint { font-size: 12px; opacity: .75; line-height: 1.45; }
  #ncp-form { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: 24px; background: rgba(21,21,21,.94); box-shadow: 0 12px 32px rgba(0,0,0,.45); }
  #ncp-form input[type=text], #ncp-form select { min-height: 44px; min-width: 0; flex: 1 1 180px; max-width: 320px; font: inherit; font-size: 14px; color: var(--text); background: rgba(11,13,16,.5); border: 1px solid var(--border); border-radius: 999px; padding: 8px 16px; }
  #ncp-form select option { background: #1b1b1b; }
  #ncp-form fieldset { border: 0; display: flex; flex-wrap: wrap; gap: 8px; }
  .ncp-pick { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; padding: 5px 14px; border: 1px solid var(--border); border-radius: 999px; font-size: 13px; cursor: pointer; }
  .ncp-pick input { accent-color: #b6b6b6; margin: 0; }
  #ncp-err { color: #ff9aa8; font-size: 12px; }
  #ncp-err:empty { display: none; }
  /* The chat from the side you are on: that person's messages are on the right, everybody else's on the left. */
  body.ncp-on .message.ncp-mine { align-self: flex-end; background: rgba(185,185,185,.1); border-color: rgba(185,185,185,.3); }
  body.ncp-on .message.ncp-theirs { align-self: flex-start; background: rgba(232,234,237,.05); border-color: var(--border); }
  body.ncp-on .message.ncp-mine > .nc-tools { left: auto; right: 12px; }
  body.ncp-on .message.ncp-theirs > .nc-tools { left: 12px; right: auto; }
  .ncp-by { font-size: 12px; font-weight: 600; opacity: .85; margin-bottom: 2px; }
  .ncp-by span { font-weight: 400; opacity: .75; }
  .ncp-files { font-size: 12px; opacity: .7; margin-top: 4px; }
  /* These only shape an ordinary reply, or run the AI without /go. */
  body.ncp-on #nc-ideas, body.ncp-on #neurons-wrap, body.ncp-on #questions-wrap, body.ncp-on #persistence-wrap, body.ncp-on #route-wrap, body.ncp-on #dial-profile { display: none; }
  /* A sideways swipe is ours: without these the browser goes a page back. */
  html:has(body.ncp-on) { overscroll-behavior-x: none; }
  /* The chat slides in from the side: without this a phone makes the page wider for it, and keeps it so. */
  html:has(body.ncp-on), body.ncp-on { overflow-x: clip; }
  body.ncp-on #chat-container { overscroll-behavior-x: contain; overflow-x: hidden; touch-action: pan-y; width: 100%; }
  @media (max-width: 520px) { #ncp-bar { padding: 8px 16px 2px; } }
  @media (prefers-reduced-motion: reduce) { .ncp-side, .ncp-btn { transition: none; } }
`;

/** Goes in the header, beside Chats. */
export const PEOPLE_HEADER_HTML = `<button type="button" id="ncp-toggle" aria-pressed="false" aria-controls="ncp-bar" title="Several people in this chat: write from anyone's side, the AI's too. Only /go makes an AI write.">People</button>`;

/** Goes between the chat and the message box. */
export const PEOPLE_HTML = `
<div id="ncp-bar" hidden>
  <form id="ncp-form" aria-label="A person in this chat" autocomplete="off" hidden>
    <div class="ncp-row">
      <label for="ncp-name" class="sr-only">Name</label>
      <input type="text" id="ncp-name" maxlength="${NAME_MAX}" placeholder="Name">
      <fieldset id="ncp-kinds">
        <legend class="sr-only">Is there an AI?</legend>
        <label class="ncp-pick"><input type="radio" name="ncp-kind" value="none">No AI</label>
        <label class="ncp-pick"><input type="radio" name="ncp-kind" value="own">AI</label>
        <label class="ncp-pick"><input type="radio" name="ncp-kind" value="linked">Someone else's AI</label>
      </fieldset>
      <label for="ncp-link" class="sr-only">Whose AI</label>
      <select id="ncp-link" hidden></select>
    </div>
    <div id="ncp-err" role="alert"></div>
    <div class="ncp-row">
      <button type="submit" class="ncp-btn primary" id="ncp-save">Add</button>
      <button type="button" class="ncp-btn" id="ncp-cancel">Cancel</button>
      <button type="button" class="ncp-btn" id="ncp-remove">Remove from chat</button>
    </div>
  </form>
  <div class="ncp-row">
    <div id="ncp-sides" role="radiogroup" aria-label="Whose side you are on"></div>
    <button type="button" class="ncp-btn" id="ncp-add">+ Add a person</button>
    <button type="button" class="ncp-btn" id="ncp-edit">Edit</button>
  </div>
  <div id="ncp-hint" aria-live="polite"></div>
</div>`;

/**
 * ncPeople, for the page:
 *   install({ entries, relook, hint, busy, save, toast, chat })
 *   get() / set(state)      what is saved with the chat (null: an ordinary chat)
 *   on(), side()            whether sending only adds to the chat, and whose side you are on
 *   from()                  the `from` of a message typed now; role() its role ('assistant' on an AI's side)
 *   readGo(text)            null when it is not /go; { ais: [person] } or { error }
 *   readStop(text)          whether it is /stop
 *   made(entry)             a message typed here from somebody else's side
 *   dress(div, entry)       puts the name on a message and the message on its side
 */
export const PEOPLE_CLIENT_JS = `
window.ncPeople = (function () {
  var api = null, st = null, editing = null;
  function $(id) { return document.getElementById(id); }
  function fresh(on) {
    return { on: on, side: '${ME}', people: [{ id: '${ME}', name: 'You', ai: 'none' }, { id: '${NEUROCLAW}', name: 'Neuroclaw', ai: 'linked', link: '${ME}' }] };
  }
  function state() { return st || fresh(false); }
  function find(id) { return state().people.find(function (p) { return p.id === id; }); }
  function on() { return !!(st && st.on); }
  function side() { return find(state().side) || state().people[0]; }
  function tag(p) {
    if (!p || p.ai === 'none') return '';
    var owner = p.ai === 'linked' && find(p.link);
    return !owner ? 'AI' : owner.id === '${ME}' && owner.name === 'You' ? 'your AI' : owner.name + '\\u2019s AI';
  }
  // Who wrote a message. One from before the people came in, or an ordinary one, is yours or Neuroclaw's.
  function writer(entry) {
    var id = entry.from ? entry.from.id : entry.role === 'user' ? '${ME}' : '${NEUROCLAW}';
    return find(id) || { id: id, name: (entry.from && entry.from.name) || (id === '${ME}' ? 'You' : 'Neuroclaw'), ai: 'none' };
  }
  function made(entry) { return !!(entry && entry.from && entry.from.hand && entry.from.id !== '${ME}'); }
  function aisOf(p) {
    // On an AI's side it is that AI. On a person's side it is their AI; without one, the first AI in the chat.
    if (p.ai !== 'none') return [p];
    var ais = state().people.filter(function (q) { return q.ai !== 'none'; });
    var theirs = ais.filter(function (q) { return q.ai === 'linked' && q.link === p.id; });
    return (theirs.length ? theirs : ais).slice(0, 1);
  }
  function readGo(text) {
    var m = /^\\/go(?:\\s+([\\s\\S]*))?$/i.exec(String(text).trim());
    if (!m) return null;
    var want = (m[1] || '').trim().toLowerCase().replace(/^@/, '');
    var ais = state().people.filter(function (p) { return p.ai !== 'none'; });
    if (!ais.length) return { error: 'There is no AI in this chat. Add one first.' };
    if (!want) return { ais: aisOf(side()) };
    if (want === 'all') return { ais: ais };
    var p = state().people.find(function (q) { return q.name.toLowerCase() === want; });
    if (p && p.ai === 'none') { var its = ais.filter(function (q) { return q.link === p.id; }); if (its.length) return { ais: its.slice(0, 1) }; return { error: p.name + ' has no AI.' }; }
    if (p) return { ais: [p] };
    return { error: 'No AI here is called that. Type /go, /go all, or /go and one of: ' + ais.map(function (q) { return q.name; }).join(', ') };
  }
  function readStop(text) { return /^\\/stop$/i.test(String(text).trim()); }
  function dress(div, entry) {
    var show = on() || made(entry);
    var by = div.querySelector(':scope > .ncp-by');
    if (!show) { if (by) by.remove(); div.classList.remove('ncp-mine', 'ncp-theirs'); return; }
    var p = writer(entry);
    if (!by) { by = document.createElement('div'); by.className = 'ncp-by'; div.insertBefore(by, div.firstChild); }
    by.textContent = p.name;
    var t = tag(p);
    if (t) { var s = document.createElement('span'); s.textContent = ' \\u00b7 ' + t; by.appendChild(s); }
    if (p.ai !== 'none' && made(entry)) by.title = 'Typed by you as ' + p.name; else by.removeAttribute('title');
    div.classList.toggle('ncp-mine', p.id === side().id);
    div.classList.toggle('ncp-theirs', p.id !== side().id);
  }

  function chip(p) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ncp-side';
    b.dataset.person = p.id;
    b.setAttribute('role', 'radio');
    var here = p.id === side().id;
    b.setAttribute('aria-checked', String(here));
    b.tabIndex = here ? 0 : -1;
    var face = document.createElement('span');
    face.className = 'ncp-face';
    face.setAttribute('aria-hidden', 'true');
    face.textContent = Array.from(p.name)[0].toUpperCase();
    var who = document.createElement('span');
    who.className = 'ncp-who';
    who.textContent = p.name;
    b.appendChild(face); b.appendChild(who);
    if (tag(p)) { var t = document.createElement('span'); t.className = 'ncp-tag'; t.textContent = tag(p); b.appendChild(t); }
    b.onclick = function () { go(p.id); };
    return b;
  }
  function render() {
    var s = side(), box = $('ncp-sides');
    document.body.classList.toggle('ncp-on', on());
    $('ncp-bar').hidden = !on();
    $('ncp-toggle').setAttribute('aria-pressed', String(on()));
    box.textContent = '';
    state().people.forEach(function (p) { box.appendChild(chip(p)); });
    $('ncp-add').hidden = state().people.length >= ${MAX_PEOPLE};
    $('ncp-edit').textContent = s.id === '${ME}' ? 'Edit your name' : 'Edit ' + s.name;
    var you = s.id === '${ME}' && s.name === 'You';
    var next = aisOf(s)[0];
    $('ncp-hint').textContent = (you ? 'You are on your own side.' : 'You are ' + s.name + '. Swipe back to be yourself.')
      + ' Sending only adds to the chat. ' + (next ? '/go makes ' + next.name + ' write, /stop ends it.' : 'There is no AI here for /go.');
    api.hint(!on() ? null : you ? 'Type a message, or /go' : 'Write as ' + s.name + ', or /go');
    api.relook();
    if (window.ncCollab) ncCollab.draw();
  }
  function slide(way) {
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || !api.chat.animate) return;
    api.chat.animate([{ transform: 'translateX(' + way * 70 + 'px)', opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
  }
  /** Go to somebody's side. */
  function go(id) {
    if (!on() || !find(id) || id === side().id) return;
    var list = state().people.map(function (p) { return p.id; });
    var way = list.indexOf(id) > list.indexOf(st.side) ? 1 : -1;
    var focused = document.activeElement && document.activeElement.classList.contains('ncp-side');
    st.side = id;
    closeForm();
    render();
    slide(way);
    api.save();
    if (focused) { var b = $('ncp-sides').querySelector('[aria-checked="true"]'); if (b) b.focus(); }
  }
  function step(by) {
    var list = state().people, at = list.indexOf(side()) + by;
    if (at >= 0 && at < list.length) go(list[at].id);
  }

  function kind() { var r = document.querySelector('input[name="ncp-kind"]:checked'); return r ? r.value : 'none'; }
  function openForm(p) {
    editing = p || null;
    $('ncp-form').hidden = false;
    $('ncp-err').textContent = '';
    $('ncp-name').value = p ? p.name : '';
    $('ncp-save').textContent = p ? 'Save' : 'Add';
    $('ncp-remove').hidden = !p || p.id === '${ME}';
    $('ncp-kinds').hidden = !!p && p.id === '${ME}';
    document.querySelectorAll('input[name="ncp-kind"]').forEach(function (r) { r.checked = r.value === (p ? p.ai : 'none'); });
    var sel = $('ncp-link');
    sel.textContent = '';
    state().people.forEach(function (q) {
      if (p && q.id === p.id) return;
      var o = document.createElement('option');
      o.value = q.id;
      o.textContent = 'Linked to ' + (q.id === '${ME}' && q.name === 'You' ? 'you' : q.name);
      sel.appendChild(o);
    });
    if (p && p.link) sel.value = p.link;
    else { var last = state().people.filter(function (q) { return q.ai === 'none' && (!p || q.id !== p.id); }).pop(); if (last) sel.value = last.id; }
    showLink();
    $('ncp-name').focus();
  }
  function showLink() { $('ncp-link').hidden = kind() !== 'linked' || $('ncp-kinds').hidden; }
  function closeForm() {
    var form = $('ncp-form'), had = form.contains(document.activeElement);
    form.hidden = true; editing = null;
    // The keyboard stays by the form's button, in the panel (collab-panel.ts) or in the row.
    if (had) { var b = form.parentNode.querySelector('[data-k="add"]') || $('ncp-add'); b.focus(); }
  }
  function saveForm() {
    if (api.busy()) { $('ncp-err').textContent = 'Wait until the answer being written is there, then try again.'; return; }
    var name = $('ncp-name').value.replace(/\\s+/g, ' ').trim();
    var err = $('ncp-err');
    if (!name) { err.textContent = 'Give them a name.'; return; }
    // /go picks an AI by its name, so no two people share one, and nobody is called "all".
    if (name.toLowerCase() === 'all' || state().people.some(function (q) { return !(editing && q.id === editing.id) && q.name.toLowerCase() === name.toLowerCase(); })) { err.textContent = 'That name is taken.'; return; }
    var p = editing;
    // From the collaborate panel the form also opens in an ordinary chat. Saving it makes it a chat with several people.
    if (!on()) { st = st || fresh(true); st.on = true; p = p && find(p.id); }
    if (!p) { p = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }; st.people.push(p); }
    p.name = name;
    p.ai = p.id === '${ME}' ? 'none' : kind();
    delete p.link;
    if (p.ai === 'linked') p.link = $('ncp-link').value;
    var added = !editing;
    closeForm();
    render();
    api.save();
    if (added) go(p.id);
  }
  function removePerson() {
    if (!editing || editing.id === '${ME}' || !on() || api.busy()) return;
    var gone = editing.id;
    st.people = st.people.filter(function (p) { return p.id !== gone; });
    st.people.forEach(function (p) { if (p.link === gone) { p.ai = 'own'; delete p.link; } });
    if (st.side === gone) st.side = '${ME}';
    closeForm();
    render();
    api.save();
  }
  function toggle() {
    if (api.busy()) return;
    closeForm();
    if (on()) {
      st.on = false;
      st.side = '${ME}';
      // Nobody was added and nothing was written for anybody else: it is an ordinary chat again, nothing to keep.
      if (JSON.stringify(st) === JSON.stringify(fresh(false)) && !api.entries().some(function (e) { return e.from && made(e); })) st = null;
    } else { st = st || fresh(true); st.on = true; }
    render();
    api.save();
  }

  // A swipe is one finger across the chat, or two fingers across a touchpad (a sideways wheel).
  function scrollsSideways(el) {
    for (; el && el !== api.chat; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
    return false;
  }
  function swipes(chat) {
    var from = null, sum = 0, spent = false, quiet = 0;
    chat.addEventListener('touchstart', function (e) {
      from = on() && e.touches.length === 1 && !scrollsSideways(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    }, { passive: true });
    chat.addEventListener('touchend', function (e) {
      if (!from) return;
      var dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y;
      from = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
    }, { passive: true });
    chat.addEventListener('wheel', function (e) {
      if (!on() || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || scrollsSideways(e.target)) return;
      e.preventDefault();
      clearTimeout(quiet);
      quiet = setTimeout(function () { sum = 0; spent = false; }, 160);
      sum += e.deltaX;
      if (!spent && Math.abs(sum) > 60) { spent = true; step(sum > 0 ? 1 : -1); } // one side for one swipe, however long
    }, { passive: false });
  }

  return {
    install: function (page) {
      api = page;
      $('ncp-toggle').onclick = toggle;
      $('ncp-add').onclick = function () { openForm(null); };
      $('ncp-edit').onclick = function () { if (editing) closeForm(); else openForm(side()); };
      $('ncp-cancel').onclick = closeForm;
      $('ncp-remove').onclick = removePerson;
      $('ncp-kinds').onchange = showLink;
      $('ncp-form').onsubmit = function (e) { e.preventDefault(); saveForm(); };
      $('ncp-form').onkeydown = function (e) { if (e.key === 'Escape') { e.preventDefault(); closeForm(); } };
      $('ncp-sides').onkeydown = function (e) {
        var by = e.altKey ? 0 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (by) { e.preventDefault(); step(by); }
      };
      document.addEventListener('keydown', function (e) {
        if (!on() || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
        e.preventDefault();
        step(e.key === 'ArrowRight' ? 1 : -1);
      });
      swipes(api.chat);
    },
    get: function () { return st; },
    set: function (s) { st = s && Array.isArray(s.people) ? s : null; closeForm(); render(); },
    /** Everybody in the chat, for /go: also in an ordinary chat, where it is you and Neuroclaw. */
    all: state,
    on: on,
    side: side,
    /** For the collaborate panel: go to a side, open the form (an id: to edit them), close it, and whose AI somebody is. */
    go: go,
    form: function (id) { openForm(id ? find(id) : null); },
    closeForm: closeForm,
    tag: tag,
    writer: writer,
    from: function () { return { id: side().id, name: side().name, hand: true }; },
    role: function () { return side().ai === 'none' ? 'user' : 'assistant'; },
    readGo: readGo,
    readStop: readStop,
    made: made,
    dress: dress
  };
})();
`;
