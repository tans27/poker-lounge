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

## Changes for poker

- Fold, Call and Raise look different on purpose (quiet, black, yellow), to prevent mis-taps.
- Your turn: the action panel becomes paper with a yellow ring. Only your own turn may use `turn-glow`.
- Names and stacks at a seat stay in bold sans; a serif is hard to read at 12px.
- Nothing at the table may overlap, on any phone, with the browser's bars showing. Use `dvh`, never `vh`.
