# Peak Fowler

A first-person arena shooter for the browser, made to play well on phones. You fight with an arm cannon and a movement form of your own, first against bots and later online.

This is the first step: a test room for getting movement and aiming right.

## Run it

```sh
npm install
npm run dev
```

Open the address it prints. To try it on a phone, connect the phone to the same Wi-Fi and open the "Network" address.

`npm test` checks the game rules, and `npm run build` writes a static site to `dist`.

## Controls

| | Phone | Computer |
| --- | --- | --- |
| Move | Drag on the left half | W A S D |
| Aim | Drag on the right half, or on a button | Mouse |
| Fire | Hold Fire | Hold the left button |
| Jump | Tap Jump, twice to go higher | Space, twice to go higher |

## Layout

- `src/sim` holds the game rules. It never touches the browser or Three.js, so it can later run on a server.
- `src/input` turns touch, mouse and keyboard into the same set of actions.
- `src/render` draws the game with Three.js.
