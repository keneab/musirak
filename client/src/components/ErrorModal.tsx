interface ErrorModalProps {
  message: string;
  onDismiss: () => void;
}

export function ErrorModal({ message, onDismiss }: ErrorModalProps) {
  return (
    <div
      className="modal-backdrop modal-backdrop--error"
      onClick={onDismiss}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="error-modal-title"
    >
      <div className="error-modal" onClick={(e) => e.stopPropagation()}>
        <h2 id="error-modal-title" className="error-modal-title">
          Something went wrong
        </h2>
        <p className="error-modal-message">{message}</p>
        <div className="error-modal-actions">
          <button type="button" className="error-ok-btn" onClick={onDismiss}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
