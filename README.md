# Peak Fowler

A first-person arena shooter for the browser, You fight with an arm cannon and a movement form of your own, first against bots and later online. The desktop version comes first. Basic touch controls work, and get proper attention later.

So far there is a test room with two hunters, three arm weapon types and still targets.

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
| Fire, or attack in a form | Left button | Fire |
| Charge a pulse shot | Hold the right button, let go to fire | |
| Movement form | Shift or F | Form |
| Switch weapon | 1, 2, 3 or the wheel | Weapon |
| Jump, twice to go higher | Space | Jump |

## Layout

- `src/sim` holds the game rules. It never touches the browser or Three.js, so it can later run on a server. Weapon and hunter numbers are in `arsenal.ts`.
- `src/input` turns touch, mouse and keyboard into the same set of actions.
- `src/render` draws the game with Three.js.
