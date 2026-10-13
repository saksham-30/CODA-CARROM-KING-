/**
 * Original CodaCarrom wordmark — a stylised carrom coin rendered with the
 * game name. Uses only typography and simple vector shapes; no third-party
 * assets.
 */
export default function Wordmark() {
  return (
    <div className="wordmark">
      <div className="wordmark-mark" aria-hidden="true">
        <div className="wordmark-coin" />
      </div>
      <div className="wordmark-text">
        Coda<span className="accent">Carrom</span>
      </div>
      <div className="wordmark-sub">Local Practice</div>
    </div>
  );
}
