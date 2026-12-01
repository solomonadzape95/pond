import type { ReactNode } from "react";
import { Clickon } from "@/components/icon";
import { popupPage } from "./fixtures";

type PopupVariant = "save" | "success" | "settings";

const Gear = () => <Clickon name="settings" size={14} />;

const Cross = () => <Clickon name="cancel" size={13} />;

const Brand = () => (
  <span className="pv-popup__brand">
    <Clickon name="wall" size={13} />
    pond<span>.</span>
  </span>
);

const Frame = ({
  variant,
  caption,
  children,
}: {
  variant: PopupVariant;
  caption: string;
  children: ReactNode;
}) => (
  <figure className="pv-popup-figure">
    <div className={`pv-popup pv-popup--${variant}`}>
      <header className="pv-popup__head">
        <Brand />
        <span className="pv-popup__icon">{variant === "settings" ? <Cross /> : <Gear />}</span>
      </header>
      {children}
    </div>
    <figcaption>{caption} · 360px</figcaption>
  </figure>
);

export const PreviewPopups = () => {
  return (
    <div className="pv-popups">
      <Frame variant="save" caption="save">
        <div className="pv-popup__body">
          <h3 className="pv-popup__title">{popupPage.title}</h3>
          <p className="pv-popup__url">{popupPage.host}</p>

          <p className="pv-popup__link">+ add a note</p>
          <p className="pv-popup__textarea">{popupPage.note}</p>

          <span className="wall-button wall-button--primary pv-popup__cta"><Clickon name="pin" size={12} /> pin this page</span>
          <span className="wall-button wall-button--quiet pv-popup__cta">open board</span>
          <p className="pv-popup__hint">tags and the map happen automatically</p>
        </div>
      </Frame>

      <Frame variant="success" caption="success">
        <div className="pv-popup__body">
          <div className="pv-popup__receipt wall-paper">
            <div className="pv-popup__receipt-top">
              <h3>saved.</h3>
              <span className="pv-popup__stamp" aria-hidden="true" />
            </div>
            <p className="pv-popup__receipt-title">{popupPage.title}</p>
            <ul className="pv-popup__tags">
              {popupPage.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
            <p className="pv-popup__receipt-meta">{popupPage.host} · just now</p>
          </div>
          <div className="pv-popup__row">
            <span className="wall-button pv-popup__row-button">save another</span>
            <span className="wall-button wall-button--primary pv-popup__row-button">open board</span>
          </div>
          <p className="pv-popup__hint">synced · tags placed on the map</p>
        </div>
      </Frame>

      <Frame variant="settings" caption="settings">
        <div className="pv-popup__body">
          <h3 className="pv-popup__title">settings.</h3>

          <p className="pv-popup__field-label">sync code</p>
          <div className="pv-popup__code wall-paper">
            <code>{popupPage.syncCode}</code>
            <span className="pv-popup__copy">copy</span>
          </div>

          <p className="pv-popup__field-label">dashboard url</p>
          <p className="pv-popup__url-field">{popupPage.boardUrl}</p>

          <span className="wall-button wall-button--primary pv-popup__cta">save settings</span>
          <span className="wall-button wall-button--quiet pv-popup__cta">open board</span>
          <p className="pv-popup__hint">
            The sync code never leaves this device except as an encrypted board key. The server only sees
            ciphertext.
          </p>
        </div>
      </Frame>
    </div>
  );
};
