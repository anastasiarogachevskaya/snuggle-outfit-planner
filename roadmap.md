# Layerly roadmap

## Done

- [x] Expand the blog for tablet and desktop with illustrated editorial preview cards
- [x] Local-first iPhone setup: baby details, location, wardrobe, and local profile
- [x] Polish local baby profile fields and add a confirmed local-profile reset
- [x] Google sign-in: re-enable the screen when the in-app browser is dismissed (iOS)
- [x] Auth email webhook builds lazily; LOVABLE_API_KEY resolves at runtime (webhook now returns 401 on unsigned test, not a crash)
- [x] Apple + Google providers confirmed enabled in Cloud auth

## Open

- [x] Administrator outfit feedback inbox and AI grouping into reviewable fixes; signed-in save, live AI review, saved results, resolution and phone layout verified

- [x] US: °F synced to account, US dates on blog, AAP sources, 30–60°F guides, US privacy note

- [x] US adaptation: country-neutral App Store link, familiar clothing wording, and 1°F room-temperature steps
- [x] Update baby-layering guide with cold-weather examples, Celsius/Fahrenheit, verified safety sources, and browser checks
- [x] Make temperature preference readable and include it in iPhone and web profile setup
- [x] Clarify clothing warmth and examples in setup, Profile wardrobe, and Layer up
- [x] Balance the two-column wardrobe setup cards and move longer guidance below the grid

- [x] T09 Outfits use only owned and available clothes (phone-kept, signed-in, checker, bottoms comparison, assistant)
- [x] T09A Availability controls follow the rollout switch; tips say "marked outgrown/temporarily unavailable" for set-aside items
- [x] T10 Shared outing context (movement, activity, ground, transport) carried through every recommendation path; outfits unchanged
- [x] T11 Shared clothing-needs model (roles, body coverage, separate transport) with exact compatibility adapters; outfits unchanged
- [x] T12 Toddler everyday tops follow clothing style and easy toilet access (gated)
- [x] T13 Thermal underlayers alongside everyday and outer bottoms (gated)
- [x] T13A Bottoms comparison follows the same wool-leggings eligibility as outfit selection
- [x] T14 Footwear selection for walking, active and mixed outdoor outings (gated)
- [x] T14A Owned footwear with unconfirmed or not-waterproof protection stays owned while its waterproofing gap stays visible
- [x] T15 Wearable rain protection (rain overall or jacket + rain pants) for toddler walking, active and mixed outings (gated)
- [x] T15A No rain shell stacked over warm outerwear (winter overall, jacket, rain / snow pants) while compatibility is unassessed; added shell warmth is unknown, not zero
- [x] T16 Walking clothing never lightened by a stroller/carrier offset on stated walking/active/mixed toddler outings; riding extras kept separate
- [x] T17 Toddler outing controls on Today (movement, transport incl. none, activity, ground); footwear, rain layers and open protection shown separately
- [x] T17A Availability edits verified through Wardrobe Details (phone + desktop); walk answers now kept for the session when leaving Today
- [x] T18 Duration presets and custom whole minutes, session retention, copy correction, tests and phone/desktop verification
- [x] T19 Exact full-outing forecast intervals, explicit coverage/gaps, Today + assistant integration; deterministic phone/desktop checks and full suites pass
- [x] T20 Departure outfit, later weather changes and take-along packing on the gated toddler outdoor path; shared Today/assistant results; 646 enabled tests pass, off/preview legacy suites pass, and deterministic phone/desktop checks pass
- [x] T21 Indoor toddler outfits respect clothing style, toilet access and explicit nappy use; complete owned outfits, availability, one-pieces and phone/desktop preference flows verified
- [x] T22 Toddler sleep outfits respect saved pajama shape and confirmed foot coverage; existing TOG rules, sleep sacks, eligibility and untick/re-add preservation verified on phone/desktop
- [x] T23 Toddler outfit results separate Wear now, available Take along items, Later change instructions and Still open limitations; 677 enabled tests, legacy suites and 22 phone/desktop browser scenarios pass
- [x] T24 Toddler Check my outfit and Layer up preserve clothing roles, one-piece coverage, footwear, rain protection and uncertainty; 687 enabled tests and 10 phone/desktop browser checks pass
- [x] T27 Toddler age choices (12–23, 24–35 months), old "1+ years" profiles asked for a closer age group, child wording, dismissible wardrobe-review prompt and not-covered notice (all gated); phone/desktop checks with the switch on and off
- [x] T27A Enabled trial label 6–11 months (stored choice unchanged); legacy age stays unknown until resolved, including wardrobe entry links; 52 focused tests, 766 enabled / 707 preview with 59 expected skips, and enabled/disabled phone preview checks
- [ ] Walking/riding policy (not scheduled): whether a mixed outing's walking outfit is warm enough for sitting in an exposed stroller, or too warm when carried
- [ ] Rain policy (not scheduled): validated shell-warmth handling and whether any shell may safely layer over warm outerwear; checker and Layer up controls are now covered
- [ ] Rain policy (not scheduled): whether snowy ground needs waterproof legs, and whether a warm jacket or winter overall may be added just for rain
- [ ] Footwear policy (not scheduled): when footwear must be insulated; checker and Layer up footwear selection are now covered
- [ ] Footwear policy (not scheduled): when footwear must be insulated, and whether stated-waterproof shoes should beat unconfirmed rain boots
- [ ] Thermal activation (not scheduled): needs explicit "thermals needed" rules, validated thermal warmth values (current 0 is a placeholder), and Layer up thermal controls with end-to-end checks
- [ ] Sleep policy (not scheduled): whether footless or unknown-coverage pajamas need socks beyond the existing cold-room-without-a-suitable-sack rule; no new threshold added
- [ ] T26 feedback context (not scheduled): actual worn and packed clothing remain unknown; Layer up selections are not saved with ratings; assistant-created ratings contain only situation and temperatures
- [ ] T27 wording remainder (not scheduled): the infant Layer up checker, page titles/descriptions and account-deletion text still say "baby"
- [x] T28 Readiness review: phone-kept flows 24/24 at phone and desktop, suites 707/59 skip (off, preview) and 766 (public), typecheck, production build and 6 e2e specs pass; production and live site keep toddler support off. Report in Files (T28-readiness.md). Verdict: not ready for T29
- [ ] T28 blocker: live signed-in checks (signup + profile transfer, Profile, Wardrobe Details, setup, Today, assistant, sign-in email) — needs a dedicated test account; skipped by the owner's choice
- [x] T28A Footwear warmth shown as not assessed on every toddler walking result (any ground, beside the footwear row, in Still open and in the assistant's result); selection order no longer reads as a warmth choice
- [ ] Footwear policy (unresolved after T28A): no rule picks footwear by temperature — walking shoes still list ahead of owned winter boots on dry/unknown ground at any temperature; stated insulation is repeated but never used; Layer up footwear picker shows the limitation only in its general limitations list
- [ ] T28 blocker: toddler walking results still say "for a baby" and "check baby's neck or chest"
- [ ] T28 blocker: snow — protection for legs/body neither assessed nor shown as open
- [ ] T28 follow-ups: rain with ground "Not sure" picks walking shoes over rain boots (tip only); stale "Unassessed warmth" for an unavailable rain suit; infant age labels share endpoints; web trial sample wardrobe has no shoes or rain gear

## Open (needs the user)

- [ ] Real-iPhone TestFlight walkthrough of Continue with Apple / Continue with Google
- [ ] Confirm Apple native client ID `online.layerly.app` in Cloud → Users → Auth settings → Apple
- [ ] Create an **iOS** OAuth client in Google Cloud Console (bundle ID `online.layerly.app`)
      and replace the two `REPLACE_WITH_*` placeholders in
      `ios-app/capacitor.config.ts` + the reversed-client-ID URL scheme in
      `ios-app/ios/App/App/Info.plist`, then `bun run prepare:ios`
