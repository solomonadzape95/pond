export const PreviewGraph = () => {
  return (
    <div className="pv-graph-layout">
      <figure className="pv-map-card">
        <div className="pv-map__head">
          <span>map</span>
          <span className="pv-mono">47 pins · 62 edges</span>
        </div>

        <svg
          className="pv-graph-svg"
          viewBox="0 0 920 404"
          role="img"
          aria-label="Static graph specimen: square pin nodes, one amber selected node, a pending node, solid tag edges, dashed semantic edges, labels, and outlined clusters."
        >
          <defs>
            <pattern id="pv-graph-grid" width="46" height="46" patternUnits="userSpaceOnUse">
              <path d="M46 0H0V46" fill="none" stroke="var(--wall-line)" strokeWidth="1" />
            </pattern>
          </defs>

          <rect width="920" height="404" className="pv-graph__field" />
          <rect width="920" height="404" fill="url(#pv-graph-grid)" opacity="0.55" />

          <rect x="64" y="58" width="354" height="260" className="pv-cluster" />
          <text x="78" y="46" className="pv-graph__cluster-label">
            cluster / interface
          </text>

          <rect x="562" y="118" width="286" height="224" className="pv-cluster" />
          <text x="576" y="106" className="pv-graph__cluster-label">
            cluster / reading
          </text>

          <path d="M154 143L252 107" className="pv-edge pv-edge--tag" />
          <path d="M262 107L366 179" className="pv-edge pv-edge--tag" />
          <path d="M149 148L195 262" className="pv-edge pv-edge--tag" />
          <path d="M200 267L304 261" className="pv-edge pv-edge--tag" />
          <path d="M371 184L309 261" className="pv-edge pv-edge--tag" />
          <path d="M610 195L708 163" className="pv-edge pv-edge--tag" />
          <path d="M718 168L760 253" className="pv-edge pv-edge--tag" />
          <path d="M605 200L648 311" className="pv-edge pv-edge--tag" />
          <path d="M765 258L653 311" className="pv-edge pv-edge--tag" />

          <path d="M376 184L600 195" className="pv-edge pv-edge--semantic" />
          <path d="M314 266C450 344 540 336 648 311" className="pv-edge pv-edge--semantic" />
          <path d="M653 316L694 347" className="pv-edge pv-edge--semantic" />
          <path d="M718 168C770 170 786 206 760 248" className="pv-edge pv-edge--semantic" />

          <rect x="144" y="138" width="10" height="10" className="pv-node pv-node--paper" />
          <rect x="252" y="102" width="10" height="10" className="pv-node pv-node--paper" />
          <rect x="366" y="174" width="10" height="10" className="pv-node pv-node--paper" />
          <rect x="190" y="262" width="10" height="10" className="pv-node pv-node--ink" />
          <rect x="304" y="256" width="10" height="10" className="pv-node pv-node--paper" />
          <rect x="600" y="190" width="10" height="10" className="pv-node pv-node--paper" />
          <rect x="706" y="156" width="12" height="12" className="pv-node pv-node--selected" />
          <rect x="760" y="248" width="10" height="10" className="pv-node pv-node--ink" />
          <rect x="648" y="306" width="10" height="10" className="pv-node pv-node--paper" />
          <rect x="694" y="342" width="12" height="12" className="pv-node pv-node--pending" />

          <text x="726" y="166" className="pv-graph__label">
            design systems
          </text>
          <text x="208" y="267" className="pv-graph__label">
            slow interfaces
          </text>

          <rect x="886" y="18" width="14" height="14" className="pv-graph__corner" />
          <text x="828" y="29" className="pv-graph__corner-label">
            00 / 12
          </text>
        </svg>

        <div className="pv-map__legend" aria-label="Graph legend">
          <span className="pv-legend__item">
            <span className="pv-legend__node" aria-hidden="true" />
            square pin node
          </span>
          <span className="pv-legend__item">
            <span className="pv-legend__node pv-legend__node--pending" aria-hidden="true" />
            pending node
          </span>
          <span className="pv-legend__item">
            <span className="pv-legend__line" aria-hidden="true" />
            tag edge
          </span>
          <span className="pv-legend__item">
            <span className="pv-legend__line pv-legend__line--semantic" aria-hidden="true" />
            semantic edge
          </span>
          <span className="pv-legend__item">
            <span className="pv-legend__label" aria-hidden="true">
              Aa
            </span>
            label
          </span>
          <span className="pv-legend__item">
            <span className="pv-legend__cluster" aria-hidden="true" />
            cluster outline
          </span>
        </div>
        <figcaption>static specimen · no Sigma canvas</figcaption>
      </figure>

      <figure className="pv-minimap">
        <div className="pv-map__head">
          <span>mini-map</span>
          <span className="pv-mono">viewport 0.42&times;</span>
        </div>
        <svg
          viewBox="0 0 920 404"
          role="img"
          aria-label="Mini-map composition with a one-pixel viewport rectangle."
        >
          <defs>
            <pattern id="pv-mini-grid" width="46" height="46" patternUnits="userSpaceOnUse">
              <path d="M46 0H0V46" fill="none" stroke="var(--wall-line)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="920" height="404" className="pv-graph__field" />
          <rect width="920" height="404" fill="url(#pv-mini-grid)" opacity="0.7" />

          <path d="M154 143L252 107L366 179L304 261L195 262L154 143" className="pv-edge pv-edge--tag" />
          <path d="M610 195L708 163L760 253L648 311L600 195" className="pv-edge pv-edge--tag" />
          <path d="M366 179L600 195" className="pv-edge pv-edge--semantic" />
          <path d="M304 261C450 344 540 336 648 311" className="pv-edge pv-edge--semantic" />

          <rect x="144" y="138" width="12" height="12" className="pv-node pv-node--paper" />
          <rect x="252" y="102" width="12" height="12" className="pv-node pv-node--paper" />
          <rect x="366" y="174" width="12" height="12" className="pv-node pv-node--paper" />
          <rect x="190" y="262" width="12" height="12" className="pv-node pv-node--ink" />
          <rect x="304" y="256" width="12" height="12" className="pv-node pv-node--paper" />
          <rect x="600" y="190" width="12" height="12" className="pv-node pv-node--paper" />
          <rect x="706" y="156" width="14" height="14" className="pv-node pv-node--selected" />
          <rect x="760" y="248" width="12" height="12" className="pv-node pv-node--ink" />
          <rect x="648" y="306" width="12" height="12" className="pv-node pv-node--paper" />
          <rect x="694" y="342" width="14" height="14" className="pv-node pv-node--pending" />

          <rect x="90" y="72" width="424" height="284" className="pv-minimap__viewport" />
          <path d="M90 72h18M90 72v18M514 72h-18M514 72v18" className="pv-minimap__ticks" />
          <path d="M90 356h18M514 356h-18" className="pv-minimap__ticks" />
        </svg>
        <figcaption>mini-map · current viewport</figcaption>
      </figure>
    </div>
  );
};
