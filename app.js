// Dashboard logic. Reads WhatsApp Web's local data from the open WhatsApp tab,
// shows a preview, and builds the export files in this page. Nothing is uploaded.
(function () {
  'use strict';
  const W = window.WAX;
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const el = (tag, props, kids) => {
    const n = document.createElement(tag);
    if (props) for (const k of Object.keys(props)) {
      if (k === 'class') n.className = props[k];
      else if (k === 'text') n.textContent = props[k];
      else if (k in n) n[k] = props[k];
      else n.setAttribute(k, props[k]);
    }
    for (const kid of kids || []) if (kid) n.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    return n;
  };
  const fmt = (n) => Number(n).toLocaleString();
  const WA_URL = 'https://web.whatsapp.com/';
  const PREVIEW_LIMIT = 300;
  const hasChrome = typeof chrome !== 'undefined' && chrome.tabs && chrome.scripting;
  const params = new URLSearchParams(location.search);

  const SOURCES = [
    { id: 'groups', label: 'Group members', desc: 'People in the groups you pick' },
    { id: 'saved', label: 'Saved contacts', desc: 'Your address book on WhatsApp' },
    { id: 'chats', label: 'Chat contacts', desc: 'People you have a one-to-one chat with' },
    { id: 'all', label: 'Everyone', desc: 'Saved, unsaved, chats and all group members' },
  ];

  const state = {
    raw: null, model: null, demo: params.get('demo') === '1', waTabId: null,
    source: 'groups', selected: new Set(), groupQuery: '', rows: [],
    filters: { q: '', saved: 'any', phoneOnly: false, country: '', adminsOnly: false, excludeMe: true },
    merge: false, perGroupSheets: false, members: 'current',
    columns: new Set(W.COLUMNS.map((c) => c.id)),
  };
  try {
    const saved = JSON.parse(localStorage.getItem('wax-columns') || 'null');
    if (Array.isArray(saved) && saved.length) state.columns = new Set(saved.filter((id) => W.COLUMNS.some((c) => c.id === id)));
  } catch (e) { /* ignore */ }

  // ---------- Connection ----------
  function setStatus(kind, text) {
    const s = $('#status');
    s.className = 'pill' + (kind ? ' ' + kind : '');
    s.textContent = text;
  }

  async function findWaTab() {
    const tabs = await chrome.tabs.query({ url: WA_URL + '*' });
    return tabs.find((t) => !t.discarded && t.status === 'complete') || tabs[0] || null;
  }

  function showEmpty(kind, detail) {
    $('#app').hidden = true;
    $('#empty').hidden = false;
    $('#btn-backup').disabled = true;
    const title = $('#empty-title'), text = $('#empty-text'), steps = $('#empty-steps'), action = $('#empty-action');
    steps.replaceChildren();
    const addSteps = (list) => list.forEach((s) => steps.appendChild(el('li', { text: s })));
    $('#empty-detail').textContent = detail || '';
    action.hidden = false;
    if (kind === 'no-tab') {
      setStatus('warn', 'WhatsApp Web is not open');
      title.textContent = 'Open WhatsApp Web first';
      text.textContent = 'The exporter reads the contact data that WhatsApp Web keeps in this browser, so it needs a WhatsApp Web tab that is logged in.';
      addSteps(['Open WhatsApp Web and link your phone if asked.', 'Wait until your chat list has finished loading.', 'Come back to this tab and press "Try again".']);
      action.textContent = 'Open WhatsApp Web';
      action.onclick = () => chrome.tabs.create({ url: WA_URL });
    } else if (kind === 'not-ready') {
      setStatus('warn', 'WhatsApp Web is not logged in yet');
      title.textContent = 'WhatsApp Web is open but has no contacts yet';
      text.textContent = 'Either the phone has not been linked, or WhatsApp is still syncing after login.';
      addSteps(['Switch to the WhatsApp Web tab.', 'Link your phone (WhatsApp > Linked devices > Link a device) if you see a QR code.', 'Wait for chats to finish loading, then press "Try again".']);
      action.textContent = 'Go to WhatsApp Web tab';
      action.onclick = () => { if (state.waTabId !== null) chrome.tabs.update(state.waTabId, { active: true }); };
    } else if (kind === 'no-extension') {
      setStatus('warn', 'Not running as an extension');
      title.textContent = 'This page is not running inside Chrome as an extension';
      text.textContent = 'Load the folder through chrome://extensions (Developer mode > Load unpacked), then click the toolbar icon. You can still explore the interface with sample data.';
      action.hidden = true;
    } else {
      setStatus('warn', 'Could not read WhatsApp Web');
      title.textContent = 'Could not read from the WhatsApp Web tab';
      text.textContent = 'This usually clears after reloading the WhatsApp Web tab.';
      addSteps(['Reload the WhatsApp Web tab and wait for it to load.', 'Press "Try again".', 'If it keeps failing, open Diagnostics at the bottom of this page.']);
      action.textContent = 'Reload WhatsApp Web tab';
      action.onclick = async () => {
        if (state.waTabId !== null) { await chrome.tabs.reload(state.waTabId); toast('Reloading WhatsApp Web. Press "Try again" once it has loaded.'); }
      };
    }
  }

  async function load() {
    setStatus('', 'Reading...');
    let raw = null;
    if (state.demo) {
      raw = W.demoData();
    } else {
      if (!hasChrome) { showEmpty('no-extension'); return; }
      let tab = null;
      try { tab = await findWaTab(); } catch (e) { showEmpty('error', String(e.message || e)); return; }
      if (!tab) { state.waTabId = null; showEmpty('no-tab'); return; }
      state.waTabId = tab.id;
      try {
        const res = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: waxReadStores });
        raw = res && res[0] ? res[0].result : null;
      } catch (e) { showEmpty('error', String(e.message || e)); return; }
      if (!raw) { showEmpty('error', 'No result came back from the WhatsApp Web tab.'); return; }
      if (raw.error === 'NO_DB') { state.raw = raw; showEmpty('not-ready'); return; }
      if (!raw.ok) { state.raw = raw; showEmpty('error', raw.error || ''); return; }
    }
    state.raw = raw;
    state.model = W.buildModel(raw);
    const st = state.model.stats;
    if (!st.people && !st.groups) { showEmpty('not-ready'); return; }

    // Keep only selections that still exist.
    state.selected = new Set([...state.selected].filter((id) => state.model.groupById.has(id)));
    $('#empty').hidden = true;
    $('#app').hidden = false;
    $('#btn-backup').disabled = false;
    setStatus('ok', state.demo ? 'Sample data (not your WhatsApp)' : 'Connected to WhatsApp Web');
    $('#foot-info').textContent = 'Read ' + fmt(st.people) + ' people and ' + fmt(st.groups) + ' groups at ' + new Date(state.model.readAt).toLocaleTimeString() + '. Press "Refresh from WhatsApp" after joining groups or adding contacts.';
    renderSources(); renderGroupList(); renderCountries(); renderColumns(); update();
  }

  // ---------- Sidebar ----------
  function renderSources() {
    const st = state.model.stats;
    const counts = { groups: st.groups + ' groups', saved: fmt(st.saved), chats: fmt(st.chats), all: fmt(st.people) };
    $('#sources').replaceChildren(...SOURCES.map((s) => {
      const b = el('button', { class: 'source' + (state.source === s.id ? ' active' : ''), type: 'button' }, [
        el('span', null, [el('span', { text: s.label }), el('span', { class: 'd', text: s.desc })]),
        el('span', { class: 'n', text: counts[s.id] }),
      ]);
      b.setAttribute('aria-pressed', String(state.source === s.id));
      b.onclick = () => { state.source = s.id; renderSources(); update(); };
      return b;
    }));
    const isGroups = state.source === 'groups';
    $('#group-panel').hidden = !isGroups;
    const note = $('#source-note');
    note.hidden = isGroups;
    if (!isGroups) {
      note.textContent = {
        saved: 'Contacts that WhatsApp marks as saved in your phone address book.',
        chats: 'Everyone you have an individual chat with, saved or not. Group chats are not counted here.',
        all: 'Every person WhatsApp Web knows about on this device: saved contacts, unsaved numbers you have chatted with, and members of all your groups.',
      }[state.source];
    }
  }

  function visibleGroups() {
    const q = state.groupQuery.trim().toLowerCase();
    return state.model.groups.filter((g) => !q || g.name.toLowerCase().includes(q));
  }

  function renderGroupList() {
    const list = $('#group-list');
    const groups = visibleGroups();
    list.replaceChildren(...groups.map((g) => {
      const cb = el('input', { type: 'checkbox', checked: state.selected.has(g.id) });
      cb.onchange = () => { if (cb.checked) state.selected.add(g.id); else state.selected.delete(g.id); updateGroupCount(); update(); };
      const bits = [fmt(g.members.length) + (g.members.length === 1 ? ' member' : ' members')];
      if (g.isCommunity) bits.push('community');
      else if (g.parentName) bits.push('in ' + g.parentName);
      if (g.pastMembers.length) bits.push(fmt(g.pastMembers.length) + ' past');
      if (g.left) bits.push('you left');
      else if (g.stale) bits.push('may be out of date');
      const tip = g.left ? 'You are no longer in this group, so WhatsApp no longer keeps its member list.'
        : g.stale ? 'WhatsApp Web has marked this member list as incomplete or waiting to be re-synced. Open the group in WhatsApp Web, then press "Refresh from WhatsApp" here to be sure it is current.' : '';
      return el('li', { title: tip }, [el('label', null, [cb, el('span', { class: 'gname' }, [el('span', { text: g.name }), el('span', { class: 'gmeta', text: bits.join(' · ') })])])]);
    }));
    if (!groups.length) list.appendChild(el('li', { class: 'muted pad small', text: state.model.groups.length ? 'No groups match that search.' : 'No groups found on this account.' }));
    updateGroupCount();
  }
  function updateGroupCount() {
    $('#group-count').textContent = state.selected.size + ' of ' + state.model.groups.length + ' selected';
  }

  function renderCountries() {
    const counts = new Map();
    for (const p of state.model.people.values()) if (p.country) counts.set(p.country, (counts.get(p.country) || 0) + 1);
    const sel = $('#f-country');
    const names = [...counts.keys()].sort((a, b) => a.localeCompare(b));
    sel.replaceChildren(el('option', { value: '', text: 'All countries' }), ...names.map((n) => el('option', { value: n, text: n + ' (' + fmt(counts.get(n)) + ')' })));
    if (!counts.has(state.filters.country)) state.filters.country = '';
    sel.value = state.filters.country;
  }

  function renderColumns() {
    $('#column-list').replaceChildren(...W.COLUMNS.map((c) => {
      const cb = el('input', { type: 'checkbox', checked: state.columns.has(c.id) });
      cb.onchange = () => {
        if (cb.checked) state.columns.add(c.id); else state.columns.delete(c.id);
        if (!state.columns.size) { state.columns.add('name'); state.columns.add('phone'); renderColumns(); }
        try { localStorage.setItem('wax-columns', JSON.stringify([...state.columns])); } catch (e) { /* ignore */ }
        renderTable();
      };
      return el('label', { class: 'check' }, [cb, c.label + (c.pastOnly ? ' (past members)' : c.groupOnly ? ' (groups only)' : '')]);
    }));
  }

  // ---------- Rows and table ----------
  const showPast = () => state.source === 'groups' && state.members !== 'current';
  const activeColumns = () => W.COLUMNS.filter((c) => state.columns.has(c.id) && (!c.groupOnly || state.source === 'groups') && (!c.pastOnly || showPast()));
  const selectedIds = () => state.model.groups.filter((g) => state.selected.has(g.id)).map((g) => g.id);

  function update() {
    const isGroups = state.source === 'groups';
    $('#wrap-admins').hidden = !isGroups;
    $('#wrap-merge').hidden = !isGroups;
    $('#wrap-sheets').hidden = !isGroups;
    $('#f-members').hidden = !isGroups;
    $('#f-admins').disabled = state.members === 'past';
    // "Admins only" makes no sense for people who are no longer in the group.
    const filters = Object.assign({}, state.filters, state.members === 'past' ? { adminsOnly: false } : {});
    state.rows = W.buildRows(state.model, state.source, { groupIds: selectedIds(), merge: state.merge, members: state.members, filters });
    const n = state.rows.length;
    const people = new Set(state.rows.map((r) => r._p.key)).size;
    const withPhone = state.rows.filter((r) => r.phone).length;
    $('#row-count').textContent = fmt(n);
    $('#row-label').textContent = n === 1 ? 'row' : 'rows';
    const extra = [];
    if (people !== n) extra.push(fmt(people) + ' unique people');
    const pastRows = state.rows.filter((r) => r._past).length;
    if (showPast() && pastRows !== n) extra.push(fmt(pastRows) + ' past');
    if (withPhone !== n) extra.push(fmt(n - withPhone) + ' without a visible number');
    $('#row-extra').textContent = extra.length ? '· ' + extra.join(' · ') : '';
    $$('[data-export]').forEach((b) => { b.disabled = n === 0; });
    renderTable();
  }

  function renderTable() {
    const cols = activeColumns();
    const rows = state.rows.slice(0, PREVIEW_LIMIT);
    $('#table thead').replaceChildren(el('tr', null, cols.map((c) => el('th', { text: c.label, scope: 'col' }))));
    $('#table tbody').replaceChildren(...rows.map((r) => el('tr', null, cols.map((c) => {
      const v = r[c.id] || '';
      return el('td', { text: v, title: v.length > 40 ? v : '', class: v === 'No' || !v ? 'dim' : '' });
    }))));
    const empty = $('#table-empty');
    empty.hidden = state.rows.length > 0;
    $('#table').hidden = state.rows.length === 0;
    if (!state.rows.length) {
      const anyPast = selectedIds().some((id) => state.model.groupById.get(id).pastMembers.length);
      empty.textContent = state.source === 'groups' && !state.selected.size
        ? 'Tick one or more groups on the left to see their members.'
        : state.source === 'groups' && state.members === 'past' && !anyPast
          ? 'WhatsApp has no past members recorded for the selected groups. Groups that have them show a "past" count in the list on the left.'
          : 'Nothing matches the current filters.';
    }
    $('#table-note').textContent = state.rows.length > PREVIEW_LIMIT
      ? 'Preview shows the first ' + PREVIEW_LIMIT + ' rows. Exports include all ' + fmt(state.rows.length) + '.'
      : '';
  }

  // ---------- Export ----------
  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (isError ? ' err' : ''); t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 5000);
  }
  function download(name, data, mime) {
    const url = URL.createObjectURL(new Blob([data], { type: mime }));
    const a = el('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const slug = (s) => String(s).normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 40);
  function fileBase() {
    const suffix = state.members === 'past' ? '-past-members' : state.members === 'all' ? '-with-past-members' : '';
    let part = { groups: 'group-members', saved: 'saved-contacts', chats: 'chat-contacts', all: 'all-contacts' }[state.source];
    if (state.source === 'groups') {
      const ids = selectedIds();
      if (ids.length === 1) part = 'group-' + (slug(state.model.groupById.get(ids[0]).name) || 'members');
      else part = ids.length + '-groups';
      part += suffix;
    }
    return 'whatsapp-' + part + '-' + today();
  }
  const MIME = {
    csv: 'text/csv;charset=utf-8', vcf: 'text/vcard;charset=utf-8', json: 'application/json',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip',
  };

  async function exportAs(kind) {
    const rows = state.rows, cols = activeColumns();
    if (!rows.length) return;
    const base = fileBase();
    try {
      if (kind === 'csv') {
        download(base + '.csv', W.toCSV(cols, rows), MIME.csv);
        toast('Saved ' + fmt(rows.length) + ' rows to ' + base + '.csv');
      } else if (kind === 'json') {
        download(base + '.json', W.toJSON(cols, rows, { exported_at: new Date().toISOString(), source: state.source }), MIME.json);
        toast('Saved ' + fmt(rows.length) + ' rows to ' + base + '.json');
      } else if (kind === 'vcf') {
        const v = W.toVCF(rows);
        if (!v.count) { toast('None of these people have a visible phone number, so there is nothing to put in a vCard.', true); return; }
        download(base + '.vcf', v.text, MIME.vcf);
        const skipped = new Set(rows.filter((r) => !r.phone).map((r) => r._p.key)).size;
        toast('Saved ' + fmt(v.count) + ' contacts to ' + base + '.vcf' + (skipped ? ' (' + fmt(skipped) + ' skipped: no visible number)' : ''));
      } else if (kind === 'xlsx') {
        const sheets = [{ name: 'Contacts', columns: cols, rows }];
        if (state.source === 'groups') {
          const ids = selectedIds();
          sheets.push({ name: 'Groups', columns: W.GROUP_COLUMNS, rows: W.groupSummaryRows(state.model, ids) });
          if (state.perGroupSheets && !state.merge) {
            for (const id of ids) {
              const g = state.model.groupById.get(id);
              const gr = rows.filter((r) => r._gid === id);
              if (gr.length) sheets.push({ name: g.name, columns: cols, rows: gr });
            }
          }
        }
        download(base + '.xlsx', await W.toXLSX(sheets), MIME.xlsx);
        toast('Saved ' + fmt(rows.length) + ' rows to ' + base + '.xlsx');
      }
    } catch (e) {
      toast('Export failed: ' + (e.message || e), true);
    }
  }

  // Everything in one zip, ignoring the on-screen filters.
  async function fullBackup() {
    const m = state.model;
    try {
      const noFilter = { filters: {} };
      const allCols = W.COLUMNS.filter((c) => !c.groupOnly), groupCols = W.COLUMNS.filter((c) => !c.pastOnly), pastCols = W.COLUMNS.filter((c) => c.id !== 'group_role');
      const everyone = W.buildRows(m, 'all', noFilter);
      const saved = W.buildRows(m, 'saved', noFilter);
      const chats = W.buildRows(m, 'chats', noFilter);
      const allGroupIds = m.groups.map((g) => g.id);
      const members = W.buildRows(m, 'groups', { groupIds: allGroupIds, filters: {} });
      const pastMembers = W.buildRows(m, 'groups', { groupIds: allGroupIds, members: 'past', filters: {} });
      const groupRows = W.groupSummaryRows(m, allGroupIds);
      const person = (p) => ({
        name: p.name, phone: p.phone, country: p.country, saved_name: p.savedName, whatsapp_name: p.pushName || p.lidName,
        business_name: p.businessName, is_saved: p.isSaved, is_business: p.isBusiness, is_me: p.isMe, is_blocked: p.isBlocked,
        has_chat: p.hasChat, labels: p.labels, username: p.username, whatsapp_id: p.pn || p.lid || p.key, groups: p.groups.map((g) => ({ name: g.name, role: g.role })),
      });
      const json = JSON.stringify({
        exported_at: new Date().toISOString(),
        counts: { contacts: everyone.length, saved_contacts: saved.length, chat_contacts: chats.length, groups: m.groups.length, group_memberships: members.length, past_group_memberships: pastMembers.length },
        contacts: everyone.map((r) => person(r._p)),
        groups: m.groups.map((g) => ({
          name: g.name, group_id: g.id, community: g.parentName, is_community: g.isCommunity, description: g.description,
          created: g.createdAt ? new Date(g.createdAt).toISOString() : '',
          members: g.members.map((x) => { const p = m.people.get(x.key); return { name: p.name, phone: p.phone, role: x.role, whatsapp_id: p.pn || p.lid || p.key }; }),
          past_members: g.pastMembers.map((x) => { const p = m.people.get(x.key) || m.pastPeople.get(x.key); return { name: p.name, phone: p.phone, status: x.reason, left_at: x.leftAt ? new Date(x.leftAt).toISOString() : '', whatsapp_id: p.pn || p.lid || p.key }; }),
        })),
      }, null, 2);
      const readme = [
        'WhatsApp contact backup', 'Created: ' + new Date().toString(), '',
        'whatsapp-backup.xlsx   All sheets in one Excel workbook',
        'whatsapp-backup.json   Everything in structured form (contacts with their groups, groups with their members)',
        'all-contacts.csv       Everyone WhatsApp Web knows about on this device (' + everyone.length + ')',
        'saved-contacts.csv     Contacts saved in your address book (' + saved.length + ')',
        'chat-contacts.csv      People you have a one-to-one chat with (' + chats.length + ')',
        'group-members.csv      One row per current member per group (' + members.length + ')',
        'past-group-members.csv People who recently left or were removed, with the date (' + pastMembers.length + ')',
        'groups.csv             Summary of each group (' + groupRows.length + ')',
        'all-contacts.vcf       vCard for importing into Google Contacts or a phone (only people with a visible number)',
        'saved-contacts.vcf     vCard of saved contacts only', '',
        'People without a phone number are members whose number WhatsApp has not shared with this device.',
        'Past members come from the short history WhatsApp keeps on this device, so older departures are not included.',
        'An unsaved person can appear twice in all-contacts (once with a number, once with only a name) when',
        'WhatsApp has not stored the link between their number and their private ID on this device.',
      ].join('\r\n');
      const zip = await W.makeZip([
        { name: 'README.txt', data: readme },
        { name: 'whatsapp-backup.xlsx', data: await W.toXLSX([
          { name: 'All contacts', columns: allCols, rows: everyone }, { name: 'Saved contacts', columns: allCols, rows: saved },
          { name: 'Chat contacts', columns: allCols, rows: chats }, { name: 'Group members', columns: groupCols, rows: members },
          { name: 'Past group members', columns: pastCols, rows: pastMembers },
          { name: 'Groups', columns: W.GROUP_COLUMNS, rows: groupRows },
        ]) },
        { name: 'whatsapp-backup.json', data: json },
        { name: 'all-contacts.csv', data: W.toCSV(allCols, everyone) },
        { name: 'saved-contacts.csv', data: W.toCSV(allCols, saved) },
        { name: 'chat-contacts.csv', data: W.toCSV(allCols, chats) },
        { name: 'group-members.csv', data: W.toCSV(groupCols, members) },
        { name: 'past-group-members.csv', data: W.toCSV(pastCols, pastMembers) },
        { name: 'groups.csv', data: W.toCSV(W.GROUP_COLUMNS, groupRows) },
        { name: 'all-contacts.vcf', data: W.toVCF(everyone).text },
        { name: 'saved-contacts.vcf', data: W.toVCF(saved).text },
      ]);
      const name = 'whatsapp-full-backup-' + today() + '.zip';
      download(name, zip, MIME.zip);
      toast('Saved full backup: ' + fmt(everyone.length) + ' contacts and ' + fmt(m.groups.length) + ' groups in ' + name);
    } catch (e) {
      toast('Backup failed: ' + (e.message || e), true);
    }
  }

  // ---------- Diagnostics (structure only, never values) ----------
  function diagnostics() {
    const lines = ['WA Contact Exporter ' + (hasChrome && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : 'dev'), 'Browser: ' + navigator.userAgent];
    const raw = state.raw;
    if (!raw) { lines.push('No data has been read yet.'); return lines.join('\n'); }
    lines.push('Database version: ' + raw.dbVersion, 'Logged-in page detected: ' + raw.loggedIn, 'Own id found: ' + ((raw.me || []).length > 0), 'Error: ' + (raw.error || 'none'), '');
    const typeOf = (v) => (Array.isArray(v) ? 'array' + (v.length ? '<' + typeOf(v[0]) + '>' : '') : v === null ? 'null' : typeof v);
    for (const name of Object.keys(raw.stores || {})) {
      const recs = raw.stores[name] || [];
      const keys = new Map();
      for (const r of recs.slice(0, 300)) for (const k of Object.keys(r || {})) if (!keys.has(k)) keys.set(k, typeOf(r[k]));
      lines.push(name + ': ' + recs.length + ' records');
      if (keys.size) lines.push('  fields: ' + [...keys].map(([k, t]) => k + ':' + t).join(', '));
      if (name === 'contact' || name === 'participant' || name === 'chat') {
        const servers = new Map();
        const count = (id) => { const s = typeof id === 'string' && id.includes('@') ? id.split('@')[1] : typeof id; servers.set(s, (servers.get(s) || 0) + 1); };
        if (name === 'participant') recs.forEach((r) => (Array.isArray(r.participants) ? r.participants : []).forEach((x) => count(typeof x === 'string' ? x : x && x.id)));
        else recs.forEach((r) => count(r.id));
        lines.push('  id kinds: ' + [...servers].map(([k, v]) => k + '=' + v).join(', '));
        if (name === 'participant') {
          const past = recs.flatMap((r) => (Array.isArray(r.pastParticipants) ? r.pastParticipants : []));
          const pk = new Map(), reasons = new Map();
          for (const x of past) {
            for (const k of Object.keys(x || {})) if (!pk.has(k)) pk.set(k, typeOf(x[k]));
            const rs = String(x && x.leaveReason); reasons.set(rs, (reasons.get(rs) || 0) + 1);
          }
          lines.push('  past members: ' + past.length + (past.length ? ' (fields: ' + [...pk].map(([k, t]) => k + ':' + t).join(', ') + '; reasons: ' + [...reasons].map(([k, v]) => k + '=' + v).join(', ') + ')' : ''));
        }
      }
    }
    if (state.model) lines.push('', 'Model: ' + JSON.stringify(state.model.stats));
    const missing = ['contact', 'chat', 'group-metadata', 'participant'].filter((n) => !(raw.storeNames || []).includes(n));
    if (missing.length && (raw.storeNames || []).length) lines.push('Missing expected stores: ' + missing.join(', '));
    return lines.join('\n');
  }

  // ---------- Wiring ----------
  $('#btn-refresh').onclick = load;
  $('#empty-retry').onclick = load;
  $('#empty-demo').onclick = () => { state.demo = true; load(); };
  $('#btn-backup').onclick = fullBackup;
  $$('[data-export]').forEach((b) => { b.onclick = () => exportAs(b.dataset.export); });
  $('#group-search').oninput = (e) => { state.groupQuery = e.target.value; renderGroupList(); };
  $('#group-all').onclick = () => { visibleGroups().forEach((g) => state.selected.add(g.id)); renderGroupList(); update(); };
  $('#group-none').onclick = () => { visibleGroups().forEach((g) => state.selected.delete(g.id)); renderGroupList(); update(); };
  let qTimer = null;
  $('#f-q').oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.filters.q = e.target.value; update(); }, 120); };
  $('#f-saved').onchange = (e) => { state.filters.saved = e.target.value; update(); };
  $('#f-country').onchange = (e) => { state.filters.country = e.target.value; update(); };
  $('#f-phone').onchange = (e) => { state.filters.phoneOnly = e.target.checked; update(); };
  $('#f-members').onchange = (e) => { state.members = e.target.value; update(); };
  $('#f-admins').onchange = (e) => { state.filters.adminsOnly = e.target.checked; update(); };
  $('#f-me').onchange = (e) => { state.filters.excludeMe = e.target.checked; update(); };
  $('#f-merge').onchange = (e) => { state.merge = e.target.checked; $('#f-sheets').disabled = state.merge; update(); };
  $('#f-sheets').onchange = (e) => { state.perGroupSheets = e.target.checked; };
  $('#btn-diag').onclick = () => { $('#diag-text').textContent = diagnostics(); $('#diag').showModal(); };
  $('#diag-close').onclick = () => $('#diag').close();
  $('#diag-copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('#diag-text').textContent); toast('Diagnostics copied'); } catch (e) { toast('Select the text and copy it manually', true); }
  };
  document.addEventListener('click', (e) => { const d = $('#columns'); if (d.open && !d.contains(e.target)) d.open = false; });

  load();
})();
