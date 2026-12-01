"use client";

import { Clickon } from "./icon";
import { relativeTime } from "@/lib/client/format";
import type { Pin } from "@pinboard/core";

type Props = {
  pin: Pin;
  selected?: boolean;
  onTag: (tag: string) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
  fresh?: boolean;
};

export const PinCard = ({ pin, selected, onTag, onDelete, onSelect, fresh }: Props) => {
  const pending = pin.status !== "ready" || !pin.embedding?.length;
  const summary = pin.summary && pin.summary !== pin.title ? pin.summary : pin.description !== pin.title ? pin.description : "";

  return (
    <article
      id={`pin-${pin.id}`}
      className={`pin-card ${selected ? "is-selected" : ""} ${pending ? "is-pending" : ""} ${fresh ? "wall-settle" : ""}`}
      onClick={() => onSelect(pin.id)}
    >
      <div className="pin-top">
        <span className="pin-dot" aria-hidden="true" />
        <span className="pin-domain">{pin.domain}</span>
        <span className="pin-time">{relativeTime(pin.createdAt)}</span>
        <div className="pin-actions">
          <a
            href={pin.url}
            target="_blank"
            rel="noreferrer"
            aria-label={`open ${pin.title}`}
            onClick={(event) => event.stopPropagation()}
          >
            <Clickon name="link" size={14} />
          </a>
          <button
            type="button"
            aria-label={`remove ${pin.title}`}
            onClick={(event) => {
              event.stopPropagation();
              onDelete(pin.id);
            }}
          >
            <Clickon name="trash" size={13} />
          </button>
        </div>
      </div>

      <a
        className="pin-title"
        href={pin.url}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => event.stopPropagation()}
      >
        {pin.title}
      </a>

      {summary ? <p className="pin-summary">{summary}</p> : null}

      <div className="pin-footer">
        <div className="pin-tags">
          {pin.tags.length ? (
            pin.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                className="wall-tag"
                onClick={(event) => {
                  event.stopPropagation();
                  onTag(tag);
                }}
              >
                {tag}
              </button>
            ))
          ) : pending ? (
            <span className="pin-pending">reading…</span>
          ) : null}
        </div>
        {pin.note ? <p className="pin-note">“{pin.note}”</p> : null}
      </div>
    </article>
  );
};
