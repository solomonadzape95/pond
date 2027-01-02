import { BRIDGE_TICK_KEY, type BridgeDrop } from "@/src/messages";
import { isLocalOrigin } from "@/src/settings";

/**
 * Runs only on the pond web app. It relays device-only drops from the
 * extension to the page so both share one pond without an account. The page
 * re-validates every drop; nothing is sent anywhere else.
 */
const LOCAL_MATCHES = ["http://localhost/*", "http://127.0.0.1/*"];

const origins = (): string[] => {
  const list: string[] = [];
  let configuredValid = false;
  let configuredIsLocal = false;
  const configured = import.meta.env.WXT_PUBLIC_WEB_URL;
  if (configured) {
    try {
      const origin = new URL(configured).origin;
      configuredValid = true;
      configuredIsLocal = isLocalOrigin(origin);
      if (!configuredIsLocal) list.push(`${origin}/*`);
    } catch {
      // A malformed build-time URL only drops that origin.
    }
  }
  // Omitting the port matches every port a local Pond dev server may use.
  if (import.meta.env.DEV || !configuredValid || configuredIsLocal) {
    list.push(...LOCAL_MATCHES);
  }
  return [...new Set(list)];
};

export default defineContentScript({
  matches: origins(),
  runAt: "document_idle",
  main() {
    const PAGE = "pond-web";
    const EXTENSION = "pond-extension";
    const VERSION = browser.runtime.getManifest().version;

    const post = (message: Record<string, unknown>) =>
      window.postMessage({ source: EXTENSION, ...message }, window.location.origin);

    const sendDrops = async (since?: number) => {
      try {
        const request: Record<string, unknown> = { type: "pinboard:bridge-pull" };
        if (typeof since === "number" && Number.isFinite(since)) request.since = since;
        const response = (await browser.runtime.sendMessage(request)) as
          | { drops?: BridgeDrop[] }
          | undefined;
        post({ type: "drops", drops: response?.drops ?? [] });
      } catch {
        // The extension was reloaded; the page keeps its own drops.
      }
    };

    let reportedOrigin = false;
    const reportOrigin = () => {
      if (reportedOrigin) return;
      reportedOrigin = true;
      void browser.runtime
        .sendMessage({ type: "pinboard:bridge-seen", origin: window.location.origin })
        .catch(() => undefined);
    };

    window.addEventListener("message", (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data as {
        source?: string;
        type?: string;
        since?: unknown;
        drops?: unknown;
        requestId?: unknown;
        code?: unknown;
        dek?: unknown;
        webUrl?: unknown;
        latestExtensionVersion?: unknown;
      } | null;
      if (data?.source !== PAGE) return;
      if (data.type === "hello") {
        post({ type: "ready", version: VERSION });
        reportOrigin();
        if (typeof data.latestExtensionVersion === "string") {
          void browser.runtime
            .sendMessage({
              type: "pinboard:check-update",
              latestVersion: data.latestExtensionVersion,
              origin: window.location.origin,
            })
            .catch(() => undefined);
        }
      }
      if (data.type === "request-drops") {
        reportOrigin();
        void sendDrops(typeof data.since === "number" ? data.since : undefined);
      }
      if (data.type === "push-drops") {
        void browser.runtime
          .sendMessage({ type: "pinboard:bridge-push", drops: data.drops })
          .catch(() => undefined);
      }
      if (data.type === "pair-extension") {
        if (
          typeof data.requestId !== "string" ||
          typeof data.code !== "string" ||
          typeof data.dek !== "string" ||
          typeof data.webUrl !== "string"
        ) {
          if (typeof data.requestId === "string") {
            post({
              type: "pair-result",
              requestId: data.requestId,
              ok: false,
              error: "The extension received an incomplete pair request.",
            });
          }
          return;
        }
        const { requestId } = data;
        void browser.runtime
          .sendMessage({
            type: "pinboard:pair-direct",
            code: data.code,
            dek: data.dek,
            webUrl: data.webUrl,
          })
          .then((res: { ok?: boolean; label?: string; error?: string } | undefined) => {
            post({
              type: "pair-result",
              requestId,
              ok: Boolean(res?.ok),
              ...(res?.label ? { label: res.label } : {}),
              ...(res?.error ? { error: res.error } : {}),
            });
          })
          .catch((cause: unknown) => {
            post({
              type: "pair-result",
              requestId,
              ok: false,
              error:
                cause instanceof Error && cause.message
                  ? cause.message
                  : "The extension could not pair.",
            });
          });
      }
    });

    browser.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[BRIDGE_TICK_KEY]) post({ type: "changed" });
    });

    post({ type: "ready", version: VERSION });
  },
});
