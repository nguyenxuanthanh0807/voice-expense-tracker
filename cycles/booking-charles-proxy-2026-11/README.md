# Booking.com + Charles Proxy Testing - uTest Academy Cycle #4

## Overview

| Field | Value |
|-------|-------|
| **Cycle Name** | Charles Proxy Testing (cycle 4/6) |
| **Platform** | uTest Academy |
| **Test URL** | https://www.booking.com/ |
| **Date** | November 2026 |
| **Assigned Environments** | Windows 11 Home - Chrome / Firefox / Edge · Apple iPhone 15 - iOS 26.5, MobiFone - Chrome / Edge / Firefox / Safari |
| **Log format** | Charles Proxy `.chls` / `.chlz` (NOT device log) |

## Cycle Requirements

To pass this cycle:
- ✅ 1 approved bug report
- ✅ 1 approved test case

> You cannot sign up for the next Academy cycle until this one is passed.
> Pass grade is assigned 12–24 hours after requirements are met and work is approved.

## What's New in This Cycle

- **Collecting Charles Proxy logs** — every bug report must include a decrypted `.chls` / `.chlz` session
- Bug must be **visible to a regular user** on the website (errors only in the Charles log are NOT reportable)
- SSL proxying: Host `*`, Port `443` — all HTTPS traffic decrypted

## Focus Areas (in scope)

1. **Account Creation & Onboarding** — email + social login (Google/Facebook/Apple), profile management, security settings, login/logout, forgot password, profile picture upload, 2FA setup
2. **Website Navigation & UI** — all primary menu items, submenus, links lead to correct pages
3. **Accommodation Search & Discovery**
   - Autocomplete: city names, hotel names, "Near me"
   - Calendar: multi-night selection, checkout earlier than check-in must be prevented
   - "I'm flexible" — price differences across weekends/months
   - Adults/Children/Rooms selector — must ask child ages to price correctly
   - Search results must match selected criteria
4. **Filtering & Sorting** — Price, Star Rating, Review Score; all filters/sorts; search parameters must not be lost
5. **Accommodation Details & Room Selection**
   - House Rules / Fine Print / Amenities readable and findable
   - Room-count dropdown → "Total Price" updates instantly
   - Photo gallery loads high-resolution images of the selected room type
   - Save & share features
6. **Flights** — Round-trip / One-way / Multi-city; Economy / Premium Economy / Business / First Class filters update price + airlines; hand luggage & checked bag labels
7. **Hotel + Flights / Car Rentals / Attractions / Airport Taxis** — only if available in our location; search, filters, booking flow
8. **Booking** — full flow until the final step (**do NOT book anything, no reimbursement**); personal details + payment method selection screens
9. **Bookings and Trips** — retrieve existing trips (only if a personal booking exists)
10. **Map Interaction** — "Show on Map" price pins load correctly while panning/zooming

## High-Value Bug Targets

- Website **freezes** or **blocks** the end user
- Room shown as **"Available"** in search results becomes **"Sold Out"** after clicking Reserve
- **Price mismatch** between search results and the final payment page
- Anything that prevents completing an essential flow

## Out of Scope

- Customer Service online chat
- Partner / external websites (restaurant reservations, Modern Slavery Statement, Human Rights Statement)
- Field validation issues (see `Field_validation.png` in the cycle)
- Accessibility, Usability, Security issues
- Landscape-mode issues on mobile, desktop view on mobile browser, browser window resize issues
- Internet Explorer
- Emulators / simulators
- Issues not reproducible more than twice
- Errors that appear only in Charles logs and are not visible to a regular user

## Do NOT

- ❌ Complete any order / make any purchase
- ❌ Add debit/credit cards or any payment method to the account
- ❌ Use third-party apps (Google Translate, translators) — work will be rejected
- ❌ Test in a language you do not understand / use translation tools
- ❌ Report more than 3 bugs in this cycle
- ❌ Report field validation / accessibility / usability / security issues
- ❌ Use "tester" / "test" / "qa" in names, comments, or report content

## Do

- ✅ Clear browser cache + cookies before testing
- ✅ Disable ad-blockers / script blockers
- ✅ Set Charles SSL proxying: Host `*`, Port `443`
- ✅ Attach 3 files per bug: highlighted screenshot (.jpg/.png) + screen recording (.mp4, no background noise) + Charles log (.chls/.chlz)
- ✅ Blur PII in all 3 attachments (email, name, phone, address, photo)
- ✅ Respond to TTL within 48 hours
- ✅ Be honest about the tools used

## Title Format

| Platform | Format | Example |
|----------|--------|---------|
| PC | `Operating System - Area - Issue Description` | `Windows 11 - Search - Calendar resets after selecting dates` |
| Mobile | `Device Name - Area - Issue Description` | `iPhone 15 - Filters - Price filter resets after back` |

Hard limit: **≤ 50 characters**.

## Workspace Files

| File | Purpose |
|------|---------|
| `test-case.md` | Test case to complete and submit (Submit Results) |
| `charles-setup.md` | Charles Proxy setup + log capture checklist for Windows 11 and iPhone 15 |
| `bug-report-template.md` | Template to copy into `bug-XX-<name>/report.md` (max 3 bugs) |

## Bugs Found

| # | Title | Type | Priority | Status |
|---|-------|------|----------|--------|
| — | _chưa có_ | — | — | — |

## Test Case

- **Status:** Not started
- **Location:** `test-case.md`

## Timeline

| Date | Activity |
|------|----------|
| 2026-11-23 | Cycle joined, workspace created, Charles setup checklist prepared |
| TBD | Accept invitation + claim slot with device |
| TBD | Complete and submit test case |
| TBD | Collect Charles logs + submit bug reports |
| TBD | Respond to TTL / receive pass grade |

## Resources

- **Skill:** `../../skills/utest-bug-reporting/SKILL.md`
- **Charles / proxy guide:** `../../Academy/guide-web-debugging-proxy.md`
- **Charles cycle notes:** `../../Academy/04-charles-proxy-testing.md`
- **uTest Academy:** https://www.utest.com/academy/

---

**Created:** 2026-11-23
**Last Updated:** 2026-11-23
