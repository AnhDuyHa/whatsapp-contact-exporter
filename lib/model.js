// Turns the raw WhatsApp Web records into people, groups and export rows.
// Written defensively: WhatsApp changes field shapes from time to time, so every
// field is read through helpers that tolerate strings, objects and missing data.
(function (root) {
  const lookupCountry = (root.WAX && root.WAX.lookupCountry) ||
    (typeof require !== 'undefined' ? require('./countries.js').lookupCountry : () => null);

  // "15555550123:12@s.whatsapp.net" -> "15555550123@c.us"
  function jid(v) {
    if (!v) return null;
    let s = null;
    if (typeof v === 'string') s = v;
    else if (typeof v === 'object') {
      if (typeof v._serialized === 'string') s = v._serialized;
      else if (v.user && v.server) s = v.user + '@' + v.server;
      else if (typeof v.id === 'string') s = v.id;
      else if (v.id && typeof v.id === 'object') return jid(v.id);
    }
    if (!s || s.indexOf('@') < 1) return null;
    let [user, server] = s.split('@');
    user = user.split(':')[0];
    if (server === 's.whatsapp.net') server = 'c.us';
    return user + '@' + server;
  }
  const serverOf = (j) => (j ? j.slice(j.indexOf('@') + 1) : '');
  const userOf = (j) => (j ? j.slice(0, j.indexOf('@')) : '');
  const isPn = (j) => serverOf(j) === 'c.us';
  const isLid = (j) => serverOf(j) === 'lid';
  const isGroup = (j) => serverOf(j) === 'g.us';
  const isPerson = (j) => isPn(j) || isLid(j);

  function str(v) {
    if (typeof v === 'string') { const s = v.trim(); return s || ''; }
    if (typeof v === 'number') return String(v);
    return '';
  }
  const truthy = (v) => v === true || v === 1 || v === '1' || v === 'true';

  function phoneFromJid(j) {
    if (!isPn(j)) return '';
    const digits = userOf(j).replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return '';
    return digits;
  }

  function toMs(t) {
    const n = Number(t);
    if (!n || !isFinite(n)) return 0;
    return n < 1e11 ? n * 1000 : n; // seconds vs milliseconds
  }

  function buildModel(raw) {
    const stores = (raw && raw.stores) || {};
    const S = (n) => (Array.isArray(stores[n]) ? stores[n] : []);

    // ---- LID (privacy id) -> phone number ----
    const lidToPn = new Map();
    const addMap = (a, b) => {
      const x = jid(a), y = jid(b);
      if (isLid(x) && isPn(y)) lidToPn.set(x, y);
      else if (isLid(y) && isPn(x)) lidToPn.set(y, x);
    };
    for (const r of S('lid-pn-mapping')) addMap(r.id || r.lid, r.phoneNumber || r.pn || r.phone);
    for (const r of S('contact')) {
      if (r.phoneNumber) addMap(r.id, r.phoneNumber);
      if (r.lid) addMap(r.id, r.lid);
    }

    const people = new Map();
    // People WhatsApp only remembers as former group members (no contact record).
    // Kept apart so they never change the "Everyone" list.
    const pastPeople = new Map();
    const keyOf = (j) => (isLid(j) ? (lidToPn.get(j) || j) : j);
    const person = (anyJid, pastOnly) => {
      const j = jid(anyJid);
      if (!isPerson(j)) return null;
      const key = keyOf(j);
      let p = people.get(key);
      if (!p && pastOnly) p = pastPeople.get(key);
      if (!p) {
        p = {
          key, pn: isPn(key) ? key : '', lid: '', digits: phoneFromJid(key),
          savedName: '', shortName: '', pushName: '', businessName: '', lidName: '', username: '',
          isSaved: false, isBusiness: false, isMe: false, isBlocked: false,
          hasChat: false, lastChatTs: 0, labels: [], groups: [],
        };
        (pastOnly ? pastPeople : people).set(key, p);
      }
      if (isLid(j) && !p.lid) p.lid = j;
      return p;
    };

    // ---- Contacts ----
    const groupNamesFromContacts = new Map();
    for (const r of S('contact')) {
      const j = jid(r.id);
      if (isGroup(j)) { const n = str(r.name) || str(r.formattedName); if (n) groupNamesFromContacts.set(j, n); continue; }
      const p = person(j);
      if (!p) continue;
      const saved = r.isAddressBookContact === undefined || r.isAddressBookContact === null
        ? !!str(r.name) : truthy(r.isAddressBookContact);
      const name = str(r.name);
      if (name && (saved || !p.savedName)) p.savedName = name;
      if (saved && name) p.isSaved = true;
      if (!p.shortName) p.shortName = str(r.shortName);
      if (!p.pushName) p.pushName = str(r.pushname) || str(r.pushName) || str(r.notifyName);
      if (!p.businessName) p.businessName = str(r.verifiedName);
      if (!p.username) p.username = str(r.username);
      if (!p.lidName) p.lidName = str(r.displayNameLID);
      if (truthy(r.isBusiness) || truthy(r.isEnterprise) || str(r.verifiedName)) p.isBusiness = true;
    }
    for (const r of S('verified-business-name')) {
      const vj = jid(r.id);
      const p = isPerson(vj) ? people.get(keyOf(vj)) : null; // only annotate people we already know
      if (!p) continue;
      const n = str(r.name) || str(r.verifiedName);
      if (n && !p.businessName) p.businessName = n;
      p.isBusiness = true;
    }
    for (const r of S('lid-display-name-mapping')) {
      const j = jid(r.id || r.lid);
      if (!isLid(j)) continue;
      const n = str(r.displayName) || str(r.name);
      if (!n) continue;
      const p = person(j);
      if (p && !p.lidName) p.lidName = n;
    }

    // ---- Chats ----
    const chatById = new Map();
    for (const r of S('chat')) {
      const j = jid(r.id);
      if (!j) continue;
      chatById.set(j, r);
      if (!isPerson(j)) continue;
      const p = person(j);
      if (!p) continue;
      p.hasChat = true;
      p.lastChatTs = Math.max(p.lastChatTs, toMs(r.t));
    }

    // ---- Groups ----
    const metaById = new Map();
    for (const r of S('group-metadata')) { const j = jid(r.id); if (isGroup(j)) metaById.set(j, r); }
    const partById = new Map();
    for (const r of S('participant')) { const j = jid(r.groupId || r.id); if (isGroup(j)) partById.set(j, r); }
    const groupIds = new Set([...metaById.keys(), ...partById.keys()]);
    for (const j of chatById.keys()) if (isGroup(j)) groupIds.add(j);

    const groups = [];
    for (const gid of groupIds) {
      const meta = metaById.get(gid) || {};
      const part = partById.get(gid) || {};
      const chat = chatById.get(gid) || {};
      const name = str(meta.subject) || groupNamesFromContacts.get(gid) || str(chat.name) || str(chat.formattedTitle) || '(Unnamed group)';

      const roles = new Map(); // person key -> role
      const setRole = (v, role, force) => {
        const p = person(v);
        if (!p) return;
        const rank = { member: 0, admin: 1, superadmin: 2 };
        const cur = roles.get(p.key);
        if (cur === undefined || force || rank[role] > rank[cur]) roles.set(p.key, role);
      };
      const list = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []));
      for (const m of list(part.participants)) {
        let role = 'member';
        if (m && typeof m === 'object') {
          if (truthy(m.isSuperAdmin) || m.type === 'superadmin') role = 'superadmin';
          else if (truthy(m.isAdmin) || m.type === 'admin') role = 'admin';
        }
        setRole(m, role);
      }
      for (const m of list(part.admins)) setRole(m, 'admin');
      for (const m of list(part.superAdmins)) setRole(m, 'superadmin');

      const parent = jid(meta.parentGroup);
      const g = {
        id: gid, name,
        description: str(meta.desc),
        createdAt: toMs(meta.creation),
        owner: jid(meta.owner) || '',
        isCommunity: truthy(meta.isParentGroup) || meta.groupType === 'COMMUNITY',
        isAnnouncement: truthy(meta.defaultSubgroup),
        parentId: parent || '',
        parentName: '',
        lastActivity: toMs(chat.t) || toMs(meta.lastActivityTimestamp),
        // You have left or been removed: WhatsApp keeps the chat but it is read-only.
        left: chat.isReadOnly === true,
        // WhatsApp itself marks a member list as needing a re-sync with staleType "participant"
        // (or deviceSyncComplete false), or as partial with hasIncompleteParticipantInformation.
        // staleType "device" only concerns encryption device lists, so it is not flagged.
        stale: part.staleType === 'participant' || part.deviceSyncComplete === false || meta.hasIncompleteParticipantInformation === true,
        members: [],
        pastMembers: [],
      };
      for (const [key, role] of roles) {
        g.members.push({ key, role });
        const p = people.get(key);
        if (p) p.groups.push({ id: gid, name, role });
      }
      // Former members. WhatsApp stores { jid, leaveTs, leaveReason: "Left" | "Removed" }.
      // Someone who has since rejoined is listed as a current member only.
      const pastSeen = new Map();
      for (const m of list(part.pastParticipants)) {
        const p = person(m && typeof m === 'object' ? (m.jid || m.id || m.lid || m.userJid) : m, true);
        if (!p || roles.has(p.key)) continue;
        const reasonRaw = str(m && m.leaveReason).toLowerCase();
        const entry = {
          key: p.key,
          leftAt: toMs(m && m.leaveTs),
          reason: reasonRaw === 'left' ? 'left' : (reasonRaw === 'removed' ? 'removed' : 'unknown'),
        };
        const prev = pastSeen.get(p.key);
        if (!prev || entry.leftAt > prev.leftAt) pastSeen.set(p.key, entry);
      }
      g.pastMembers = Array.from(pastSeen.values()).sort((a, b) => b.leftAt - a.leftAt);
      groups.push(g);
    }
    for (const k of Array.from(pastPeople.keys())) if (people.has(k)) pastPeople.delete(k);
    const groupById = new Map(groups.map((g) => [g.id, g]));
    for (const g of groups) if (g.parentId && groupById.has(g.parentId)) g.parentName = groupById.get(g.parentId).name;
    groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    // ---- Blocked, labels, me ----
    for (const r of S('blocklist')) { const p = people.get(keyOf(jid(r.id))); if (p) p.isBlocked = true; }
    const labelName = new Map();
    for (const r of S('label')) labelName.set(String(r.id), str(r.name));
    for (const r of S('label-association')) {
      const n = labelName.get(String(r.labelId));
      const j = jid(r.associationId);
      if (!n || !isPerson(j)) continue;
      const p = people.get(keyOf(j));
      if (p && !p.labels.includes(n)) p.labels.push(n);
    }
    const meKeys = new Set();
    for (const m of (raw && raw.me) || []) { const j = jid(m); if (isPerson(j)) meKeys.add(keyOf(j)); }
    for (const k of meKeys) { const p = people.get(k); if (p) p.isMe = true; }

    for (const p of [...people.values(), ...pastPeople.values()]) {
      const c = lookupCountry(p.digits);
      p.phone = p.digits ? '+' + p.digits : '';
      p.country = c ? c.name : '';
      p.name = p.savedName || p.businessName || p.pushName || p.lidName || '';
      p.groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }

    const all = Array.from(people.values());
    return {
      readAt: (raw && raw.readAt) || Date.now(),
      people, pastPeople, groups, groupById,
      stats: {
        people: all.length,
        saved: all.filter((p) => p.isSaved).length,
        chats: all.filter((p) => p.hasChat).length,
        withPhone: all.filter((p) => p.phone).length,
        groups: groups.length,
        pastMemberships: groups.reduce((n, g) => n + g.pastMembers.length, 0),
      },
    };
  }

  // ---- Rows ----
  const COLUMNS = [
    { id: 'name', label: 'Name', width: 28 },
    { id: 'phone', label: 'Phone', width: 18 },
    { id: 'group', label: 'Group', width: 30, groupOnly: true },
    { id: 'group_role', label: 'Group role', width: 14, groupOnly: true },
    { id: 'membership', label: 'Membership', width: 14, groupOnly: true, pastOnly: true },
    { id: 'left_on', label: 'Left on', width: 18, groupOnly: true, pastOnly: true },
    { id: 'country', label: 'Country', width: 20 },
    { id: 'saved_name', label: 'Saved name', width: 26 },
    { id: 'whatsapp_name', label: 'WhatsApp name', width: 24 },
    { id: 'business_name', label: 'Business name', width: 24 },
    { id: 'is_saved', label: 'Saved contact', width: 14 },
    { id: 'is_business', label: 'Business', width: 10 },
    { id: 'all_groups', label: 'All shared groups', width: 40 },
    { id: 'labels', label: 'Labels', width: 18 },
    { id: 'is_blocked', label: 'Blocked', width: 10 },
    { id: 'has_chat', label: 'Has chat', width: 10 },
    { id: 'whatsapp_id', label: 'WhatsApp ID', width: 30 },
  ];
  const yn = (b) => (b ? 'Yes' : 'No');
  const ROLE_LABEL = { member: 'Member', admin: 'Admin', superadmin: 'Owner / super admin' };
  const PAST_LABEL = { left: 'Left', removed: 'Removed', unknown: 'Past member' };
  const pad2 = (n) => String(n).padStart(2, '0');
  // Local time, e.g. "2026-12-31 14:05"
  function fmtDateTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function baseRow(p) {
    return {
      name: p.name, // blank when WhatsApp has no name for this person
      phone: p.phone,
      country: p.country,
      saved_name: p.savedName,
      whatsapp_name: p.pushName || p.lidName,
      business_name: p.businessName,
      is_saved: yn(p.isSaved),
      is_business: yn(p.isBusiness),
      group: '',
      group_role: '',
      membership: '',
      left_on: '',
      all_groups: p.groups.map((g) => g.name).join('; '),
      labels: p.labels.join('; '),
      is_blocked: yn(p.isBlocked),
      has_chat: yn(p.hasChat),
      whatsapp_id: p.pn || p.lid || p.key,
      _p: p,
      _role: '',
    };
  }

  // source: 'groups' | 'saved' | 'chats' | 'all'
  // opts.members (groups only): 'current' (default) | 'all' (current + past) | 'past'
  function buildRows(model, source, opts) {
    opts = opts || {};
    const rows = [];
    if (source === 'groups') {
      const ids = opts.groupIds || [];
      const mode = opts.members || 'current';
      const who = (key) => model.people.get(key) || (model.pastPeople && model.pastPeople.get(key));
      // Every membership (current and/or past) of the selected groups, in order.
      const entries = [];
      for (const id of ids) {
        const g = model.groupById.get(id);
        if (!g) continue;
        if (mode !== 'past') {
          for (const m of g.members) {
            const p = who(m.key);
            if (p) entries.push({ g, p, role: ROLE_LABEL[m.role], admin: m.role !== 'member', membership: 'Current', leftAt: 0, past: false });
          }
        }
        if (mode !== 'current') {
          for (const m of g.pastMembers || []) {
            const p = who(m.key);
            if (p) entries.push({ g, p, role: '', admin: false, membership: PAST_LABEL[m.reason], leftAt: m.leftAt, past: true });
          }
        }
      }
      if (opts.merge) {
        const seen = new Map();
        for (const e of entries) {
          let row = seen.get(e.p.key);
          if (!row) { row = baseRow(e.p); row._e = []; row._past = true; row._leftAt = 0; seen.set(e.p.key, row); rows.push(row); }
          row._e.push(e);
          if (e.admin) row._role = 'admin';
          if (!e.past) row._past = false;
          row._leftAt = Math.max(row._leftAt, e.leftAt);
        }
        const join = (list) => (list.every((x) => x === list[0]) ? list[0] : list.join('; '));
        for (const row of rows) {
          row.group = row._e.map((e) => e.g.name).join('; ');
          const roles = row._e.map((e) => e.role).filter(Boolean);
          row.group_role = roles.length ? join(roles) : '';
          row.membership = join(row._e.map((e) => e.membership));
          row.left_on = row._e.filter((e) => e.leftAt).map((e) => fmtDateTime(e.leftAt)).join('; ');
          delete row._e;
        }
      } else {
        for (const e of entries) {
          const row = baseRow(e.p);
          row.group = e.g.name; row.group_role = e.role; row._role = e.admin ? 'admin' : ''; row._gid = e.g.id;
          row.membership = e.membership; row.left_on = fmtDateTime(e.leftAt); row._past = e.past; row._leftAt = e.leftAt;
          rows.push(row);
        }
      }
    } else {
      for (const p of model.people.values()) {
        if (source === 'saved' && !p.isSaved) continue;
        if (source === 'chats' && !p.hasChat) continue;
        rows.push(baseRow(p));
      }
    }

    const f = opts.filters || {};
    const q = (f.q || '').trim().toLowerCase();
    const out = rows.filter((r) => {
      const p = r._p;
      if (f.excludeMe && p.isMe) return false;
      if (f.phoneOnly && !p.phone) return false;
      if (f.saved === 'saved' && !p.isSaved) return false;
      if (f.saved === 'unsaved' && p.isSaved) return false;
      if (f.adminsOnly && source === 'groups' && r._role !== 'admin') return false;
      if (f.country && p.country !== f.country) return false;
      if (q) {
        const hay = (r.name + ' ' + r.phone + ' ' + r.saved_name + ' ' + r.whatsapp_name + ' ' + r.business_name + ' ' + r.group).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const cmp = (a, b) => (a.name || '\uffff').localeCompare(b.name || '\uffff', undefined, { sensitivity: 'base' });
    // Current members by name first, then past members with the most recent departure first.
    const pastCmp = (a, b) => (a._past ? 1 : 0) - (b._past ? 1 : 0) || (a._past && b._past ? (b._leftAt || 0) - (a._leftAt || 0) : 0);
    if (source === 'groups' && !opts.merge) {
      out.sort((a, b) => a.group.localeCompare(b.group, undefined, { sensitivity: 'base' }) || pastCmp(a, b) || cmp(a, b));
    } else if (source === 'groups') out.sort((a, b) => pastCmp(a, b) || cmp(a, b));
    else out.sort(cmp);
    return out;
  }

  function groupSummaryRows(model, ids) {
    const fmt = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '');
    return ids.map((id) => model.groupById.get(id)).filter(Boolean).map((g) => {
      return {
        group: g.name,
        members: String(g.members.length),
        admins: String(g.members.filter((m) => m.role !== 'member').length),
        past_members: String((g.pastMembers || []).length),
        type: g.isCommunity ? 'Community' : (g.parentName ? 'Community group' : 'Group'),
        status: g.left ? 'You are no longer a member' : (g.stale ? 'Member list may be out of date' : 'Current'),
        community: g.parentName,
        created: fmt(g.createdAt),
        last_activity: fmt(g.lastActivity),
        description: g.description,
        group_id: g.id,
      };
    });
  }
  const GROUP_COLUMNS = [
    { id: 'group', label: 'Group', width: 34 }, { id: 'members', label: 'Members', width: 10 },
    { id: 'admins', label: 'Admins', width: 10 }, { id: 'past_members', label: 'Past members', width: 13 }, { id: 'type', label: 'Type', width: 16 },
    { id: 'community', label: 'Community', width: 26 }, { id: 'status', label: 'Member list', width: 28 }, { id: 'created', label: 'Created', width: 12 },
    { id: 'last_activity', label: 'Last activity', width: 14 }, { id: 'description', label: 'Description', width: 50 },
    { id: 'group_id', label: 'Group ID', width: 30 },
  ];

  const api = { buildModel, buildRows, groupSummaryRows, COLUMNS, GROUP_COLUMNS, _jid: jid };
  root.WAX = Object.assign(root.WAX || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
