import { Clickon } from "@/components/icon";
import type { PreviewPinData, PreviewPinVariant } from "./fixtures";

type Props = {
  pin: PreviewPinData;
  variant: PreviewPinVariant;
  caption: string;
};

export const PreviewPin = ({ pin, variant, caption }: Props) => {
  const pending = variant === "pending";
  const paper = variant === "paper";

  return (
    <figure className="pv-pin-figure">
      <article
        className={`pv-pin pv-pin--${variant}${paper ? " pv-pin--selected wall-paper" : ""}`}
        aria-busy={pending || undefined}
      >
        <div className="pv-pin__top">
          <span className="pv-pin__monogram" aria-hidden="true">
            {pin.initial}
          </span>
          <span className="pv-pin__meta">
            <span className="pv-pin__domain">{pin.domain}</span>
            <span className="pv-pin__time">{pin.time}</span>
          </span>
          {pending ? (
            <span className="pv-pin__pending">pending</span>
          ) : (
            <span className="pv-pin__arrow" aria-hidden="true">
              <Clickon name="link" size={13} />
            </span>
          )}
        </div>

        <h3 className="pv-pin__title">{pin.title}</h3>
        {pin.summary ? <p className="pv-pin__summary">{pin.summary}</p> : null}
        {pin.note ? <blockquote className="pv-pin__note">&ldquo;{pin.note}&rdquo;</blockquote> : null}

        <div className="pv-pin__footer">
          <ul className="pv-pin__tags" aria-label="Tags">
            {pin.tags.map((tag) => (
              <li key={tag} className="pv-pin__tag">
                {tag}
              </li>
            ))}
          </ul>
          {pending ? (
            <span className="wall-status wall-status--busy">
              <span className="wall-status__dot" />
              tagging&hellip;
            </span>
          ) : null}
          {paper ? <span className="pv-pin__state">selected</span> : null}
        </div>
      </article>
      <figcaption>{caption}</figcaption>
    </figure>
  );
};
