// How the words under a picture stay on their card. Every card with a name and marks (the gallery's
// options, the classic overview's variants) takes its classes from here, so a mark added to one of them
// (a level, a pick) finds room in all of them. .github/card-text-checks.mjs measures the result.

/** The line of a name and its marks: what doesn't fit goes to the next line, it never pushes out. */
export const CARD_META = 'flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1'
/** The number and the name, one item of that line: the name alone gives way, with an ellipsis. */
export const CARD_NAME = 'flex min-w-0 max-w-full items-center gap-1.5'
/** A mark on that line: never squeezed by its neighbours, never wider than the card. */
export const CARD_MARK = 'inline-flex max-w-full shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium'
/** Running text (a take, a reason): a long link or path breaks instead of running out. */
export const CARD_WORDS = '[overflow-wrap:anywhere]'
