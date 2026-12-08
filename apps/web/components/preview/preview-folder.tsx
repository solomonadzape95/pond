type FolderState = "closed" | "open" | "active";

type Props = {
  state: FolderState;
};

const sheets = [
  { index: "01", title: "Interface notes", count: "12" },
  { index: "02", title: "Reading list", count: "8" },
  { index: "03", title: "References", count: "24" },
];

const captions: Record<FolderState, string> = {
  closed: "closed · focus or hover to open",
  open: "open · sheets exposed",
  active: "active · one sheet selected",
};

export const PreviewFolder = ({ state }: Props) => {
  const interactive = state === "closed";

  return (
    <figure className="pv-folder-figure">
      <div
        className={`pv-folder pv-folder--${state}${interactive ? " pv-folder--interactive" : ""}`}
        tabIndex={interactive ? 0 : undefined}
        role="group"
        aria-label={
          interactive
            ? "Reading folder, closed. Focus or hover to preview the open state."
            : "Reading folder, open."
        }
      >
        <span className="pv-folder__tab">reading</span>
        {sheets.map((sheet, index) => (
          <div key={sheet.index} className={`pv-folder__sheet pv-folder__sheet--${index + 1}`}>
            <div className="pv-folder__sheet-head">
              <span className="pv-folder__sheet-index">folder / {sheet.index}</span>
              <span className="pv-folder__sheet-count">{sheet.count}</span>
            </div>
            <span className="pv-folder__sheet-title">{sheet.title}</span>
            <span className="pv-folder__sheet-rule" aria-hidden="true" />
            <span className="pv-folder__sheet-foot">updated 2h ago</span>
          </div>
        ))}
        <div className="pv-folder__pocket">
          <div className="pv-folder__pocket-main">
            <span className="pv-folder__pocket-title">design references</span>
            <span className="pv-folder__pocket-meta">24 pins · 3 stacks</span>
          </div>
          <span className="pv-folder__mark" aria-hidden="true">
            {state === "active" ? "01" : "24"}
          </span>
        </div>
      </div>
      <figcaption>{captions[state]}</figcaption>
    </figure>
  );
};
