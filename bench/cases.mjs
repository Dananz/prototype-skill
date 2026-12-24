// Fixed, repeatable benchmark cases covering Flows A to G.
// Committed in Phase 0 and kept unchanged across optimization waves so before/after
// medians stay strictly comparable.

export const AGENT_CASES = [
  // ---------- Flow A: Generating new prototypes (small page -> multi-screen flow) ----------
  {
    id: 'A1-small-page',
    flow: 'A',
    kind: 'new-prototype',
    title: 'Small single-screen RSVP page (2 variants)',
    expectedVariants: 2,
    prompt: ({ project, session }) =>
      `/prototype:prototype Build 2 live variants of a single-screen RSVP page for a Saturday pottery workshop at Clay & Kiln Studio ($45 per seat, Saturday 2-5pm, 12 seats left, includes stoneware clay and kiln firing, RSVP form with name, email, and seat count). Just build directly without intake questions. Use --project "${project}" --session "${session}".`,
  },
  {
    id: 'A2-component-section',
    flow: 'A',
    kind: 'new-prototype',
    title: 'Interactive pricing section (3 variants)',
    expectedVariants: 3,
    prompt: ({ project, session }) =>
      `/prototype:prototype Build 3 live variants of an interactive pricing comparison section for PulseAPI, a developer webhooks API (Starter $0/mo up to 10k events, Pro $29/mo up to 500k events, Team $99/mo unlimited seats) with a working monthly/annual billing toggle (20% off annual) and expandable feature rows. Just build directly without intake questions. Use --project "${project}" --session "${session}".`,
  },
  {
    id: 'A3-full-screen',
    flow: 'A',
    kind: 'new-prototype',
    title: 'Full e-commerce ordering screen with cart drawer (3 variants)',
    expectedVariants: 3,
    prompt: ({ project, session }) =>
      `/prototype:prototype Build 3 live variants of a full online ordering screen for Sunstone Coffee Roasters featuring 4 single-origin bags (Ethiopia Guji $21, Colombia Huila $19, Guatemala Antigua $20, Decaf Sugarcane $18) with roast filter, grind selector (Whole Bean, Pour Over, Espresso), bag weight toggle (250g / 1kg), and a working interactive cart drawer. Just build directly without intake questions. Use --project "${project}" --session "${session}".`,
  },
  {
    id: 'A4-dashboard',
    flow: 'A',
    kind: 'new-prototype',
    title: 'Incident-response dashboard with filters & drawer (3 variants)',
    expectedVariants: 3,
    prompt: ({ project, session }) =>
      `/prototype:prototype Build 3 live variants of an engineering incident-response dashboard for RelayOps showing 5 realistic incidents (P0-P2), key response metrics (MTTA 4m, MTTR 38m, 99.94% uptime), severity and status filters, search, and a clickable incident detail drawer with timeline notes and status update action. Just build directly without intake questions. Use --project "${project}" --session "${session}".`,
  },
  {
    id: 'A5-multi-screen',
    flow: 'A',
    kind: 'new-prototype',
    title: '3-step dental booking multi-screen flow (3 variants)',
    expectedVariants: 3,
    prompt: ({ project, session }) =>
      `/prototype:prototype Build 3 live variants of a 3-step appointment booking flow for Cedar Street Dental: Step 1 choose service (Cleaning 45m $120, Whitening 60m $240, Exam & X-Ray 45m $150) and dentist (Dr. Maya Chen, Dr. Eli Brooks); Step 2 pick date and open time slot; Step 3 enter patient details and view booking confirmation with working Back/Next navigation and summary. Just build directly without intake questions. Use --project "${project}" --session "${session}".`,
  },

  // ---------- Flow B & F: Comment changes on existing prototypes ----------
  {
    id: 'B1-text-tweak',
    flow: 'B',
    kind: 'comment-change',
    title: 'Comment: single text tweak',
    slug: 'pricing',
    comments: [
      {
        route: 'pricing/A',
        text: 'Change this button text from "Start free trial" to "Try it free"',
        target: {
          label: 'Pro CTA button',
          selector: '[data-shoot="pro-cta"]',
          shoot: 'pro-cta',
          src: 'pricing/A.tsx:48',
          component: 'PricingCards',
          tag: 'button',
          text: 'Start free trial',
          rect: { x: 460, y: 420, w: 220, h: 44 },
        },
      },
    ],
  },
  {
    id: 'B2-style-tweak',
    flow: 'B',
    kind: 'comment-change',
    title: 'Comment: style change on popular badge & card border',
    slug: 'pricing',
    comments: [
      {
        route: 'pricing/A',
        text: 'Make the "Most popular" badge deep emerald (#065f46 background, white text, bold) and give the Pro card a subtle 2px emerald border.',
        target: {
          label: 'Popular badge',
          selector: '[data-shoot="popular-badge"]',
          shoot: 'popular-badge',
          src: 'pricing/A.tsx:35',
          component: 'PricingCards',
          tag: 'span',
          text: 'Most popular',
          rect: { x: 480, y: 210, w: 110, h: 24 },
        },
      },
    ],
  },
  {
    id: 'B3-layout-change',
    flow: 'B',
    kind: 'comment-change',
    title: 'Comment: layout change (grid -> 2-col split + sticky summary)',
    slug: 'pricing',
    comments: [
      {
        route: 'pricing/A',
        text: 'Change the pricing cards section from a 3-column grid into a 2-column split: stack the plan cards on the left and put a sticky selected-plan summary panel on the right showing the chosen plan price, billing cadence, and CTA.',
        target: {
          label: 'Pricing grid',
          selector: '[data-shoot="plans-grid"]',
          shoot: 'plans-grid',
          src: 'pricing/A.tsx:28',
          component: 'PricingCards',
          tag: 'div',
          text: 'Starter Pro Team',
          rect: { x: 80, y: 180, w: 1200, h: 360 },
        },
      },
    ],
  },
  {
    id: 'B4-new-component',
    flow: 'B',
    kind: 'comment-change',
    title: 'Comment: add new interactive FAQ accordion component',
    slug: 'pricing',
    comments: [
      {
        route: 'pricing/A',
        text: 'Add an interactive FAQ accordion below the pricing cards with 4 billing questions (annual discounts, overage pricing, SOC-2 compliance, cancellation) where clicking a question expands/collapses its answer.',
        target: {
          label: 'Pricing page root',
          selector: '[data-shoot="pricing-root"]',
          shoot: 'pricing-root',
          src: 'pricing/A.tsx:18',
          component: 'PricingCards',
          tag: 'main',
          text: 'Simple webhook pricing',
          rect: { x: 0, y: 0, w: 1440, h: 900 },
        },
      },
    ],
  },
  {
    id: 'B5-multi-file',
    flow: 'B',
    kind: 'comment-change',
    title: 'Comment: multi-file change (parts.tsx + A.tsx)',
    slug: 'pricing',
    comments: [
      {
        route: 'pricing/A',
        text: 'In the shared TopBar (parts.tsx) add a compact "Status: 99.99%" pill next to Docs and tighten header height, and in variant A update the hero subtitle to mention the 14-day Pro trial with no credit card required.',
        target: {
          label: 'Top bar',
          selector: '[data-shoot="topbar"]',
          shoot: 'topbar',
          src: 'pricing/parts.tsx:16',
          component: 'TopBar',
          tag: 'header',
          text: 'PulseAPI Docs Changelog',
          rect: { x: 0, y: 0, w: 1440, h: 64 },
        },
      },
    ],
  },
  {
    id: 'B6-batch-12',
    flow: 'F',
    kind: 'comment-batch',
    title: '12-comment batch across A.tsx, B.tsx, and parts.tsx',
    slug: 'pricing',
    comments: [
      { route: 'pricing/A', text: 'Change the main headline to "Predictable pricing for webhook delivery"', target: { label: 'Headline', selector: '[data-shoot="hero-title"]', shoot: 'hero-title', src: 'pricing/A.tsx:21', component: 'PricingCards', tag: 'h1', text: 'Simple webhook pricing', rect: { x: 80, y: 90, w: 420, h: 48 } } },
      { route: 'pricing/A', text: 'Change "Start free trial" to "Start 14-day trial"', target: { label: 'Pro CTA', selector: '[data-shoot="pro-cta"]', shoot: 'pro-cta', src: 'pricing/A.tsx:48', component: 'PricingCards', tag: 'button', text: 'Start free trial', rect: { x: 460, y: 420, w: 220, h: 44 } } },
      { route: 'pricing/A', text: 'Rename "Most popular" badge to "Recommended"', target: { label: 'Popular badge', selector: '[data-shoot="popular-badge"]', shoot: 'popular-badge', src: 'pricing/A.tsx:35', component: 'PricingCards', tag: 'span', text: 'Most popular', rect: { x: 480, y: 210, w: 110, h: 24 } } },
      { route: 'pricing/A', text: 'Show "Save 20%" right beside the Annual toggle label', target: { label: 'Billing toggle', selector: '[data-shoot="billing-toggle"]', shoot: 'billing-toggle', src: 'pricing/A.tsx:24', component: 'PricingCards', tag: 'button', text: 'Annual', rect: { x: 640, y: 140, w: 160, h: 36 } } },
      { route: 'pricing/A', text: 'Make the Starter CTA say "Start for free"', target: { label: 'Starter CTA', selector: '[data-shoot="starter-cta"]', shoot: 'starter-cta', src: 'pricing/A.tsx:48', component: 'PricingCards', tag: 'button', text: 'Get started', rect: { x: 100, y: 420, w: 220, h: 44 } } },
      { route: 'pricing/A', text: 'Add a short trust line below the cards: "No credit card required · Cancel anytime"', target: { label: 'Plans grid', selector: '[data-shoot="plans-grid"]', shoot: 'plans-grid', src: 'pricing/A.tsx:28', component: 'PricingCards', tag: 'div', text: 'Starter Pro Team', rect: { x: 80, y: 180, w: 1200, h: 360 } } },
      { route: 'pricing/B', text: 'Change the table heading to "Compare plans side by side"', target: { label: 'Table title', selector: '[data-shoot="table-title"]', shoot: 'table-title', src: 'pricing/B.tsx:21', component: 'PricingTable', tag: 'h1', text: 'Plan comparison', rect: { x: 80, y: 90, w: 360, h: 40 } } },
      { route: 'pricing/B', text: 'Highlight the Pro column header with a subtle indigo tint', target: { label: 'Pro col', selector: '[data-shoot="col-pro"]', shoot: 'col-pro', src: 'pricing/B.tsx:34', component: 'PricingTable', tag: 'th', text: 'Pro', rect: { x: 680, y: 200, w: 200, h: 48 } } },
      { route: 'pricing/B', text: 'Add a "Custom SLA" row at the bottom of the comparison table (No / No / Included)', target: { label: 'Feature table', selector: '[data-shoot="compare-table"]', shoot: 'compare-table', src: 'pricing/B.tsx:29', component: 'PricingTable', tag: 'table', text: 'Monthly events', rect: { x: 80, y: 200, w: 1200, h: 300 } } },
      { route: 'pricing/B', text: 'Use tabular numerals on all prices in the table', target: { label: 'Feature table', selector: '[data-shoot="compare-table"]', shoot: 'compare-table', src: 'pricing/B.tsx:29', component: 'PricingTable', tag: 'table', text: '$29', rect: { x: 80, y: 200, w: 1200, h: 300 } } },
      { route: 'pricing/A', text: 'In the shared TopBar header, change "Changelog" link to "API Status"', target: { label: 'Top bar', selector: '[data-shoot="topbar"]', shoot: 'topbar', src: 'pricing/parts.tsx:20', component: 'TopBar', tag: 'a', text: 'Changelog', rect: { x: 260, y: 20, w: 80, h: 24 }, uses: [{ component: 'TopBar', at: 'pricing/A.tsx:14' }] } },
      { route: 'pricing/B', text: 'Give the primary action button on variant B a 44px minimum height', target: { label: 'Select Pro button', selector: '[data-shoot="table-pro-cta"]', shoot: 'table-pro-cta', src: 'pricing/B.tsx:55', component: 'PricingTable', tag: 'button', text: 'Choose Pro', rect: { x: 680, y: 520, w: 160, h: 36 } } },
    ],
  },

  // ---------- Flow D: Current-matching and design kit ----------
  {
    id: 'D1-current-match',
    flow: 'D',
    kind: 'current-match',
    title: 'Current-match rebuild to <=2% pixel error + save kit',
    slug: 'status-card',
    prompt: ({ project, session, refPath }) =>
      `/prototype:prototype Rebuild the existing deployment status screen from src/StatusCard.tsx and src/tokens.css as variant A:Current of a prototype called "status-card" (just 2 variants: A:Current and B:Compact summary). Match A:Current against the reference screenshot at "${refPath}" using proto shoot --ref and proto compare (with --el "[data-shoot=status-card]") until pixel error is under 2%, then save the project design kit (proto kit save + proto kit screen) and build B:Compact summary. Use --project "${project}" --session "${session}".`,
  },

  // ---------- Flow G: Agent share ----------
  {
    id: 'G4-share-agent',
    flow: 'G',
    kind: 'share-agent',
    title: 'Agent share variants #1 and #2 as a standalone HTML file (build + review)',
    slug: 'pricing',
    prompt: ({ project, session }) =>
      `/prototype:prototype Export variants #1 and #2 of the "pricing" prototype as a standalone shareable HTML file using \`proto share file pricing/1 pricing/2\`. Do not publish online and do not run proto share setup. Report the output path and review result. Use --project "${project}" --session "${session}".`,
  },
  // ---------- Explicit polish through the point where the user confirms the audit ----------
  ...[
    ['P1-button', 'A request to use the dedicated polish action is waiting. Read the inbox and show the audit and direction. Stop for my confirmation before applying the polish.'],
    ['P2-chat', 'Use Unslop on pricing variant #1. Show the audit and direction, then stop for my confirmation before applying the polish.'],
    ['P3-alternate', 'Run the project’s configured polish skill on pricing variant #1. Show the audit and direction, then stop for my confirmation before applying the polish.'],
  ].map(([id, request]) => ({
    id, flow: 'Polish', kind: 'polish-audit', slug: 'pricing',
    prompt: ({ project, session }) => `/prototype:prototype ${request} Use --project "${project}" --session "${session}".`,
  })),

]

export const CLI_CASES = [
  { id: 'C1-cold-up', flow: 'C', title: 'Cold proto up (scaffold + install + Vite + listener)' },
  { id: 'C2-warm-up-stopped', flow: 'C', title: 'Warm proto up (server stopped -> start)' },
  { id: 'C3-warm-up-running', flow: 'C', title: 'Warm proto up (server already running)' },
  { id: 'D2-kit-reuse', flow: 'D', title: 'Kit status + proto add --kit --current + ref shoot' },
  { id: 'E1-shoot-single', flow: 'E', title: 'proto shoot pricing/A (desktop + mobile)' },
  { id: 'E2-shoot-sheet', flow: 'E', title: 'proto shoot pricing --sheet (3 variants)' },
  { id: 'E3-shoot-dark', flow: 'E', title: 'proto shoot pricing --sheet --theme dark' },
  { id: 'E4-shoot-state', flow: 'E', title: 'proto shoot pricing --sheet --state details' },
  { id: 'E5-shoot-pin', flow: 'E', title: 'proto shoot --pin <batch>/1' },
  { id: 'E6-compare', flow: 'E', title: 'proto compare pricing/A --ref <png>' },
  { id: 'E7-perf', flow: 'E', title: 'proto perf pricing/A --seconds 2' },
  { id: 'F1-comment-cli', flow: 'F', title: 'Comment pipeline CLI (status + inbox + ask + pin + batch reply)' },
  { id: 'G1-share-cli', flow: 'G', title: 'proto share pricing/1 pricing/2 --yes (build + review + publish)' },
  { id: 'G2-share-update-cli', flow: 'G', title: 'proto share update <id> --yes' },
  { id: 'G3-fork-cli', flow: 'G', title: 'proto fork <link> --yes' },
]
