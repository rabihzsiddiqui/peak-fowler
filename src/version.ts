/**
 * The game's version, shown in the menu. It goes up with every update that players get, once per update,
 * by the largest change in it:
 * - 10.41 to 11.00 for a large update, such as an arena's overall design, a character or a weapon.
 * - 10.41 to 10.50 for a refinement that players will notice.
 * - 10.41 to 10.42 for a small one.
 *
 * With no tenths left, as at 10.91, a refinement also goes up by one hundredth. After 10.99 comes 11.00.
 * Add a line to CHANGELOG.md each time.
 */
export const VERSION = '14.95';
