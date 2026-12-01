type Props = {
  label: string;
  count?: number;
  active?: boolean;
  onClick?: () => void;
};

export const FolderStack = ({ label, count, active = false, onClick }: Props) => (
  <button type="button" className={`folder-stack ${active ? "is-active" : ""}`} onClick={onClick}>
    <span className="folder-sheet folder-sheet--back" aria-hidden="true" />
    <span className="folder-sheet folder-sheet--mid" aria-hidden="true" />
    <span className="folder-sheet folder-sheet--front">
      <span className="folder-tab" aria-hidden="true" />
      <span className="folder-label">{label}</span>
      {typeof count === "number" ? <span className="folder-count">{count}</span> : null}
    </span>
  </button>
);

export const EmptyFolder = () => (
  <div className="empty-folder" aria-hidden="true">
    <span className="folder-sheet folder-sheet--back" />
    <span className="folder-sheet folder-sheet--mid" />
    <span className="folder-sheet folder-sheet--front">
      <span className="folder-tab" />
    </span>
  </div>
);
