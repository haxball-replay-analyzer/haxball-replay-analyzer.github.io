import { useDispatch, useSelector } from "react-redux";
import { PageClose } from "../Header";
import ReplayInfo from "./ReplayInfo";
import { useEffect, useLayoutEffect, useRef } from "react";
import ReplaysFilters from "./ReplaysFilters";
import ServerStatus, { useServerStatus, reportServerAnswer, reportServerNoAnswer } from "./ServerStatus";
import {
  setReplaysType, setLoadingMore, setPeriodState, setAllReplaysLoaded, listTimedOut, listMessage, RACING_TIMEOUT_MS
} from "../../slices/replaysSlice";
import { loadMoreReplays, search4Replays } from "../Home";

// B-15 (decyzja 30, propozycja 09 „Boisko”): lista powtórek jako siatka kart-boisk.
const PERIODS = [['week', 'Week'], ['month', 'Month'], ['all-time', 'All-time']];
// B-15: bez odpowiedzi serwera w tym czasie lista pokazuje stan „offline” (serwer milczy np. przy błędzie bazy).
const LIST_TIMEOUT_MS = RACING_TIMEOUT_MS;

let savedScroll = 0; // przewinięcie listy: „Wstecz” z odtwarzacza wraca w to samo miejsce

function ReplaysList() {

  const dispatch = useDispatch();
  const replays = useSelector(state => state.replays.replays);
  const replaysType = useSelector(state => state.replays.type);
  const filters = useSelector(state => state.replays.filters);
  const { status } = useServerStatus();
  var replaysLoaded = useSelector(state => state.replays.loaded)
  const loadingMore = useSelector(state => state.replays.loadingMore)
  const allReplaysLoaded = useSelector(state => state.replays.allReplaysLoaded)
  const listTimedOutNow = useSelector(state => state.replays.listTimedOut)
  const listError = useSelector(state => state.replays.listError)

  const scrollRef = useRef(null);
  useLayoutEffect(() => {
    if (!replaysLoaded) savedScroll = 0;
    else if (scrollRef.current) scrollRef.current.scrollTop = savedScroll;
  }, [replaysLoaded]);

  // Zmiana rodzaju listy zostawia filtry (dawniej lista wracała bez filtrów).
  function changeReplaysType(type) {
    if (type === replaysType) return;
    dispatch(setReplaysType(type))
    search4Replays(listMessage(filters, type))
  }

  function changePeriod(period) {
    if (period === filters.period) return;
    dispatch(setPeriodState(period))
    search4Replays(listMessage({ ...filters, period }, replaysType))
  }

  const list = replays.replays || [];
  // Liczba powtórek przed „kolejne 10”; null = nic nie czeka albo czas minął.
  const moreFromRef = useRef(null);

  function loadMore() {
    if (loadingMore || allReplaysLoaded || !replaysLoaded) return;
    moreFromRef.current = list.length;
    dispatch(setLoadingMore(true));
    loadMoreReplays()
  }

  // Kolejne 10 przy końcu listy (dawniej `scrollTopMax`, który ma tylko Firefox).
  function handleScroll(ev) {
    const el = ev.currentTarget;
    if (replaysLoaded) savedScroll = el.scrollTop;
    if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 80) loadMore();
  }

  // B-46: „kolejne 10” bez nowych powtórek (np. dokładnie 20 wyników) to koniec listy; dawniej każde
  // przewinięcie na dół wysyłało nowe zapytanie. Błąd `list_failed` nie kończy listy.
  useEffect(() => {
    if (loadingMore || moreFromRef.current === null) return;
    if (!listError && list.length === moreFromRef.current) dispatch(setAllReplaysLoaded(true));
    moreFromRef.current = null;
    if (!listError) reportServerAnswer();
  }, [loadingMore, list.length, listError, dispatch]);

  // B-15: serwer nie odpowiada na listę (pierwsze 10 albo kolejne): stan „offline” zamiast wiecznego kółka.
  useEffect(() => {
    if (replaysLoaded) {
      reportServerAnswer();
      return undefined;
    }
    const timer = setTimeout(() => {
      dispatch(listTimedOut());
      reportServerNoAnswer();
    }, LIST_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [replaysLoaded, dispatch]);

  useEffect(() => {
    if (!loadingMore) return undefined;
    const timer = setTimeout(() => {
      moreFromRef.current = null;
      dispatch(setLoadingMore(false));
      reportServerNoAnswer();
    }, LIST_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loadingMore, dispatch]);

  // „Try again” po braku odpowiedzi: to samo zapytanie co ostatnio widoczne filtry.
  function retryList() {
    search4Replays(listMessage(filters, replaysType));
  }

  const nickFilter = filters.players.length > 0;

  return (
    <div id="ReplaysList">
      <div className="replaysHeader">
        <h1>Replays</h1>
        <div className="segmented" role="group" aria-label="Replay list">
          <button aria-pressed={replaysType === 'latest'} onClick={() => changeReplaysType('latest')}>Latest</button>
          <button aria-pressed={replaysType === 'mostViewed'} onClick={() => changeReplaysType('mostViewed')}>Most viewed</button>
        </div>
        {replaysType === 'mostViewed' && (
          <div className="segmented" role="group" aria-label="Period">
            {PERIODS.map(([value, label]) => (
              <button key={value} aria-pressed={filters.period === value} onClick={() => changePeriod(value)}>{label}</button>
            ))}
          </div>
        )}
        <div style={{ flex: '1 1 0' }}></div>
        <PageClose />
      </div>
      <ReplaysFilters />
      {/* Bez paska „Connecting…”: znikałby po połączeniu i przesuwał listę (jak TD-081). */}
      {status !== 'connecting' && <ServerStatus onRetry={retryList} />}
      <div className="replaysContainer" ref={scrollRef} onScroll={handleScroll}>
        {replaysLoaded ? (
          <>
            {filters.modes.length > 0 && (
              <p className="replaysNote">Some older replays have no detected mode, so the mode filter does not show them.</p>
            )}
            {nickFilter && list.length !== 0 && (
              <p className="replaysNote">Nicks are not unique: replays with the same nick can come from different players.</p>
            )}
            {list.length !== 0 ? (
              <div className="replaysGrid">
                {list.map((r, index) => <ReplayInfo key={r.PublicId || r.ReplayId || index} i={index} />)}
              </div>
            ) : (
              <div className="replaysEmpty">There is no replay with given filters</div>
            )}
            {loadingMore && <div className="replaysSpinner"><div className="loadingSpinner" role="progressbar" aria-label="Loading"></div></div>}
            {/* B-46: przycisk także wtedy, gdy 10 kart mieści się bez przewijania (duży ekran). */}
            {!loadingMore && !allReplaysLoaded && list.length !== 0 && (
              <div className="replaysMore"><button className="ghostButton" onClick={loadMore}>Show more replays</button></div>
            )}
            {allReplaysLoaded && list.length !== 0 && <div className="replaysCount">Found {list.length} replays with given filters</div>}
          </>
        ) : status === 'off' ? (
          <div className="replaysEmpty">Public replays need the replay server.</div>
        ) : listTimedOutNow || status === 'offline' ? (
          <div className="replaysEmpty">No answer from the replay server.</div>
        ) : listError ? (
          <div className="replaysEmpty">Could not load the replay list. Please try again.</div>
        ) : (<div className="replaysSpinner replaysSpinner--full"><div className="loadingSpinner" role="progressbar" aria-label="Loading"></div></div>)}
      </div>
    </div>
  )
}
export default ReplaysList;
