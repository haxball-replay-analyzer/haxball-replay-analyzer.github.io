// B-14, B-39, decyzja 20 wariant 1 „Tips” (autonomicznie, sesja 4.0.0): panel „Did you know?”, 4 wskazówki
// w rzędzie (na telefonie 2×2), każda to mały schemat i jedno zdanie. Treść z decyzji 20.

const TIPS = [
  {
    key: 'goal',
    text: 'Click a goal in Game stats to watch it in the player.',
    icon: (
      <svg viewBox='0 0 64 40' aria-hidden='true'>
        <rect x='2' y='2' width='60' height='36' rx='3' className='v4-tip-pitch' />
        <rect x='56' y='13' width='6' height='14' className='v4-tip-line' />
        <circle cx='50' cy='20' r='4' className='v4-tip-ball' />
        <path d='M20 14l10 6-10 6z' className='v4-tip-accent' />
      </svg>
    )
  },
  {
    key: 'numbers',
    text: 'Click any number in the players table to see those kicks, passes or shots on the pitch.',
    icon: (
      <svg viewBox='0 0 64 40' aria-hidden='true'>
        <rect x='2' y='2' width='60' height='36' rx='3' className='v4-tip-pitch' />
        <path d='M12 30L28 14M28 14l-6 1M28 14l-1 6' className='v4-tip-arrow' />
        <path d='M34 28L52 12M52 12l-6 1M52 12l-1 6' className='v4-tip-arrow' />
      </svg>
    )
  },
  {
    key: 'camera',
    text: 'Click a player on the pitch to follow them with the camera. Click the ball to go back.',
    icon: (
      <svg viewBox='0 0 64 40' aria-hidden='true'>
        <rect x='2' y='2' width='60' height='36' rx='3' className='v4-tip-pitch' />
        <rect x='18' y='8' width='28' height='24' rx='2' className='v4-tip-frame' />
        <circle cx='32' cy='20' r='5' className='v4-tip-red' />
        <circle cx='50' cy='28' r='3' className='v4-tip-ball' />
      </svg>
    )
  },
  {
    key: 'png',
    text: 'Download any heatmap as a PNG at the full size of the map.',
    icon: (
      <svg viewBox='0 0 64 40' aria-hidden='true'>
        <rect x='2' y='2' width='60' height='36' rx='3' className='v4-tip-pitch' />
        <circle cx='22' cy='18' r='9' className='v4-tip-heat' />
        <circle cx='40' cy='24' r='6' className='v4-tip-heat' />
        <path d='M52 8v14M47 17l5 5 5-5' className='v4-tip-arrow' />
      </svg>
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
            {tip.icon}
            <span>{tip.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default AboutTips;
