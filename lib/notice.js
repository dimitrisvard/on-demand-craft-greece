/**
 * Messages to the owner from the api/ handlers (tender and startup alerts).
 *
 * microns-ops installs a router (workers/ops/src/notify/legacy.ts) that applies the notification rules. Without one
 * the message goes straight to Telegram. Never throws; a failure is logged with the type and the status only, because
 * the text of a network error can hold the address with the bot token.
 */
let router = null;

/** @param {((type: string, text: string) => Promise<void>) | null} fn */
export function setNoticeRouter(fn) {
  router = fn;
}

/** Sends one plain text; `type` is a type of workers/ops/src/notify/rules.ts. */
export async function sendOwnerNotice(type, text) {
  try {
    if (router) {
      await router(type, text);
      return;
    }
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (!botToken || !chatId) return;
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    if (!response.ok) console.error(`[notice] ${type} not delivered: ${response.status}`);
  } catch {
    console.error(`[notice] ${type} not delivered`);
  }
}
