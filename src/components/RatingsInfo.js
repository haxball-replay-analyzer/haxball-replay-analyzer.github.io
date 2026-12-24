import { useEffect } from "react";
import { PageClose } from "./Header";

function RatingsText() {
  return (
    <>
      <p>
        Match ratings estimate each player&apos;s impact on a <strong>1.0–10.0</strong> scale using a
        game-state model trained on real HaxBall replays. Every kick, touch, duel, and off-ball position
        is evaluated by how much it changed your team&apos;s chance of scoring versus conceding, scaled by
        time played so substitutes and full-match players are compared fairly. Around 6.0 represents a
        typical performance for a role; higher scores reflect stronger positive impact.
      </p>

      <h3>Five components</h3>
      <p>
        Click any player&apos;s rating in Game Stats to see how five parts of their match contributed
        relative to peers in the same role. Bars extend right in green when above role average (0) and
        left in red when below average:
      </p>
      <ul>
        <li><strong>Attack</strong> — building chances, creating space, progressive passes, and shots that raise scoring probability.</li>
        <li><strong>Defense</strong> — stopping dangerous attacks, clearing threats, and reducing opponent chances.</li>
        <li><strong>50/50 Duels</strong> — contested challenges where both teams fight for the ball.</li>
        <li><strong>Off-ball positioning</strong> — smart spacing, support lanes, and defensive cover when not touching the ball.</li>
        <li><strong>Errors</strong> — costly turnovers, missed clearances, or own goals. A higher bar means fewer costly mistakes than peers.</li>
      </ul>

      <h3>Automatic roles (GK, DEF, MID, ATT)</h3>
      <p>
        Each player&apos;s role is detected automatically from their movement and positioning on the pitch
        (with a percentage mix when someone plays a hybrid role). Players are judged against others in
        the same role — a goalkeeper is compared to other goalkeepers, and an attacker to other attackers.
      </p>

      <h3>Rating scale (1.0–10.0)</h3>
      <ul>
        <li><strong>8.0+</strong> — elite match-winning impact.</li>
        <li><strong>7.0–7.9</strong> — strong positive performance.</li>
        <li><strong>5.5–6.9</strong> — typical / average performance for the role.</li>
        <li><strong>4.0–5.4</strong> — below role average.</li>
        <li><strong>Below 4.0</strong> — tough match with high negative impact.</li>
      </ul>

      <h3>Supported profiles &amp; eligibility (model v1)</h3>
      <p>
        Model <strong>v1</strong> currently supports six profiles, each using its own dedicated model
        for replays opened from the HBRA server or TheHax links: <strong>3v3 Big</strong>,{' '}
        <strong>3v3 Futsal (EU)</strong>, <strong>3v3 Futsal (LatAm)</strong>,{' '}
        <strong>4v4 Futsal (EU)</strong>, <strong>4v4 Futsal (LatAm)</strong>, and{' '}
        <strong>5v5 Futsal (LatAm)</strong>. Matches on other maps or formats are not rated.
      </p>
      <p>To keep ratings fair, a match must pass eligibility thresholds:</p>
      <ul>
        <li><strong>Minimum length:</strong> at least 2 minutes of active match time.</li>
        <li><strong>Stable lineups:</strong> consistent 3v3 (Big or Futsal), 4v4 (Futsal), or 5v5 (Futsal LatAm) teams for at least 90% of active play, with at most 12 team changes.</li>
        <li><strong>Active play:</strong> no player AFK for 30 seconds or more, and at least 10 total kicks.</li>
        <li><strong>Pause limit:</strong> total pause time under 5 minutes.</li>
        <li><strong>Normal play:</strong> fewer than 3 own goals by a single player, fewer than 5 total own goals, and under 20 total goals.</li>
        <li><strong>Minimum player time:</strong> players with less than 30 seconds (&lt;0.5 min) of active play are not rated (brief substitute appearances are hidden).</li>
        <li><strong>Single halves only:</strong> combined halves (&ldquo;Connect 2 halves&rdquo;) are not rated.</li>
      </ul>

      <h3>Just for fun</h3>
      <p>
        Ratings are an experimental insight tool meant for fun and post-match discussion — not an official
        ranking. HaxBall does not verify nicknames or player identities, so stats reflect the performance
        under that name in that specific match only.
      </p>
    </>
  );
}

// Strona `#ratings` z menu.
export function RatingsPage() {
  return (
    <div className='v4-mode-page v4-api-page'>
      <div className='v4-api-inner'>
        <section className='v4-panel v4-text-page ratings-info'>
          <div className='v4-panel-head'>
            <h2 className='v4-panel-title'>How ratings work</h2>
            <PageClose />
          </div>
          <RatingsText />
        </section>
      </div>
    </div>
  );
}

// Okno nad Game Stats: gracz nie traci otwartych statystyk.
function RatingsInfo({ onClose }) {
  useEffect(() => {
    function onKeyDown(ev) {
      if (ev.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className='privacy-overlay' onClick={onClose} role='dialog' aria-modal='true' aria-labelledby='ratings-info-title'>
      <div className='dialog ratings-dialog' onClick={ev => ev.stopPropagation()}>
        <div className='privacy-info ratings-info'>
          <h2 id='ratings-info-title'>How ratings work</h2>
          <RatingsText />
          <button type='button' onClick={onClose}>Back</button>
        </div>
      </div>
    </div>
  );
}

export default RatingsInfo;
