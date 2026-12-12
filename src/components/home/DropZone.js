import { useEffect, useRef, useState } from "react";

// B-53: upuszczanie pliku .hbr2 na całe okno. Nakładka „Drop replay here” w czasie przeciągania pliku.
// `dragover` i `drop` zawsze z preventDefault, także gdy strona pliku nie przyjmuje (np. w odtwarzaczu):
// inaczej przeglądarka otworzy plik w karcie i gość straci stronę. Kilka plików: bierze pierwszy (wiele to B-22).
//   enabled  czy przyjmować plik (na start tylko strona główna, bez otwartej powtórki)
//   onFile   wywołanie z obiektem File

function hasFiles(ev) {
  const types = ev.dataTransfer && ev.dataTransfer.types;
  return Boolean(types) && Array.prototype.indexOf.call(types, 'Files') !== -1;
}

function DropZone({ enabled, onFile }) {
  const [active, setActive] = useState(false);
  const depthRef = useRef(0); // dragenter/dragleave przychodzą też z elementów potomnych
  const enabledRef = useRef(enabled);
  const onFileRef = useRef(onFile);

  useEffect(() => {
    enabledRef.current = enabled;
    onFileRef.current = onFile;
    if (!enabled) {
      depthRef.current = 0;
      setActive(false);
    }
  }, [enabled, onFile]);

  useEffect(() => {
    function onDragEnter(ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      depthRef.current += 1;
      if (enabledRef.current) setActive(true);
    }
    function onDragOver(ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = enabledRef.current ? 'copy' : 'none';
    }
    function onDragLeave(ev) {
      if (!hasFiles(ev)) return;
      depthRef.current = Math.max(0, depthRef.current - 1);
      if (depthRef.current === 0) setActive(false);
    }
    function onDrop(ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      depthRef.current = 0;
      setActive(false);
      if (!enabledRef.current) return;
      const file = ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (file) onFileRef.current(file);
    }
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  if (!active) return null;
  return (
    <div className='v4-drop-overlay' aria-hidden='true'>
      <div className='v4-drop-box'>
        <svg width='48' height='48' viewBox='0 0 44 44' fill='none' stroke='currentColor' strokeWidth='3.5' strokeLinecap='round' strokeLinejoin='round'>
          <path d='M22 8v20M14 20l8 8 8-8'></path>
          <path d='M8 28v6a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2v-6'></path>
        </svg>
        <span>Drop replay here</span>
        <small>.hbr2 file</small>
      </div>
    </div>
  );
}

export default DropZone;
