import type { Inbox } from '../shell'
import type { ViewSize } from '../view/sizes'

/** A box in CSS px. Display boxes are measured from the comment layer; a Target's rect from the variant root. */
/** `via`: the element is hidden (in a closed menu, tab or popup) and this is the box of what opens it. */
export type Box = { x: number; y: number; w: number; h: number; via?: boolean }

/**
 * What a comment is on, or tags. `selector` finds it again from the variant's mount (it holds
 * across hot reloads while the structure does); `rect` is where it was, in CSS px from the
 * variant root's top left, which is what the agent is told. A comment pinned with a long press
 * has a `point` too, in the same px: the spot itself, with the element under it for context. One
 * dragged out with the mouse has a `region`, in the same px: the box itself, and its element is the
 * smallest one around all of it (whose `rect` is still its own box, to find it again by).
 * `src` is where it is written, its file under src/protos and line (`today/parts.tsx:30`), and
 * `component` the component it is written in (both stamped by source.mjs). One picked in a device
 * view (view/) has its `view`: the layout it is on, which its rect is measured in. `uses` is the
 * chain of places the components around it are used, innermost first (`Menu` at `toolbar.tsx:183`,
 * then what that sits in), each with its list key when it is drawn in a loop and the short values
 * that use passes (`shoot="phase-menu"`), which tell apart uses written on one line (a helper that
 * draws several): which one of a shared component the comment is on. `whole` is a comment on the
 * variant as a whole: its element is the variant's root, which its rect is the box of.
 */
export type Use = { component: string; at: string; key?: string; props?: string }
/** `within` is the data-shoot of the nearest element around it that has one, when it has none of its
 * own: with `shoot`, what tells this element from another that later stands at the same place.
 * `route` is how to reach it when it is in something that opens (a menu, a popup, a tab's panel):
 * the `data-opened-by` of each such part around it, outermost first, each the selector of the
 * control that opens that part. */
/** label stays in saved data for compatibility; the UI uses numbered references, not element names. */
export type VariantRef = {
  proto: string; variant: string; label: string; name: string
  /** The prototype it is in. */
  title?: string
  /** Made from this one, beside it, or made from it, where the comment is being written. */
  near?: boolean
  picked?: boolean
  /** Its name alone could be several variants (Current): its chip names the prototype too. */
  ambiguous?: boolean
}
/** A whole prototype, tagged (dragged in from the project tree): every one of its `count` variants. */
export type ProtoRef = { proto: string; title: string; count: number }
export type CommentRef = { id: string; proto: string; variant: string; n: number; quote: string }
export type Source = { proto: string; variant: string; state?: string }
export type Target = { source?: Source; commentRef?: CommentRef; variantRef?: VariantRef; protoRef?: ProtoRef; label: string; selector: string; shoot?: string; src?: string; component?: string; tag: string; text: string; rect: Box; stage?: { w: number; h: number }; point?: { x: number; y: number }; region?: Box; view?: ViewSize; uses?: Use[]; within?: string; route?: string[]; whole?: true }

/** A comment's words: text, tags (an index into the comment's `tags`) and images (an index into its `shots`) between. */
export type Seg = string | { tag: number } | { img: number }
export const isTag = (s: Seg): s is { tag: number } => typeof s !== 'string' && 'tag' in s
export const isImg = (s: Seg): s is { img: number } => typeof s !== 'string' && 'img' in s
/**
 * A comment's picture: one of the design (the camera, marked up or not), or an image the user pasted or dropped (`pasted`). `region`: the crop of a dragged-out region, as it was taken. `tag`: the crop of a region dragged out to tag it, the index of that tag.
 * `inline`: a pasted or dropped image that sits in the words where it was put (a `{ img }` segment), with
 * its file's own facts: `name`, `bytes`, its size in px before it was scaled down (`w`, `h`), `type`
 * (PNG, JPEG) and `from` (pasted or dropped). `id` is its chip's, kept while it is written.
 */
export type Shot = { src: string; pasted?: boolean; region?: boolean; inline?: boolean; id?: string; name?: string; bytes?: number; w?: number; h?: number; type?: string; from?: 'paste' | 'drop'; tag?: number }
/**
 * `shots` are its pictures, at most MAX_SHOTS. `shot` and `pasted` are the one picture a draft saved
 * before a comment could have several; `shotsOf` reads either.
 */
export type Draft = { body: Seg[]; tags: Target[]; shots?: Shot[]; shot?: string; pasted?: boolean; ask?: AskMode }
/**
 * How the agent answers a comment on one element (the composer's choice): it decides (SKILL.md's
 * test: one value as options in place, structure or behavior as variants), options in place on the
 * element, or variants in a prototype nested under the variant.
 */
export type AskMode = 'agent' | 'options' | 'variants'
export const MAX_SHOTS = 6
export const shotsOf = (d: Pick<Draft, 'shots' | 'shot' | 'pasted'>): Shot[] =>
  d.shots ?? (d.shot ? [{ src: d.shot, ...(d.pasted ? { pasted: true } : {}) }] : [])
/**
 * A moment of the design's motion, in ms of its take (the motion dock, motion/), or a range of it
 * from `at` to `to`; `take` is how long the take is.
 */
export type Time = { at: number; to?: number; take: number }
/** An unfinished new comment, and the element (or the moment of the motion) it was started on. */
/** `proto` is the prototype it was started in; one saved before that was recorded has none and shows in any. */
export type Held = Draft & { target?: Target; time?: Time; proto?: string }

/**
 * A decision on a variant, made in the page: pick it (or take the pick back), more like it, build
 * it. It goes to Claude as a comment with this and no element; its body is the optional note. A
 * copy choice (copy.tsx) is one too, on the element of the line it changes.
 */
/** A tweak (the design's Tweaks controls) the user had changed from its default when the comment
 *  was written: its id and label, the value it had then, and its default (what the source draws). */
export type TweakNote = { id: string; label: string; value: string | boolean; was: string | boolean }

export type Action = 'pick' | 'unpick' | 'more' | 'closer' | 'bolder' | 'more-variants' | 'build' | 'copy' | 'try-it' | 'copy-options' | 'unslop' | 'sketch' | 'share-fix' | 'share-repair' | 'build-screen' | 'map-note' | 'add-link' | 'build-design' | 'option' | 'more-options' | 'to-prototype' | 'ask-options'

export type Quote = { author: string; text: string }
export type Item = Draft & {
  quote?: Quote
  id: string
  proto: string
  variant: string
  state?: string
  /** The pin's number, counted within its variant (0 for an action, which has no pin). A comment on the
   *  whole prototype has an empty `variant`, no target, and goes out on the route `<slug>`. */
  n: number
  /** What it is on; an action has none. */
  target?: Target
  polishLabel?: string
  action?: Action
  /** More variants: how many were asked for. The item has no variant (it is on the prototype). */
  count?: number
  /** The moment or range of the motion it is on, when it was written in the motion dock. */
  time?: Time
  /** The tweaks changed from their defaults on its variant when it was written: what the user saw. */
  tweaks?: TweakNote[]
  at: number
  /** Once sent: the batch, and its place in it (1-based, as `proto reply` counts). */
  sent?: { batch: string; i: number }
  /**
   * An answer to Claude's reply, a follow-up in a thread: `id` is the comment the thread started
   * with, whose pin, element and place it shares (it has no pin of its own), and `batch`/`i` the
   * sent comment whose reply it answers (the thread's last turn when it was written), which
   * `proto inbox` walks back to print what was said before it.
   */
  re?: { id: string; batch: string; i: number }
  /**
   * A viewer's comment from a share link, sent to Claude from the "From links" tray: the share, the
   * version the viewer saw, their GitHub login and display name, the link, and the host's comment id.
   * Only the server sets it (/__proto/share/send), from the host's own copy of the comment.
   */
  from?: From
}

/** Where a comment from a share link came from (app/share/viewer-text.mjs fromComment). */
export type From = { share: string; version: number; viewer: string; name?: string; verified: boolean; link: string; comment: string; title?: string }

/** A viewer comment as the host keeps it (the owner API), with what the tray adds on this Mac. */
export type LinkComment = {
  id: string
  share: { id: string; title: string; version: number }
  /** slug/LETTER, one of the share's variants. */
  variant: string
  /** The share version the viewer commented on. */
  version: number
  /** The viewer's words, plain text. Render as text only, never as HTML. */
  body: string
  photos?: number
  quote?: string
  tags?: NonNullable<LinkComment['target']>[]
  target: { label?: string; src?: string; component?: string; path?: string; x: number; y: number; view: { size: string; w: number; h: number } } | null
  status: 'new' | 'sent' | 'working' | 'done'
  owner_reply: string | null
  owner_reply_at: number | null
  /** A reply on the link: the id of the comment it answers (the first of its thread). */
  re?: string
  hidden: boolean
  deleted: boolean
  withdrawn: boolean
  done_in: number | null
  /** A Google account's login is a handle the host made (google--3): show its name. */
  author: { provider?: 'google'; gh_id: number | null; login: string; name: string | null; avatar: string | null }
  created_at: number
  updated_at: number
  /** Taken out of the tray by the owner, on this Mac only. */
  dismissed: boolean
  /** Made on an earlier version than the share has now ("On v2. It has changed since"). */
  changed: boolean
  /** Its variant is no longer in the session. */
  gone: boolean
}
/** /__proto/share/comments, and the `proto:shares` event: the tray. */
export type LinkTray = { comments: LinkComment[]; new: number; dismissed: number; checkedAt: number | null; error: string | null }

export type CState = 'draft' | 'sent' | 'seen' | 'done'
/**
 * Whether a sent comment can still be changed: the agent has not taken it, and it is the user's own
 * words on the design (a decision has already acted, a viewer's words are the viewer's, and one on
 * no element or moment has nothing for the composer to open on).
 */
export const editable = (i: Item, state: CState) => state === 'sent' && !!i.sent && !i.action && !i.from && !!(i.target || i.time)
export type Mode =
  | { kind: 'idle' }
  | { kind: 'pick' }
  /** trail: the elements a new comment was moved up from with Parent, nearest last, so it can step back down. */
  | { kind: 'compose'; target: Target; id?: string; trail?: Target[]; quote?: string }
  | { kind: 'tag'; target: Target; id?: string; trail?: Target[] }
  /** Writing on a moment or a range of the motion, in the dock; tagging: picking an element to tag. */
  | { kind: 'time'; time: Time; id?: string; tagging?: boolean }

/** Where the page is, when it is on a single variant that can be commented on; view: the device
 *  view's layout while one is on, where comments are written and their pins shown. */
/** What a short note says (a decision's, a reply's): its words, with chips where tags were written. */
export type Note = { body: Seg[]; tags: Target[]; shots?: Shot[] }
/** Whether a note says anything: words, a tag, or an attached image. */
export const noteSays = (n: Note) => n.body.some(s => typeof s !== 'string' || s.trim()) || !!n.shots?.length

export type Place = { proto: string; variant: string; state?: string; phone: boolean; title: string; compare?: true; view?: ViewSize }
/** A variant chosen in the tree, shown beside the others on the stage: a whole-variant comment goes to each one still on. */
export type Chosen = { route: string; proto: string; variant: string; state?: string; label: string; name: string }

export type State = {
  items: Item[]
  /** The exploration whose own page is open (no variant on screen, so no place): it takes comments as a whole. */
  card: { proto: string; title: string } | null
  held: Held | null
  /** Reply composers belong to the root thread, across row status and disclosure changes. */
  threadId?: string
  unreadThreads?: ReadonlySet<string>
  replies: Record<string, { note: Note; busy: boolean; error: string; quote?: Quote }>
  mode: Mode
  active: string | null
  /** Bumped to make a composer that can't take a click say so (it shakes). */
  nudge: number
  /** An element picked to be tagged, waiting for the open composer to take it. */
  pendingTag: Target | null
  place: Place | null
  /** The prototype the page is on (in one of its variants or its lobby): the list shows its comments only. Null in the session lobby, which shows all. */
  scope: string | null
  inbox?: Inbox
  /** The "From links" tray: viewers' comments on this session's share links (links.tsx). */
  links?: LinkTray
  /** The phone's list, in a sheet. */
  sheet: boolean
  /** The island (island.tsx) is open as the comments panel, on a wide screen. */
  island: boolean
  sending: boolean
  /** The whole-variant box has the focus: the variant is outlined edge to edge. */
  wholeFocus: boolean
  /** Set to put the focus in the whole-variant box (⇧C, a sidebar row's Comment on this); the box clears it once it has. */
  focusAsk: boolean
  /** Picking an element to tag in a comment box (its @ menu's Tag an element), not to comment on. */
  wholeTag: boolean
  /** A touch-inspected element is currently highlighted while picking (ready to confirm from the bar). */
  inspected: boolean
  /** The box that asked (tag-field.tsx): the pick, or its cancel, goes back to it. */
  tagOwner: string | null
  /** The element picked for it, waiting for the box to take it as a chip. */
  wholePicked: Target | null
  /** The variants chosen in the tree, side by side on the stage (two or more), else null. */
  chosen: Chosen[] | null
  /** Those of them left out of the next whole-variant comment, by route. */
  chosenOff: string[]
  /** Send as I add: each comment goes to Claude the moment it is added, so work starts while the next is written. */
  live: boolean
  error: string
}

/** Whether a comment (or the unfinished one, which may have no prototype) belongs to what the page is on. */
export const inScope = (scope: string | null, proto?: string) => scope === null || !proto || proto === scope

export const routeOf = (p: { proto: string; variant: string; state?: string }) => p.variant ? `${p.proto}/${p.variant}${p.state ? `/${p.state}` : ''}` : p.proto
