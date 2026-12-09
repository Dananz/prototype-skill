# Prototype design QA

Use this with any selected design guide.

## The seven-question design check

Verify from screenshots (`proto shoot <slug> --sheet`, plus single shots for small details) and fix every **no**:
1. Is the signature visible at first glance on both desktop and phone?
2. Is the hero a thesis, and is the primary action obvious in a glance?
3. Does typography carry personality (clear display/body contrast, no all-caps eyebrows or highlighted single-word gimmicks, body <80 ch)?
4. Is the accent rare, with each color serving one clear role?
5. Which stock design default is it closest to, and where is its one real risk?
6. What is the one unnecessary accessory to remove?
7. Floor met: clean at 360 px (no overflow/clipping), visible focus, reduced motion, WCAG AA contrast, no script fallback?

## The critic pass

Once all directions are built and shot (`proto shoot <slug> --sheet`), review every direction with fresh eyes (via one fresh subagent on the session model if supported, else a dedicated self-review pass):
- Score each direction 1–10 on **distinctive** (memorable vs generic template) and **right for the subject**.
- Name the **top 3 concrete fixes per direction** (specific element + exact change, e.g. "price is focal point; headline at 64 px competes—drop to 40 px"), flag any safe/duplicate direction, any UX friction, and any stock design default.
- Any direction <7 on distinctive gets a bolder structural/visual risk, not minor polish. Apply the concrete fixes in Round 1, re-shoot `--sheet`, then complete Round 2 polish and final `--sheet`.
