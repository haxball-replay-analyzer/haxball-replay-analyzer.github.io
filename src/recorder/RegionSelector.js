// Wybór obszaru kadru na boisku (B-54), kod HBRA, MIT.
//
//   selectRegion(canvas) → Promise<{ fx, fy, fw, fh } | null>
//
// Nakładka nad canvasem boiska: przeciągnięcie myszą (albo palcem) zaznacza prostokąt. Wynik to ułamki
// rozmiaru canvasu (0..1), więc zmiana rozmiaru okna nie psuje kadru. Esc albo klik bez przeciągnięcia:
// null (bez zmiany); Enter: cały widok ({ fx: 0, fy: 0, fw: 1, fh: 1 }).

// prostokąt z dwóch punktów (piksele CSS) jako ułamki prostokąta elementu; za mały = null
export function rectToRegion(x0, y0, x1, y1, width, height, minPx) {
  minPx = null == minPx ? 16 : minPx;
  var left = Math.max(0, Math.min(x0, x1)), top = Math.max(0, Math.min(y0, y1));
  var right = Math.min(width, Math.max(x0, x1)), bottom = Math.min(height, Math.max(y0, y1));
  if (right - left < minPx || bottom - top < minPx || !(width > 0) || !(height > 0)) return null;
  return { fx: left / width, fy: top / height, fw: (right - left) / width, fh: (bottom - top) / height };
}

export function selectRegion(canvas) {
  return new Promise(function (resolve) {
    var rect = canvas.getBoundingClientRect();
    var overlay = document.createElement('div');
    overlay.className = 'hbra-region-selector';
    overlay.style.left = rect.left + 'px';
    overlay.style.top = rect.top + 'px';
    overlay.style.width = rect.width + 'px';
    overlay.style.height = rect.height + 'px';
    overlay.tabIndex = -1;
    var hint = document.createElement('div');
    hint.className = 'rs-hint';
    hint.textContent = 'Drag to select the area of the clip. Enter: whole view. Esc: cancel.';
    var box = document.createElement('div');
    box.className = 'rs-box';
    box.style.display = 'none';
    overlay.appendChild(hint);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    overlay.focus();
    var start = null;

    function local(e) {
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
    function done(result) {
      window.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(result);
    }
    function onKey(e) {
      if ('Escape' === e.key) {
        e.preventDefault();
        e.stopPropagation();
        done(null);
      } else if ('Enter' === e.key) {
        e.preventDefault();
        e.stopPropagation();
        done({ fx: 0, fy: 0, fw: 1, fh: 1 });
      }
    }
    window.addEventListener('keydown', onKey, true);
    overlay.addEventListener('pointerdown', function (e) {
      start = local(e);
      overlay.setPointerCapture && overlay.setPointerCapture(e.pointerId);
      box.style.display = 'block';
      box.style.left = start.x + 'px';
      box.style.top = start.y + 'px';
      box.style.width = '0px';
      box.style.height = '0px';
      e.preventDefault();
    });
    overlay.addEventListener('pointermove', function (e) {
      if (null == start) return;
      var p = local(e);
      box.style.left = Math.min(start.x, p.x) + 'px';
      box.style.top = Math.min(start.y, p.y) + 'px';
      box.style.width = Math.abs(p.x - start.x) + 'px';
      box.style.height = Math.abs(p.y - start.y) + 'px';
    });
    overlay.addEventListener('pointerup', function (e) {
      if (null == start) return;
      var p = local(e);
      var region = rectToRegion(start.x, start.y, p.x, p.y, rect.width, rect.height);
      start = null;
      done(region);
    });
  });
}
