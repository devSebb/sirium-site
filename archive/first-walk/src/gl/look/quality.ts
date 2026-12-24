const asked = new URLSearchParams(location.search).get('look');

/** `?look=off` shows the page as it was before the look test: the trading room as a sketch, no film finish. */
export const LOOK_TEST = asked !== 'off';
/** `?look=all` carries the film finish through the whole walk, not only the trading room. */
export const FINISH_EVERYWHERE = asked === 'all';
