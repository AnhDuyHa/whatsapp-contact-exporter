// Made-up sample data in the same shape as WhatsApp Web's local database.
// Used by "Try with sample data" so the interface can be explored without WhatsApp.
(function (root) {
  function demoData() {
    const first = ['Alex', 'Priya', 'Minh', 'Sofia', 'Liam', 'Aiko', 'Noah', 'Zara', 'Lucas', 'Mei', 'Omar', 'Chloe', 'Ravi', 'Elena', 'Tom', 'Hana', 'Ben', 'Lan', 'Kofi', 'Isla'];
    const last = ['Nguyen', 'Smith', 'Patel', 'Garcia', 'Tran', 'Kim', 'Brown', 'Khan', 'Silva', 'Chen', 'Wilson', 'Rossi', 'Ali', 'Jones', 'Pham'];
    const prefixes = ['614', '849', '4479', '1415', '9198', '6591', '6421', '8190', '3361', '5511'];
    let seed = 42;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const contact = [], chat = [], lidPn = [], lidNames = [], people = [];
    for (let i = 0; i < 140; i++) {
      const pfx = pick(prefixes);
      const pn = pfx + String(10000000 + Math.floor(rnd() * 89999999)).slice(0, 12 - pfx.length + 2) + '@s.whatsapp.net';
      const name = pick(first) + ' ' + pick(last);
      const saved = rnd() < 0.45;
      const hidden = !saved && rnd() < 0.15; // number hidden behind a privacy id (LID)
      const lid = String(100000000000000 + Math.floor(rnd() * 899999999999999)) + '@lid';
      const biz = rnd() < 0.08;
      if (hidden) {
        contact.push({ id: lid, pushname: rnd() < 0.7 ? name.split(' ')[0] : undefined, displayNameLID: '~' + name.split(' ')[0], isAddressBookContact: 0 });
        people.push(lid);
      } else {
        contact.push({ id: pn, name: saved ? name : undefined, shortName: saved ? name.split(' ')[0] : undefined, pushname: rnd() < 0.8 ? name.split(' ')[0] + (rnd() < 0.3 ? ' \u2728' : '') : undefined, isAddressBookContact: saved ? 1 : 0, isBusiness: biz, verifiedName: biz ? name.split(' ')[1] + ' Electronics' : undefined });
        // Real WhatsApp Web keeps a second record under the private id, pointing at the number.
        contact.push({ id: lid, phoneNumber: pn.replace('s.whatsapp.net', 'c.us'), name: saved ? name : undefined, isAddressBookContact: saved ? 1 : undefined });
        people.push(lid);
        if (saved ? rnd() < 0.6 : rnd() < 0.15) chat.push({ id: lid, t: 1790000000 + Math.floor(rnd() * 8000000) });
      }
    }
    const me = '15555550100@c.us', meLid = '999000000000001@lid';
    contact.push({ id: '15555550100@s.whatsapp.net', pushname: 'Me', isAddressBookContact: 0 });
    contact.push({ id: meLid, phoneNumber: me });
    const groupNames = ['Study Group', 'Project Team', 'Family', 'Photography Club', 'Book Club', 'Sunday Football', 'Flatmates', 'Class Reunion', 'Robotics Society - Announcements', 'Robotics Society'];
    const meta = [], participant = [];
    groupNames.forEach((subject, gi) => {
      const id = '1203630' + String(10000000000 + gi) + '@g.us';
      const size = 4 + Math.floor(rnd() * (gi === 7 ? 70 : 22));
      const set = new Set([meLid]);
      while (set.size < size) set.add(pick(people));
      const members = Array.from(set);
      meta.push({ id, subject, creation: 1650000000 + gi * 4000000, owner: members[1], desc: gi % 3 === 0 ? 'Sample group description' : undefined, isParentGroup: gi === 9, parentGroup: gi === 8 ? '1203630' + String(10000000009) + '@g.us' : undefined, defaultSubgroup: gi === 8 });
      const past = [];
      if (gi % 2 === 1) {
        const gone = new Set();
        while (gone.size < 2 + gi) { const c = pick(people); if (!set.has(c)) gone.add(c); }
        Array.from(gone).forEach((jid, k) => past.push({ jid, leaveTs: Math.floor(Date.now() / 1000) - (k * 5 + 1) * 86400 - gi * 3600, leaveReason: k % 3 === 0 ? 'Removed' : 'Left' }));
        past.push({ jid: '7770000000000' + gi + '@lid', leaveTs: Math.floor(Date.now() / 1000) - 50 * 86400, leaveReason: 'Left' }); // no contact record at all
      }
      participant.push({ groupId: id, participants: members, pastParticipants: past, admins: members.slice(1, 3), superAdmins: [members[1]], staleType: gi === 4 ? 'participant' : (gi === 2 ? 'device' : undefined) });
      chat.push({ id, t: 1795000000 + gi * 1000, isReadOnly: false });
      contact.push({ id, name: subject });
    });
    // A group you have left: WhatsApp keeps the chat but no member list.
    meta.push({ id: '120363099999999999@g.us', subject: 'Old Group (left)', creation: 1600000000 });
    participant.push({ groupId: '120363099999999999@g.us', participants: [], admins: [], superAdmins: [] });
    chat.push({ id: '120363099999999999@g.us', t: 1700000000, isReadOnly: true });
    return {
      ok: true, error: null, readAt: Date.now(), me: [me, meLid], loggedIn: true, dbVersion: 0, storeNames: [],
      stores: { contact, chat, 'group-metadata': meta, participant, 'lid-pn-mapping': lidPn, 'lid-display-name-mapping': lidNames, label: [], 'label-association': [], blocklist: [], 'verified-business-name': [] },
    };
  }
  const api = { demoData };
  root.WAX = Object.assign(root.WAX || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
