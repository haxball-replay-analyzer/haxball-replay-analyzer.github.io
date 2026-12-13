// B-14, B-39, decyzja 20 (wariant 1 „Tips”, oprawa G1): 4 kluczowe funkcje HBRA 4.0.0 z natywnymi
// elementami naszego interfejsu zamiast obcych ilustracji SVG.

const TIPS = [
  {
    key: 'clip',
    title: 'Clip & .hbr2 trimmer',
    text: 'Record a GIF or video with the camera on any player, or cut any moment into a small standalone .hbr2 file.',
    preview: (
      <>
        <span className='v4-ui-pill v4-ui-pill-accent'>Clip</span>
        <span className='v4-ui-pill'>±5 s</span>
        <span className='v4-ui-pill'>GIF</span>
        <span className='v4-ui-pill'>.hbr2</span>
      </>
    )
  },
  {
    key: 'stats',
    title: 'Game stats & Match card',
    text: 'Click a goal to watch it in the player, click any number to map kicks, passes, shots or saves, or export a Match card PNG.',
    preview: (
      <>
        <span className='v4-ui-goal'>▶ 2:1</span>
        <span className='v4-ui-pill'>xG 1.42</span>
        <span className='v4-ui-pill'>Match card PNG</span>
      </>
    )
  },
  {
    key: 'camera',
    title: 'Camera, shortcuts & links',
    text: 'Click a player to follow them, Shift+click to pin the camera, step frame by frame in pause, or share a moment with ?t=1:30&follow=Nick.',
    preview: (
      <>
        <kbd className='v4-ui-kbd'>Space</kbd>
        <kbd className='v4-ui-kbd'>←</kbd>
        <kbd className='v4-ui-kbd'>→</kbd>
        <kbd className='v4-ui-kbd'>,</kbd>
        <kbd className='v4-ui-kbd'>.</kbd>
        <span className='v4-ui-pill'>?t=1:30</span>
      </>
    )
  },
  {
    key: 'ratings',
    title: 'AI ratings & Racing mode',
    text: '3v3 Big and Futsal (EU/LatAm) matches get 1.0–10.0 ratings with roles, while race replays auto-detect laps, live order and track records.',
    preview: (
      <>
        <span className='v4-ui-rate'>★ 8.9</span>
        <span className='v4-ui-role'>MID</span>
        <span className='v4-ui-race'>P1 · 0:37.2</span>
      </>
    )
  }
];

function AboutTips() {
  return (
    <section className='v4-panel v4-tips' aria-labelledby='v4-tips-title'>
      <h2 id='v4-tips-title' className='v4-panel-title'>Did you know?</h2>
      <ul className='v4-tips-list'>
        {TIPS.map(tip => (
          <li key={tip.key} className='v4-tip'>
            <div className='v4-tip-preview' aria-hidden='true'>{tip.preview}</div>
            <h3>{tip.title}</h3>
            <p className='v4-muted'>{tip.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default AboutTips;
