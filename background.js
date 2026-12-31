// Opens (or focuses) the exporter dashboard when the toolbar icon is clicked.
// No data passes through this file and nothing is sent anywhere.
const APP_URL = chrome.runtime.getURL('app.html');

async function openDashboard() {
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
    const existing = contexts.find((c) => c.documentUrl && c.documentUrl.startsWith(APP_URL) && c.tabId >= 0);
    if (existing) {
      await chrome.tabs.update(existing.tabId, { active: true });
      if (existing.windowId >= 0) await chrome.windows.update(existing.windowId, { focused: true });
      return;
    }
  } catch (e) {
    // Fall through and open a new tab.
  }
  await chrome.tabs.create({ url: APP_URL });
}

chrome.action.onClicked.addListener(openDashboard);
