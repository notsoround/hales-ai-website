export function CommitmentChoices({ suggestions, selected, draft, setDraft, onPick, disabled = false }: {
  suggestions: string[];
  selected?: string;
  disabled?: boolean;
  draft: string;
  setDraft: (value: string) => void;
  onPick: (text: string) => void;
}) {
  return <>
    <div className="nx-commit-chips" role="group" aria-label="Suggested commitments">
      {suggestions.map(item => (
        <button
          key={item}
          type="button"
          className={`nx-commit-chip${selected === item ? ' is-active' : ''}`}
          disabled={disabled}
          onClick={() => onPick(item)}
        >
          {item}
        </button>
      ))}
    </div>
    <form
      className="nx-commit-form"
      onSubmit={e => {
        e.preventDefault();
        if (draft.trim()) onPick(draft.trim());
      }}
    >
      <input
        type="text"
        maxLength={80}
        value={draft}
        placeholder="Or write one move for today…"
        aria-label="Custom commitment for today"
        onChange={e => setDraft(e.target.value)}
      />
      <button type="submit" disabled={disabled || !draft.trim()}>
        Save
      </button>
    </form>
  </>;
}
