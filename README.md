# Peak Fowler

A first-person arena game for the browser, set in a fantasy world. You cast spells with your bare hand, each with its own gesture, and turn into an animal to move in ways a hunter can't. You fight bots for now, with online play to come later.

The desktop version comes first. Basic touch controls work, and get proper attention later.

## Run it

```sh
npm install
npm run dev
```

Open the address it prints. To try it on a phone, connect the phone to the same Wi-Fi and open the "Network" address.

`npm test` checks the game rules, and `npm run build` writes a static site to `dist`.

## Controls

| | Computer | Phone |
| --- | --- | --- |
| Move | W A S D | Drag on the left half |
| Aim | Mouse | Drag on the right half, or on a button |
| Cast, or attack as an animal | Left button | Cast |
| Charge Bolt | Hold the right button, let go to cast | |
| Animal form | Shift or F | Form |
| Switch spell | 1, 2, 3 or the wheel | Spell |
| Jump, twice to go higher | Space | Jump |

## Layout

- `src/sim` holds the rules, the arena and the bots. It never touches the browser or Three.js, so it can later run on a server.
    - `arsenal.ts` has every spell and hunter number, for easy tuning.
    - `room.ts` has the arena layouts. Bots work out their own routes from them.
- `src/input` turns touch, mouse and keyboard into the same set of actions.
- `src/render` draws the game with Three.js. The hand gestures are in `arm.ts`.
