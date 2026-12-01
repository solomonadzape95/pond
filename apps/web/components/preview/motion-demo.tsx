"use client";

import { useState } from "react";

export const MotionDemo = () => {
  const [run, setRun] = useState(0);
  const [reduced, setReduced] = useState(false);

  return (
    <div className={`pv-motion${reduced ? " is-reduced" : ""}`}>
      <div className="pv-motion__stage">
        <div className="pv-motion__arrivals" key={run}>
          <article className="pv-motion__card wall-settle">
            <div className="pv-motion__card-head">
              <span className="pv-motion__monogram">A</span>
              <span className="pv-mono">are.na · 2h</span>
            </div>
            <h3>Designing for the long now</h3>
            <div className="pv-motion__tags">
              <span>design</span>
              <span>interface</span>
            </div>
          </article>

          <div className="pv-motion__receipt wall-settle wall-paper">
            <span className="pv-motion__receipt-label">saved</span>
            <p>the garden and the stream</p>
            <span className="pv-mono">are.na · just now</span>
          </div>
        </div>
      </div>

      <div className="pv-motion__controls">
        <p className="pv-motion__readout">settle · 180ms · cubic-bezier(.2,.8,.2,1)</p>
        <p className="pv-motion__copy">
          A pin and its receipt arrive together. Replay resets both. The toggle forces the reduced state
          without changing system settings.
        </p>
        <div className="pv-motion__buttons">
          <button type="button" className="wall-button" onClick={() => setRun((value) => value + 1)}>
            replay
          </button>
          <label className="pv-switch">
            <input
              type="checkbox"
              checked={reduced}
              onChange={(event) => setReduced(event.target.checked)}
            />
            <span className="pv-switch__track" aria-hidden="true">
              <span className="pv-switch__thumb" />
            </span>
            <span className="pv-switch__label">reduced motion</span>
          </label>
        </div>
        <p className="pv-motion__state pv-mono">
          prefers-reduced-motion: {reduced ? "forced" : "respected"}
        </p>
      </div>
    </div>
  );
};
