import { useRef, useState } from "react";

// Komunikat w lewym górnym rogu. Pojawia się i znika tym samym krótkim przejściem co strony (App.scss, `#modal`).
//   openModal(message, color, seconds = 3)   klik zamyka wcześniej

export let openModal = function () { }; // podmieniana w Modal() przy każdym renderze

function Modal() {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState({ message: '', color: 'black' }); // zostaje po zamknięciu, na czas znikania
  const timerRef = useRef(null);

  openModal = function (message, color, seconds = 3) {
    setContent({ message, color });
    setOpen(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setOpen(false), seconds * 1000);
  }

  return (
    <div id="modal" className={open ? 'is-open' : undefined} role="status" onClick={() => setOpen(false)} style={{ backgroundColor: content.color }}>
      {content.message}
    </div>
  );
}

export default Modal;
