import { ArrowUp, Loader2 } from 'lucide-react';
import type { FormEvent } from 'react';

interface SearchBarProps {
  query: string;
  isBusy: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export function SearchBar({ query, isBusy, onChange, onSubmit }: SearchBarProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim() || isBusy) {
      return;
    }
    onSubmit();
  };

  const hasText = query.length > 0;

  return (
    <form className="search-pill" onSubmit={handleSubmit}>
      <input
        type="text"
        className="search-input"
        placeholder="Search..."
        value={query}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Search YouTube or paste a link"
        autoComplete="off"
        spellCheck={false}
      />
      {hasText && (
        <button
          type="submit"
          className="search-submit-btn"
          disabled={isBusy || !query.trim()}
          aria-label="Submit search"
        >
          {isBusy ? (
            <Loader2 size={18} className="spin-icon" />
          ) : (
            <ArrowUp size={18} strokeWidth={2.25} />
          )}
        </button>
      )}
    </form>
  );
}
