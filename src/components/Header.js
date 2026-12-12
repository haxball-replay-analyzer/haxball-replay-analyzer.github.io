import { useDispatch, useSelector } from "react-redux";
import { setMainMode, setPrivacyOpen, setRatingsInfoOpen } from "../slices/mainModeSlice";
import RatingsInfo from "./RatingsInfo";

function Header() {

  const version = useSelector((state) => state.mainMode.version);
  const mainMode = useSelector((state) => state.mainMode.value);
  const ratingsInfoOpen = useSelector((state) => state.mainMode.ratingsInfoOpen);
  const privacyOpen = useSelector((state) => state.mainMode.privacyOpen);
  const dispatch = useDispatch();

  function openPrivacy(ev) {
    ev.preventDefault();
    dispatch(setPrivacyOpen(true));
  }

  // Adres z #privacy albo #ratings otwiera okno od razu (mainModeSlice); po zamknięciu kotwica znika,
  // żeby odświeżenie go nie otwierało.
  function clearHash(hash) {
    if (window.location.hash === hash) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
    }
  }

  function openRatingsInfo(ev) {
    ev.preventDefault();
    dispatch(setRatingsInfoOpen(true));
  }

  // U4: tryb główny `racing` (tory i rekordy, B-41); B-16: podstrona API. Drugi klik wraca na stronę główną.
  function toggleMode(mode) {
    return function (ev) {
      ev.preventDefault();
      dispatch(setMainMode(mainMode === mode ? 'home' : mode));
    };
  }

  return (
    <>
      <div className="header">
        <span className="title">Haxball Replay Analyzer <a href="#changelog" className="v4-version" title="Changelog" onClick={toggleMode('changelog')}>v{version}</a></span>
        <a href="#racing" className={mainMode === 'racing' ? 'v4-nav-active' : undefined} onClick={toggleMode('racing')}>Racing</a>
        <a href="#api" className={mainMode === 'api' ? 'v4-nav-active' : undefined} onClick={toggleMode('api')}>API</a>
        <a href="http://blog.haxball.com" target="_blank" rel='noreferrer'>News</a>
        <a href="https://www.haxball.com/play" className="active" target="_blank" rel='noreferrer'>Play</a>
        <a href="https://www.haxball.com/community" target="_blank" rel='noreferrer'>Community</a>
        <a href="https://haxracing.com" target="_blank" rel='noreferrer'>HaxRacing</a>
        <a href="https://haxball-stadium-editor.github.io" target="_blank" rel='noreferrer'>Stadium Editor</a>
        <a href="https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io/issues" target="_blank" rel='noreferrer'>Report Bugs</a>
        <a href="https://kpias760.github.io/haxball-replay-analyzer.github.io/" target="_blank" rel='noreferrer'>Old version</a>
        <a href="https://github.com/haxball-replay-analyzer/haxball-replay-analyzer.github.io#readme" target="_blank" rel='noreferrer'>Help</a>
        <a href="#ratings" onClick={openRatingsInfo}>Ratings</a>
        <a href="#privacy" onClick={openPrivacy}>Privacy</a>
      </div >
      {ratingsInfoOpen && <RatingsInfo onClose={() => { dispatch(setRatingsInfoOpen(false)); clearHash('#ratings'); }} />}
      {privacyOpen && <PrivacyInfo onClose={() => { dispatch(setPrivacyOpen(false)); clearHash('#privacy'); }} />}
    </>
  );
}

// Decyzja 4: podstrona „Privacy”. Okno nad każdym widokiem (strona główna, listy, odtwarzacz), bez zmiany
// mainMode, więc wczytana powtórka zostaje. Otwiera je górny pasek i zdanie przy wczytaniu pliku (B-13).
function PrivacyInfo({ onClose }) {
  return (
    <div className='privacy-overlay' onClick={onClose}>
      <div className='dialog' onClick={ev => ev.stopPropagation()}>
        <div className='privacy-info'>
          <h2>Privacy</h2>
          <h3>How uploads work</h3>
          <p>Every replay you load is analysed in your browser.</p>
          <p>When the replay server is online, every replay you load (up to 3 MB) is also saved on the HBRA server, so you can share it by link. When the server is offline, nothing is uploaded.</p>
          <p>Public replays are listed in “Latest replays” and “Most viewed replays”. Anyone can watch them and see nicks, chat and stats.</p>
          <p>With the box “Don't add this replay to the public list” ticked, the replay is unlisted: it is on no list and opens only from its link.</p>
          <p>We don't store your IP address. To delete a replay, send its link on Discord or by e-mail (see Contact on the home page).</p>
          <h3>Analytics</h3>
          <p>The site uses Google Analytics to count visits (pages, country, device). Google Analytics does not get your replay files, nicks or chat.</p>
          <button type='button' onClick={onClose}>Back</button>
        </div>
      </div>
    </div>
  );
}

export default Header;
