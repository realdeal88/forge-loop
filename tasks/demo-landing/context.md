# Project canon — Forge landing hero

> This file is the supervisor's standard. The builder is judged against *this*, not a generic
> notion of "nice." Edit this file to change what the loop considers done.

## What we're building

The hero section of the marketing site for **Forge** — a developer tool that lets engineering
teams ship features autonomously (an agent builds, an independent agent reviews, looping until
it passes). One static `index.html` (+ its own CSS, JS only if needed). No build step; opens
directly in a browser.

## Who it's for

Senior engineers and engineering leaders at fast-moving software companies. They have seen a
thousand landing pages and can smell a template in half a second. They trust concrete claims
and clean craft; they distrust hype and decoration.

## The bar — what "premium" concretely means here

Linear / Vercel / Stripe tier. Specifically:

- **Restrained dark palette** — a near-black base with *one* confident accent used sparingly
  for the primary action and nothing else. Depth from layered values and subtle borders, not
  from a loud gradient.
- **A real type scale** — a large, confident headline (clamp into the 48–72px range on
  desktop), a calm subhead at a comfortable line length (~50–70 chars), consistent steps. The
  headline carries the page.
- **Deliberate composition** — generous whitespace, intentional alignment. A considered
  left-aligned or asymmetric layout reads more premium than lazy dead-center stacking.
- **One obviously-primary CTA** — high contrast, solid accent fill, unmistakably the focal
  action; any secondary action is visually quieter (ghost/text).
- **Real product copy** — specific, confident, engineer-to-engineer. It names what Forge does
  and why it matters. No filler, no lorem.
- **Credible social proof** — a "trusted by" line, recognizable-feeling wordmarks, or a
  concrete stat. It should feel earned, not like placeholder logos.

## Anti-slop — these are failures, not preferences

The page must not look AI-generated or templated. Concretely **ban**:

- Emoji in headings or as feature bullets.
- A single purple→blue (or teal→pink) gradient doing all the visual work.
- Drop shadows on everything; glows on everything.
- Everything centered because it was the path of least resistance.
- Hollow copy: "Empower your workflow", "Unlock your potential", "The future of X", "Seamlessly".
- Logo soup that's obviously filler; fake testimonials with stock avatars.
- Cramped, default system-font look with no type hierarchy.

## Voice

Confident, concrete, engineer-to-engineer. Specific over grand. Say what it does and the
result, not how revolutionary it is.

## Hard constraints (non-negotiable)

- Single static page, no build step, opens directly.
- Fully responsive; **no horizontal scroll at 390px**.
- **Zero console errors.**
- Scope is the hero only: headline, subhead, primary CTA (+ optional secondary), tasteful
  visual treatment, and a social-proof signal. Don't build a full page.

## Done

A senior product designer would ship this hero as-is for a funded startup. It looks like a
real company's site, not a template — and nothing on it betrays that it was generated.
