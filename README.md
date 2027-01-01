# Poker Lounge

No-limit hold'em home games for friends: 2 to 10 seats, made for phones first. English and Vietnamese. Can be installed as an app from the browser.

## What it can do

**Accounts and lobby**
- Sign in with a username and password, change the password, photo avatars
- Table list with status, tables with a password
- Your own tables and hands, monthly report with who pays whom

**Joining and chips**
- Ask for a seat or a rebuy; the host accepts, changes the amount or rejects
- Rebuy when you are out of chips, never during a hand
- Players spread evenly around the table, however many there are

**Playing**
- Blinds and antes, side pots, turn timer with time bank
- Bet presets and slider, actions chosen before your turn
- Away and back, leave the seat, show one or both cards
- Rabbit hunt: one tap shows every card that was not dealt
- Next hand starts by itself; three game speeds

**All-in**
- Hands are turned over, the board comes street by street
- Win percentage for every player still in, counting to its new value
- A big blind that is all-in for less does not lower the price for the others

**For the host only**
- Start, pause and end the table; pause and end wait for the hand to finish
- Settings, stacks, stand a player up, remove a player, hand over the host role
- An ended table stays in the history

**Around the table**
- Companions beside the players; they light up when a stack reaches 2 or 3 times the buy-in
- Chat, hand log, emoji reactions; tap a player to throw one at them
- Hand replay that looks like the live table: step by step, previous and next hand, percentages
- Ledger sorted by profit and loss, night summary, invite link, people can watch

**Display**
- Chips or big blinds, four-colour deck, sound, dark mode, language

## Development

React 19, Tailwind 4 and Vite in `src/`; a Cloudflare Worker with Durable Objects in `worker/`; the game engine in `shared/`. Look and layout rules are in [DESIGN.md](DESIGN.md).

```sh
npm install
npm run dev        # local app; copy .dev.vars.example to .dev.vars first
npm test
npm run typecheck
```

With `.dev.vars` copied as it is, nothing touches the real Supabase and any name signs in. Each browser tab is its own player, so
open two or three tabs to play against yourself.

To add a companion, see [docs/companions.md](docs/companions.md).

Every push to `main` is tested, built and deployed by [GitHub Actions](.github/workflows/deploy.yml). It needs the repository secret `CLOUDFLARE_API_TOKEN`. Pull requests are tested and built, not deployed.

To deploy by hand, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` before the build. Without them nobody can sign in.

```sh
npm run build
npx wrangler deploy
```

### Saving games to Supabase

Games run and are stored in Cloudflare. To also copy every table, ledger and hand to Supabase, apply `supabase/migrations/`, deploy, then set the service key:

```sh
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
```

Without the key nothing is copied and admins cannot reset passwords. Failed saves are retried; an admin can see what is waiting at `GET /api/admin/supabase-copy`. `POST` to the same path copies older games. Chat, photos and the hand in progress stay in Cloudflare.
