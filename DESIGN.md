# PokerLounge design

Based on the "Baize Folio" style from [Stringers](https://github.com/komako-workshop/stringers) (MIT),
adapted for a live card game. The tokens live in `src/index.css`; use them, never raw colours.

## Idea

A card table. The page is always green felt. Things you read or fill in are sheets of white paper on it.
Bright colour belongs to objects (cards, chips, covers, portraits), not to controls.

## Tokens

| Use | Class |
|---|---|
| Page | `bg-ground felt-ground` |
| Sheet, dialog, menu, card | `paper` (sets its own ink, line and button colours) |
| Always white, both themes | `paper-always` (the seat whose turn it is) |
| Text | `text-ink`, `text-ink-2`, `text-ink-3` |
| Inputs, quiet buttons | `bg-well`, hover `bg-well-2` |
| Main button | `bg-key text-on-key` |
| Bets, wins, raise | `bg-chip text-chip-ink` |
| Meaning | `text-good`, `text-warn`, `text-bad`, `text-link`, `bg-danger` |

Because `.paper` redefines the tokens, the same class is right on felt and on paper. Night theme only
changes what `.paper` looks like.

## Rules

- `font-display` (regular weight serif) for names of screens and tables, titles and the pot. Everything else is the system sans.
- Buttons are capsules or circles. Sheets have 18px corners, inputs 12px.
- No shadows, gradients, glass or glow on surfaces. A sheet has no border.
- Covers and portraits come from `Cover.tsx`.
- On phones the table is a tall rounded rectangle with the seats on its rim: one or two at the top, the rest down both
  sides, the board across the full width in the middle. An opponent's cards are tucked in behind the name box and their
  bet has its own spot beside the cards (`src/lib/tableLayout.ts`).
- Nothing that arrives by itself (a request, a message, a notice) may move or resize the table. Put it in the top bar
  or let it float. A seat keeps its place when its cards come and go.
- Players at the table are spread evenly on every screen size; free seats only show to somebody who can sit. Seats glide
  to their new place when a player joins or leaves.
- On phones a name, a stack and the portrait never cover each other: text shrinks to fit (`FitText.tsx`) and long names
  start with initials (`shortName.ts`).
- The portrait never covers the name.
- On phones a player never moves because somebody else joins: every seat number has its fixed place.
- Compact, but nothing goes missing: on phones the table's name, stakes and hand number are on the felt; menu, leave,
  away, pause and end are in the top bar; chat, log and reactions are in the action bar, which has one height in every
  state, also while choosing a bet.
- Once every live hand is face up, each one shows its chance to win (`src/lib/equity.ts`) until the next hand, also next to the result; yellow marks the favourite. The number counts to its new value. Replays use the same badge in the same place, at every step.
- Things that move only change `transform` and `opacity`, and timers never draw the whole table again. A timer or a moving `left`/`top` makes phones stutter.
- A companion (`Companion.tsx`, one PNG sheet each in `src/assets/companions`) stands behind the name box, beside the cards. With face-up cards she takes the portrait's
  place, and grows for about 2 seconds at the result. Her mood comes only from what everyone can see (`shared/companion.ts`).
- A stack of 2 or 3 times the player's total buy-in (rebuys included) puts a yellow disc or star and an `x2` / `x3` badge with the
  companion. One with its own `-x2` / `-x3` sheet changes outfit; the others wear their winning face while waiting. It changes only with the result of a hand. Adding characters: `docs/companions.md`.
- Reactions show for about 2 seconds and never cover the viewer's own cards. Tap another player to throw one at them.
- A new chat message from someone else shows for 3 to 5 seconds in a bubble at their seat, two lines at most. It goes
  in the free space right next to the seat (`chatPlace`), so the action, bet, name, stack and cards stay visible.
  Messages from people without a seat show at the top of the screen. Each player can turn both off in the menu.

## Shared components (`src/components/ui`)

Build forms and dialogs from these; do not style an `<input>`, `<select>` or checkbox by hand.

| Need | Use |
|---|---|
| Text, number, password (with show button) | `TextField` |
| On/off | `Switch` |
| One of 2 to 5 short options | `Segmented` |
| One of a longer list | `Select` |
| Buttons | `Button` (`primary`, `quiet`, `chip`, `danger`; `lg`, `md`, `sm`), `IconButton`; `buttonClass` for `ConfirmButton` |
| Dialog, message in a form | `Dialog` (title and main button stay, the middle scrolls), `Notice` |

- Labels, buttons and status lines stay on one line in both languages. Shorten the words, do not wrap.
- An icon alone sits in the exact middle of its button.

## Changes for poker

- Fold, Call and Raise look different on purpose (quiet, black, yellow), to prevent mis-taps.
- Your turn: the action panel becomes paper with a yellow ring. Only your own turn may use `turn-glow`.
- Names and stacks at a seat stay in bold sans; a serif is hard to read at 12px.
- Nothing at the table may overlap, on any phone, with the browser's bars showing. Use `dvh`, never `vh`.
