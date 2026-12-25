// What the desk's address answers with at once, while the calendar, the tasks
// and the vault are being read: the desk's own ground, a card and the bottom
// bar, with one line of words. It is all in the first piece of HTML, so a slow
// line shows it before any script has arrived. It reads nothing and knows
// nobody. Without it the app's first loading screen, the old look, stood here.

import "../_desk/phone/phone.css";

export default function DeskLoading() {
  return (
    <div className="v2-desk-loading">
      <p className="v2-desk-loading-card">Reading your day.</p>
      <div className="v2-desk-loading-bar" aria-hidden="true" />
    </div>
  );
}
