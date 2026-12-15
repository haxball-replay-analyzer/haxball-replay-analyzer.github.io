import { useDispatch } from "react-redux";
import { setPrivacyOpen } from "../../slices/mainModeSlice";

// B-13, TD-007 (decyzje 4 i 25): co dzieje się z wczytanym plikiem, jedno zdanie i link do „Privacy”.
//   uploads   strona wyśle plik na serwer (serwer ustawiony i połączenie nie jest zamknięte)
//   unlisted  pole „Don't add this replay to the public list” (decyzja 25: plik idzie na serwer poza listy)
// Bez serwera pole znika, a zdanie mówi, że plik zostaje w przeglądarce (nic nie jest wysyłane); ramka ma tę samą wysokość.
function PrivacyNote({ uploads, unlisted, onUnlistedChange }) {
  const dispatch = useDispatch();

  function openPrivacy(ev) {
    ev.preventDefault();
    dispatch(setPrivacyOpen(true));
  }

  const privacyLink = <a href='#privacy' onClick={openPrivacy}>Privacy</a>;

  if (!uploads) {
    return (
      <div className='v4-privacy'>
        <p className='v4-privacy-note'>
          The replay server is offline, so your replay stays in this browser and is not uploaded. {privacyLink}
        </p>
      </div>
    );
  }

  return (
    <div className='v4-privacy'>
      <label className='v4-unlisted'>
        <input type='checkbox' checked={unlisted} onChange={ev => onUnlistedChange(ev.target.checked)} />
        <span>Don't add this replay to the public list</span>
      </label>
      <p className='v4-privacy-note'>
        Replays are saved on our server; unlisted ones open only by link. {privacyLink}
      </p>
    </div>
  );
}

export default PrivacyNote;
