import { useEffect } from "react";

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

          <h3>Eligibility &amp; model version</h3>
          <p>
            Currently, model <strong>v1</strong> rates clean <strong>3v3 Big</strong> matches opened from the
            HBRA server or TheHax links. Matches that are too short, have AFK players, long pauses, frequent
            roster changes, very low ball activity, or repeated own goals are skipped. Combined halves
            (&ldquo;Connect 2 halves&rdquo;) are not rated.
          </p>

          <h3>Just for fun</h3>
          <p>
            Ratings are an experimental insight tool meant for fun and post-match discussion — not an official
            ranking. HaxBall does not verify nicknames or player identities, so stats reflect the performance
            under that name in that specific match only.
          </p>

          <button type='button' onClick={onClose}>Back</button>
        </div>
      </div>
    </div>
  );
}

export default RatingsInfo;
