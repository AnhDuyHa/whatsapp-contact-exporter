# WA Contact Exporter guide

Version 1.1.0

A free Chrome extension that exports contacts from WhatsApp Web: current and past members of any group you are in, your saved contacts, the people you have chats with, or everyone WhatsApp Web knows about. It exports to CSV, Excel (.xlsx), vCard (.vcf) and JSON, with no row limits, no account and no paywall.

Everything happens inside your browser. The extension makes no network requests and has no server.

## 1. Install (one time)

1. Unzip `wa-contact-exporter.zip` somewhere permanent, for example `Documents/wa-contact-exporter`. Chrome loads the extension from this folder every time it starts, so do not delete or move it afterwards.
2. Open Chrome and type `chrome://extensions` in the address bar.
3. Turn on **Developer mode** (switch in the top-right corner).
4. Click **Load unpacked** and choose the unzipped `wa-contact-exporter` folder. Pick the folder that directly contains `manifest.json`.
5. Click the puzzle-piece icon in the Chrome toolbar and pin **WA Contact Exporter**.

The same steps work in Edge (`edge://extensions`) and Brave (`brave://extensions`).

Chrome may show a "Disable developer mode extensions" reminder when it starts. That is normal for any extension loaded this way; dismiss it.

### Updating to a newer version

1. Unzip the new zip over the old folder, replacing the files.
2. Go to `chrome://extensions` and click the circular reload arrow on the WA Contact Exporter card.
3. Close any open exporter tab and click the toolbar icon again.

## 2. Open the exporter

1. Open <https://web.whatsapp.com>, log in, and wait until your chat list has loaded.
2. Click the **WA Contact Exporter** toolbar icon. A dashboard opens in a new tab and reads your data. The status pill at the top should say **Connected to WhatsApp Web**.

If WhatsApp Web is not open or not logged in, the dashboard tells you what to do and offers a **Try again** button. **Try with sample data** shows the interface with made-up contacts.

## 3. Choose what to export

Pick one source in the left panel.

| Source | What you get |
| --- | --- |
| Group members | People in the groups you tick. Use the search box, **Select all** and **Clear**. |
| Saved contacts | Contacts WhatsApp marks as saved in your address book. |
| Chat contacts | People you have a one-to-one chat with, saved or not. |
| Everyone | Saved and unsaved contacts, chat contacts and all group members together. |

## 4. Filter (optional)

| Control | Effect |
| --- | --- |
| Search | Matches name, number or group name. |
| Saved and unsaved | Show all, saved contacts only, or unsaved only. |
| Country | Country inferred from the calling code. |
| Current / past members | Group members only. See section 5. |
| Has phone number | Hides people whose number WhatsApp has not shared with your device. |
| Admins only | Group members only. Keeps admins and the group owner. |
| Leave me out | Removes your own number from the list. |
| Merge duplicates | Group members only. One row per person even if they are in several selected groups. |

The bar above the table shows how many rows will be exported. The table previews the first 300 rows; exports always include every row.

## 5. Past members (left or removed)

With **Group members** selected, the members dropdown has three settings:

- **Current members** (default)
- **Current and past members**
- **Past members only**

When past members are shown, two extra columns appear:

- **Membership**: `Current`, `Left` (they left by themselves) or `Removed` (an admin removed them).
- **Left on**: date and time in your computer's time zone.

Past members are sorted with the most recent departure first. Groups that have any show a "past" count in the left panel, and the Excel "Groups" sheet has a "Past members" column.

What to expect:

- **Short history.** WhatsApp only keeps recent departures on the device. In testing the oldest entries were about two months old. That is an observation, not a documented WhatsApp rule.
- **Numbers may be missing.** WhatsApp stores past members by a private ID. A phone number appears only when WhatsApp has already linked that ID to a number on your device, so expect some past members to have a name only, or neither.
- **Rejoined members** are listed as current, not past.
- **Group role** is blank for past members because WhatsApp no longer stores it.

## 6. Export

Click **CSV**, **Excel**, **vCard** or **JSON**. The file is saved to your normal Downloads folder with a name like `whatsapp-group-family-2026-12-31.xlsx`.

| Format | Use it for |
| --- | --- |
| Excel (.xlsx) | Opening in Excel, Numbers or Google Sheets. Phone numbers are stored as text, so the leading `+` is kept. Group exports add a "Groups" summary sheet, and optionally one sheet per group (tick the option under the export bar). |
| CSV | Importing into other tools. If you open a CSV directly in Excel, long numbers may display in scientific notation; use the Excel export instead. |
| vCard (.vcf) | Importing into Google Contacts, iPhone or Android. One card per phone number; people with no visible number are skipped. |
| JSON | Scripts and long-term archiving. |

Use the **Columns** button to hide columns you do not need. Your choice is remembered.

### Full backup

**Full backup (.zip)** in the top-right corner ignores the on-screen filters and saves everything in one file:

- `whatsapp-backup.xlsx`: all lists as sheets in one workbook
- `whatsapp-backup.json`: contacts with their groups, and groups with current and past members
- `all-contacts.csv`, `saved-contacts.csv`, `chat-contacts.csv`
- `group-members.csv`, `past-group-members.csv`, `groups.csv`
- `all-contacts.vcf`, `saved-contacts.vcf`
- `README.txt`

Press **Refresh from WhatsApp** after you join a group, add a contact, or someone leaves a group.

## 7. Columns

Name, Phone, Group, Group role, Membership, Left on, Country, Saved name, WhatsApp name, Business name, Saved contact, Business, All shared groups, Labels, Blocked, Has chat, WhatsApp ID.

- **Name** is the best name available: your saved name, then a verified business name, then the name the person set on WhatsApp. It is blank if WhatsApp has none.
- **Country** is inferred from the calling code only (`+1` covers the US and Canada).
- **All shared groups** lists the groups you currently share with that person.

## 8. Limits

- **Hidden phone numbers.** WhatsApp identifies many group members by a private ID instead of a phone number. If WhatsApp has not shared a member's number with your device, no tool running in your browser can read it; those rows show a name but no number. This is most common in community announcement groups.
- **Possible duplicates under "Everyone".** An unsaved person can appear twice (once with a number, once with a name only) when WhatsApp has not stored the link between the two on your device. Group member lists are not affected.
- **Only what is on this device.** The extension reads the copy of your data that WhatsApp Web keeps in this browser. A group marked "may be out of date" has a member list WhatsApp itself flagged for re-sync: open that group in WhatsApp Web, then press Refresh. Groups you have left show 0 members.
- **WhatsApp can change its storage format.** If an update breaks the extension, see Troubleshooting.

## 9. Troubleshooting

| Problem | Fix |
| --- | --- |
| "WhatsApp Web is not open" | Open <https://web.whatsapp.com> in the same Chrome profile, then press **Try again**. |
| "WhatsApp Web is open but has no contacts yet" | Finish linking your phone and wait for chats to load, then press **Try again**. |
| "Could not read from the WhatsApp Web tab" | Reload the WhatsApp Web tab, wait for it to load, then press **Try again**. |
| A group shows fewer members than expected | Open the group in WhatsApp Web so it re-syncs, then press **Refresh from WhatsApp**. |
| Numbers look like `6.14E+10` in Excel | You opened a CSV. Use the **Excel** export instead. |
| The toolbar icon is missing | Go to `chrome://extensions`, check the extension is enabled, and pin it from the puzzle-piece menu. |
| It stopped working after a WhatsApp update | Click **Diagnostics** (bottom-right of the dashboard) and **Copy**. It lists field names and counts only, never names, numbers or messages, so it is safe to share when asking for a fix. |

## 10. Privacy and responsible use

- No data leaves your computer. The only permissions are `scripting` and access to `web.whatsapp.com`.
- It reads contact, chat-list, group and label records in read-only mode. It never reads messages and never writes to WhatsApp's data.
- The exported files contain other people's phone numbers. Store them carefully and keep them for your own records.
- WhatsApp's Terms of Service prohibit collecting information about users "in any impermissible or unauthorized manner" and prohibit bulk or automated messaging (<https://www.whatsapp.com/legal/terms-of-service>). This tool sends nothing to WhatsApp, but using exported numbers for unsolicited messaging can get an account banned.
- This project is not affiliated with WhatsApp or Meta.

## 11. Files in the folder

| File | Purpose |
| --- | --- |
| `manifest.json` | Extension definition (Manifest V3) |
| `background.js` | Opens the dashboard when the toolbar icon is clicked |
| `app.html`, `app.css`, `app.js` | The dashboard |
| `lib/reader.js` | Read-only reader for WhatsApp Web's local database |
| `lib/model.js` | Turns raw records into people, groups and rows |
| `lib/exporters.js` | CSV, vCard, JSON, Excel and zip writers |
| `lib/countries.js` | Calling code to country lookup |
| `lib/demo.js` | Made-up sample data for trying the interface |
