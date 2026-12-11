import { BRIDGE_TICK_KEY, type BridgeDrop } from "@/src/messages";

/**
 * Runs only on the pond web app. It relays device-only drops from the
 * extension to the page so both share one pond without an account. The page
 * re-validates every drop; nothing is sent anywhere else.
 */
const origins = (): string[] => {
  const list = ["http://localhost:3000/*"];
  const configured = import.meta.env.WXT_PUBLIC_WEB_URL;
  if (configured) {
    try {
      list.push(`${new URL(configured).origin}/*`);
    } catch {
      // A malformed build-time URL only drops that origin.
    }
  }
  return [...new Set(list)];
};

export default defineContentScript({
  matches: origins(),
  runAt: "document_idle",
  main() {
    const PAGE = "pond-web";
    const EXTENSION = "pond-extension";

    const post = (message: Record<string, unknown>) =>
      window.postMessage({ source: EXTENSION, ...message }, window.location.origin);

    const sendDrops = async () => {
      try {
        const response = (await browser.runtime.sendMessage({ type: "pinboard:bridge-pull" })) as
          | { drops?: BridgeDrop[] }
          | undefined;
        post({ type: "drops", drops: response?.drops ?? [] });
      } catch {
        // The extension was reloaded; the page keeps its own drops.
      }
    };

    window.addEventListener("message", (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as { source?: string; type?: string } | null;
      if (data?.source !== PAGE) return;
      if (data.type === "hello") post({ type: "ready" });
      if (data.type === "request-drops") void sendDrops();
    });

    browser.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[BRIDGE_TICK_KEY]) post({ type: "changed" });
    });

    post({ type: "ready" });
  },
});
