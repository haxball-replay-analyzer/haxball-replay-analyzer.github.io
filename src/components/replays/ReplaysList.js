import { useDispatch, useSelector } from "react-redux";
import { setMainMode } from "../../slices/mainModeSlice";
import $ from 'jquery'
import ReplayInfo from "./ReplayInfo";
import { useEffect } from "react";
import ReplaysFilters from "./ReplaysFilters";
import { setReplaysType, setLoadingMore, setPeriodState, listMessage } from "../../slices/replaysSlice";
import { loadMoreReplays, search4Replays } from "../Home";
import CircularProgress from '@mui/material/CircularProgress';

// B-15 (decyzja 30, propozycja 09 „Boisko”): lista powtórek jako siatka kart-boisk.
const PERIODS = [['week', 'Week'], ['month', 'Month'], ['all-time', 'All-time']];

function ReplaysList() {

  const dispatch = useDispatch();
  const replays = useSelector(state => state.replays.replays);
  const replaysType = useSelector(state => state.replays.type);
  const filters = useSelector(state => state.replays.filters);
  var mainMode = useSelector(stats => stats.mainMode.value)
  var replaysLoaded = useSelector(state => state.replays.loaded)
  const loadingMore = useSelector(state => state.replays.loadingMore)
  const allReplaysLoaded = useSelector(state => state.replays.allReplaysLoaded)

  function callbackFn() {
    dispatch(setMainMode('home'))
  }

  function closeReplays() {

    $('.roomlist-view').animate({
      left: '0%',
    }, { duration: 700, easing: 'swing', queue: false });

    $('#ReplaysList').animate({
      left: '150%',
    }, { duration: 700, easing: 'swing', queue: false, complete: callbackFn });
  }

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

  // Kolejne 10 przy końcu listy (dawniej `scrollTopMax`, który ma tylko Firefox).
  function handleScroll(ev) {
    const el = ev.currentTarget;
    if (loadingMore || allReplaysLoaded || !replaysLoaded) return;
    if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
      dispatch(setLoadingMore(true));
      loadMoreReplays()
    }
  }

  useEffect(() => {
    if (mainMode === 'replays') {
      $('.roomlist-view').animate({
        left: '-150%',
      }, { duration: 700, easing: 'swing', queue: false });

      $('#ReplaysList').animate({
        left: '50%',
      }, { duration: 700, easing: 'swing', queue: false });
    }
  })

  const list = replays.replays || [];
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
        <button className="ghostButton" onClick={closeReplays} id="closeReplaysButton">
          Close
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>
        </button>
      </div>
      <ReplaysFilters />
      <div className="replaysContainer" onScroll={handleScroll}>
        {replaysLoaded ? (
          <>
            {filters.modes.length > 0 && (
              <p className="replaysNote">Older replays have no detected mode: the mode filter finds them only for SpaceBounce and Real Soccer.</p>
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
            {loadingMore && <div className="replaysSpinner"><CircularProgress /></div>}
            {allReplaysLoaded && list.length !== 0 && <div className="replaysCount">Found {list.length} replays with given filters</div>}
          </>
        ) : (<div className="replaysSpinner replaysSpinner--full"><CircularProgress /></div>)}
      </div>
    </div>
  )
}
export default ReplaysList;
