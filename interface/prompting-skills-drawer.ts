/** Searchable prompting-skills drawer for the chat header. */
export const PROMPTING_SKILLS_CSS = String.raw`
  #nc-skills-toggle { border:1px solid var(--border); border-radius:999px; background:rgba(242,242,242,.07); color:var(--text);
    min-width:38px; min-height:38px; padding:0 12px; font:inherit; font-size:20px; cursor:pointer; }
  #nc-skills-toggle:hover, #nc-skills-toggle[aria-expanded=true] { background:rgba(185,185,185,.2); border-color:var(--primary); }
  #nc-skills-drawer { position:fixed; z-index:60; top:64px; right:16px; width:min(480px,calc(100vw - 24px)); max-height:min(78vh,760px);
    overflow:auto; padding:16px; border:1px solid var(--border); border-radius:26px; background:rgba(20,20,22,.96); color:var(--text);
    box-shadow:0 24px 70px rgba(0,0,0,.55); backdrop-filter:blur(24px); }
  #nc-skills-drawer[hidden] { display:none; }
  #nc-skills-drawer h2 { margin:0; font-size:16px; }
  #nc-skills-drawer .nc-skills-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  #nc-skills-search { flex:1 1 180px; min-width:0; min-height:42px; padding:8px 13px; border:1px solid var(--border); border-radius:999px;
    background:rgba(0,0,0,.25); color:inherit; font:inherit; }
  #nc-skills-results { display:grid; gap:8px; margin-top:12px; }
  .nc-skill-card { display:flex; align-items:flex-start; gap:10px; padding:11px 12px; border:1px solid var(--border); border-radius:18px; background:rgba(255,255,255,.045); }
  .nc-skill-icon { width:34px; height:34px; display:grid; place-items:center; flex:0 0 auto; border-radius:12px; background:rgba(255,255,255,.08); font-size:20px; }
  .nc-skill-copy { min-width:0; flex:1; }
  .nc-skill-copy strong { display:block; font-size:13px; }
  .nc-skill-copy p { margin:2px 0 0; font-size:12px; opacity:.68; line-height:1.4; }
  .nc-skill-action { border:1px solid var(--border); border-radius:999px; background:rgba(255,255,255,.08); color:inherit; padding:7px 11px; min-height:36px; cursor:pointer; font:inherit; font-size:12px; }
  .nc-skill-action:focus-visible, #nc-skills-toggle:focus-visible, #nc-skills-search:focus-visible { outline:2px solid var(--primary-light); outline-offset:2px; }
  .nc-skills-section { margin-top:14px; }
  .nc-skills-section h3 { font-size:11px; text-transform:uppercase; letter-spacing:.07em; opacity:.6; margin:0 0 7px; }
  #nc-skills-status { min-height:18px; margin-top:8px; font-size:12px; opacity:.7; }
  @media(max-width:520px) { #nc-skills-toggle { min-height:44px; min-width:44px; } #nc-skills-drawer { top:58px; right:8px; width:calc(100vw - 16px); max-height:82vh; } .nc-skill-action { min-height:44px; } }
`;
export const PROMPTING_SKILLS_HEADER_HTML = '<button type="button" id="nc-skills-toggle" aria-label="Show more: prompting skills" aria-controls="nc-skills-drawer" aria-expanded="false" title="Show more · Prompting Skills">＋</button>';
export const PROMPTING_SKILLS_DRAWER_HTML = `
<section id="nc-skills-drawer" role="dialog" aria-label="Prompting Skills" hidden>
  <div class="nc-skills-row" style="justify-content:space-between"><h2>Show more · Prompting Skills</h2><button type="button" class="nc-skill-action" id="nc-skills-close">Close</button></div>
  <p style="font-size:12px;opacity:.65;margin:4px 0 10px">Search the store, add skills, or click a date-aware prompt to use it. Nothing runs until you send a message.</p>
  <div class="nc-skills-row"><label for="nc-skills-search" class="sr-only">Search prompting skills</label><input id="nc-skills-search" type="search" placeholder="Search skills in the store…" autocomplete="off"></div>
  <div id="nc-skills-seasonal" class="nc-skills-section"></div>
  <div id="nc-skills-results" aria-live="polite"></div>
  <div id="nc-skills-status" role="status"></div>
</section>`;
export const PROMPTING_SKILLS_CLIENT_JS = `
(function () {
  var toggle = document.getElementById('nc-skills-toggle');
  var drawer = document.getElementById('nc-skills-drawer');
  if (!toggle || !drawer) return;
  var search = document.getElementById('nc-skills-search');
  var results = document.getElementById('nc-skills-results');
  var seasonal = document.getElementById('nc-skills-seasonal');
  var status = document.getElementById('nc-skills-status');
  var input = document.getElementById('input');
  var builtIns = [], installed = [], published = [];
  var active = false;
  function node(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function button(text, fn) {
    var b = node('button', 'nc-skill-action', text); b.type = 'button'; b.addEventListener('click', fn); return b;
  }
  function open(value) {
    active = value; drawer.hidden = !value; toggle.setAttribute('aria-expanded', String(value));
    if (value) { refresh(); search.focus(); }
  }
  toggle.addEventListener('click', function () { open(drawer.hidden); });
  document.getElementById('nc-skills-close').addEventListener('click', function () { open(false); toggle.focus(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && active) { open(false); toggle.focus(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.altKey) { e.preventDefault(); open(true); }
  });
  document.addEventListener('click', function (e) {
    if (active && !drawer.contains(e.target) && !toggle.contains(e.target)) open(false);
  });
  search.addEventListener('input', render);
  function request(url, options) {
    return fetch(url, options || {}).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw new Error(data.error || ('Request failed (' + r.status + ')'));
        return data;
      });
    });
  }
  function refresh() {
    status.textContent = 'Loading the Skill Store…';
    Promise.all([request('/api/prompting-skills'), request('/api/store')]).then(function (data) {
      builtIns = data[0].builtIn || []; installed = data[0].installed || [];
      published = (data[1].catalog && data[1].catalog.prompting) || [];
      status.textContent = '';
      render();
    }).catch(function (e) { status.textContent = 'Could not load skills: ' + e.message; });
    renderSeasonal();
  }
  function promptSkill(icon, title, description, prompt) {
    var card = node('article', 'nc-skill-card');
    card.appendChild(node('span', 'nc-skill-icon', icon));
    var copy = node('div', 'nc-skill-copy');
    copy.appendChild(node('strong', '', title)); copy.appendChild(node('p', '', description));
    card.appendChild(copy);
    card.appendChild(button('Use', function () {
      var prefix = '[' + title + ' prompting skill] ' + prompt + '\\n\\n';
      input.value = prefix + input.value; input.focus(); input.setSelectionRange(input.value.length, input.value.length);
      input.dispatchEvent(new Event('input', { bubbles:true }));
      status.textContent = title + ' added to your message. Review it, then send when ready.';
      open(false);
    }));
    return card;
  }
  function hemisphere() {
    var zone = '';
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    return /^(Australia|Pacific\/Auckland|Pacific\/Fiji|Pacific\/Tongatapu|America\/Argentina|America\/Sao_Paulo|America\/Santiago|Africa\/Johannesburg|Indian\/Mauritius)/.test(zone) ? 'south' : 'north';
  }
  function seasonFor(date) {
    var m = date.getMonth(), south = hemisphere() === 'south';
    var season = m === 11 || m <= 1 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn';
    if (south) season = ({ winter:'summer', summer:'winter', spring:'autumn', autumn:'spring' })[season];
    return season;
  }
  function renderSeasonal() {
    seasonal.textContent = '';
    var date = new Date(), month = date.getMonth() + 1, day = date.getDate();
    var quickTitle = node('h3', '', 'Quick prompts');
    seasonal.appendChild(quickTitle);
    var quick = node('div', 'nc-skills-row');
    quick.appendChild(promptSkill('🧭', 'The Coach', 'Candid guidance for the hard-but-right choice.', 'Be a candid, principled coach. Help identify the hard-but-right option, explain the trade-offs plainly, challenge avoidance respectfully, and give concrete next steps. Do not shame, flatter, or take control.'));
    var personas = ['🏴‍☠️ Pirate','🧙 Wizard','🕵️ Detective','🤖 Robot','🧛 Vampire','🧑‍🚀 Astronaut','🧑‍🍳 Chef','🤠 Cowboy','🥷 Ninja','🧜 Mermaid','🦖 Dinosaur','👽 Alien','🧚 Fairy','🧑‍🔬 Mad Scientist','🦸 Superhero','🤡 Comedian','🎩 Victorian Gentleman','🧘 Zen Monk'];
    var surprise = button('🎭 Random personality', function () {
      var persona = personas[Math.floor(Math.random() * personas.length)];
      var prompt = 'Adopt a playful fictional ' + persona.slice(2) + ' conversational personality. Use a distinctive voice and fitting mannerisms while staying clear, accurate, respectful, and useful. Do not claim to literally be this character.\\n\\n';
      input.value = prompt + input.value; input.focus(); input.dispatchEvent(new Event('input', { bubbles:true }));
      status.textContent = 'Random personality selected: ' + persona + '. Review your message, then send when ready.'; open(false);
    });
    quick.appendChild(surprise); seasonal.appendChild(quick);
    var title = node('h3', '', 'Appearing automatically for your date');
    seasonal.appendChild(title);
    var section = node('div', 'nc-skills-row');
    var seasons = { spring:['🌸','Spring','Explore seasonal nature, growth, weather, and traditions.'], summer:['☀️','Summer','Explore summer science, nature, outdoor ideas, and seasonal traditions.'], autumn:['🍂','Autumn','Explore harvests, changing leaves, migration, and seasonal science.'], winter:['❄️','Winter','Explore winter weather, astronomy, wildlife, and seasonal traditions.'] };
    var s = seasonFor(date), item = seasons[s];
    section.appendChild(promptSkill(item[0], item[1], item[2], 'Use a ' + s + ' perspective. Connect the answer to relevant seasonal science, nature, traditions, and practical ideas.'));
    var observances = {
      '1-1':['🎆','New Year','Reflect on the year ahead, milestones, and plans.'],
      '2-14':['💌','Valentine’s Day','Explore the history, meaning, and traditions of Valentine’s Day.'],
      '3-14':['🥧','Pi Day','Explore pi, mathematics, patterns, and surprising applications.'],
      '4-22':['🌍','Earth Day','Explore environmental science, ecosystems, and practical conservation.'],
      '6-8':['🌊','World Oceans Day','Explore ocean science, marine life, and ocean conservation.'],
      '10-31':['🎃','Halloween','Explore Halloween history, folklore, creativity, and traditions.'],
      '11-10':['🔬','World Science Day','Explore scientific thinking, discoveries, and evidence.'],
      '12-20':['✨','Year-end','Review the year, compare milestones, and plan what comes next.']
    };
    var key = month + '-' + day;
    if (observances[key]) {
      var o = observances[key];
      section.appendChild(promptSkill(o[0], o[1], o[2], o[2] + ' Give useful context and distinguish established facts from folklore or speculation.'));
    }
    seasonal.appendChild(section);
  }
  function render() {
    var q = search.value.trim().toLowerCase(); results.textContent = '';
    var installedNames = {};
    installed.forEach(function (s) { installedNames[s.name] = true; });
    var all = builtIns.concat(published.map(function (p) { return { name:p.name, title:p.title, description:p.description, author:p.author, published:true }; }));
    var shown = all.filter(function (s) { return !q || [s.name,s.title,s.description,s.author].join(' ').toLowerCase().indexOf(q) >= 0; });
    if (!shown.length) results.appendChild(node('p', 'small dim', 'No matching skills. Try another search.'));
    shown.forEach(function (s) {
      var card = node('article', 'nc-skill-card');
      card.appendChild(node('span', 'nc-skill-icon', '✦'));
      var copy = node('div', 'nc-skill-copy'); copy.appendChild(node('strong', '', s.title || s.name));
      copy.appendChild(node('p', '', s.description || 'A reusable prompting skill from the store.'));
      card.appendChild(copy);
      if (!s.published) card.appendChild(node('span', 'nc-skill-action', installedNames[s.name] ? 'Added' : 'Built in'));
      else if (installedNames[s.name]) card.appendChild(node('span', 'nc-skill-action', 'Added'));
      else card.appendChild(button('Add', function () {
        var b = this; b.disabled = true; b.textContent = 'Adding…';
        request('/api/prompting-skills/install', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name:s.name}) })
          .then(function () { status.textContent = 'Added ' + (s.title || s.name) + '.'; refresh(); })
          .catch(function (e) { status.textContent = e.message; b.disabled = false; b.textContent = 'Add'; });
      }));
      card.appendChild(button('Use', function () {
        var prompt = 'Apply the prompting skill "' + (s.title || s.name) + '". ' + (s.description || '') + '\\n\\n';
        input.value = prompt + input.value; input.focus(); input.dispatchEvent(new Event('input', { bubbles:true }));
        status.textContent = 'Skill prompt added to your message. Review it, then send when ready.';
        open(false);
      }));
      results.appendChild(card);
    });
  }
})();
`;
