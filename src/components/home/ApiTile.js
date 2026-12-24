// Prawa kolumna u góry strony głównej: bot Discord (B-55, decyzja 60) i API (B-14, B-16, decyzja 19).

// Application ID z portalu Discorda (jawne). Pusty tekst chowa na stronie linki do bota i przycisk dodania.
const DISCORD_APP_ID = '1582478626002043102';

// Przycisk z tym adresem jest tylko na podstronie bota (DiscordPage.js); reszta strony prowadzi do `#discord`.
// Te same uprawnienia co w bocie (hbra-server, bot/client.js): View Channels, Send Messages, Embed Links, Attach Files.
export const DISCORD_INVITE_URL = DISCORD_APP_ID &&
  `https://discord.com/oauth2/authorize?client_id=${DISCORD_APP_ID}&scope=bot+applications.commands&permissions=52224&integration_type=0`;

// Ikony: Tabler Icons (brand-discord, braces), MIT, Copyright (c) 2020-2026 Paweł Kuna.
function TileIcon({ children }) {
  return (
    <span className='v4-tile-icon' aria-hidden='true'>
      <svg width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
        {children}
      </svg>
    </span>
  );
}

function ApiTile({ onOpen, onOpenDiscord }) {
  return (
    <div className='v4-tiles'>
      {DISCORD_INVITE_URL && (
        <section className='v4-panel v4-tile' aria-labelledby='v4-discord-title'>
          <TileIcon>
            <path d='M8 12a1 1 0 1 0 2 0a1 1 0 0 0 -2 0' />
            <path d='M14 12a1 1 0 1 0 2 0a1 1 0 0 0 -2 0' />
            <path d='M15.5 17c0 1 1.5 3 2 3c1.5 0 2.833 -1.667 3.5 -3c.667 -1.667 .5 -5.833 -1.5 -11.5c-1.457 -1.015 -3 -1.34 -4.5 -1.5l-.972 1.923a11.913 11.913 0 0 0 -4.053 0l-.975 -1.923c-1.5 .16 -3.043 .485 -4.5 1.5c-2 5.667 -2.167 9.833 -1.5 11.5c.667 1.333 2 3 3.5 3c.5 0 2 -2 2 -3' />
            <path d='M7 16.5c3.5 1 6.5 1 10 0' />
          </TileIcon>
          <h2 id='v4-discord-title'>Discord bot</h2>
          <p className='v4-muted'>Type /analyze with a .hbr2 file: score, goals, player stats and ratings right in the channel.</p>
          <button type='button' className='v4-btn v4-btn-primary' onClick={onOpenDiscord}>See the bot</button>
        </section>
      )}
      <section className='v4-panel v4-tile' aria-labelledby='v4-api-title'>
        <TileIcon>
          <path d='M7 4a2 2 0 0 0 -2 2v3a2 3 0 0 1 -2 3a2 3 0 0 1 2 3v3a2 2 0 0 0 2 2' />
          <path d='M17 4a2 2 0 0 1 2 2v3a2 3 0 0 0 2 3a2 3 0 0 0 -2 3v3a2 2 0 0 1 -2 2' />
        </TileIcon>
        <h2 id='v4-api-title'>Match stats API</h2>
        <p className='v4-muted'>Send a .hbr2 file and get its Game Stats as JSON. For leagues, bots and community sites.</p>
        <button type='button' className='v4-btn v4-btn-primary' onClick={onOpen}>View the API</button>
      </section>
    </div>
  );
}

export default ApiTile;
