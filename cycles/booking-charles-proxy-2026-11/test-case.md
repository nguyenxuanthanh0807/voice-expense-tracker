# Test Case: Booking.com - Accommodation Search to Booking Details

## Cycle Information

| Field | Value |
|-------|-------|
| **Cycle Name** | Charles Proxy Testing - uTest Academy (4/6) |
| **Test URL** | https://www.booking.com/ |
| **Environment** | Windows 11 Home - Chrome (primary) |
| **Secondary** | Apple iPhone 15 - iOS 26.5 - Safari (mobile check) |
| **Charles Proxy** | Running, SSL proxying Host `*` / Port `443`, recording ON |
| **Date** | TBD |
| **Pre-condition** | Browser cache + cookies cleared, ad-blockers disabled, English (US) site, not signed in |

## Test Case Objective

Verify that a guest user can search for accommodation, refine the results, open a property,
select a room for the correct number of guests/nights, and reach the booking details page
with a price that matches the search results.

> ⚠️ **STOP at the booking details page. Do NOT click the final "Book now" / confirm button. No purchase, no payment method.**

## Steps and Expected Results

| # | Step | Expected Result |
|---|------|-----------------|
| 1 | Open https://www.booking.com/ and select an English (US) site | Homepage loads fully, search bar, dates, guests selector and currency are visible |
| 2 | Type "Da Nang" in the destination field and wait for the autocomplete list | Autocomplete suggests matching cities/hotels within a few seconds, no duplicate or unrelated entries |
| 3 | Select a check-in date 30 days ahead and a check-out date 3 nights later | Calendar shows the range, nights count = 3, check-out cannot be set earlier than check-in |
| 4 | Open the "Adults / Children / Rooms" selector and set 2 adults, 1 child (age 7), 1 room | Selector requires the child age, shows the correct summary, and closes without resetting values |
| 5 | Click "Search" | Results page loads, every property shows availability for 2 adults + 1 child, 3 nights, and the header keeps the same dates/occupancy |
| 6 | Apply the "Price" filter (e.g. under a set budget) and sort by "Price (lowest first)" | Only matching properties remain, order is ascending, and dates/occupancy are preserved |
| 7 | Apply "Star rating" = 4 stars and "Review score" = 8+ | Filters combine correctly, result count updates, no filter is silently dropped |
| 8 | Open the first result | Property page shows name, address, photos, amenities, House Rules and Fine Print; total price for 3 nights is consistent with the results list |
| 9 | Scroll to the room table and select the room matching the search | Room is selectable, occupancy allows 2 adults + 1 child, "Total price" reflects 3 nights and the same currency |
| 10 | Change the room quantity / number of rooms if offered and watch the "Total price" | Total price updates instantly and correctly, no reload needed, no stale value |
| 11 | Open the photo gallery and view a room photo | Gallery opens, high-resolution images of the selected room type load, navigation (next/prev/close) works |
| 12 | Click "Reserve" / "I'll reserve" | Booking details page opens, selected dates, occupancy and room are correct, and the displayed price matches step 9–10 |
| 13 | Verify the "Your price" breakdown on the booking details page | Price breakdown (nights × rate + taxes/fees) matches the total shown in search results and property page |
| 14 | Stop here — do not enter personal data and do not book | No booking is created, no payment method is requested |

## Charles Log Requirement for This Test Case

- [ ] Charles Proxy running with SSL proxying Host `*` / Port `443`
- [ ] Broom icon clicked right before step 1 (clean log)
- [ ] Recording ON for the whole flow
- [ ] Entries show decrypted icons (blue circle / lightning), **not** lock icons
- [ ] `www.booking.com` traffic visible in the session
- [ ] File > Save Session saved as `.chls` / `.chlz` after step 14

## Pass / Fail

| Field | Value |
|-------|-------|
| Result | ⬜ Pass ⬜ Fail |
| Failed step(s) | |
| Notes | |

## Additional Coverage Checklist (not part of the submitted test case)

### Account & Authentication
- [ ] Account creation with email
- [ ] Social login (Google / Facebook / Apple)
- [ ] Profile details update, preferences, security settings
- [ ] Profile picture upload
- [ ] Login / Logout
- [ ] Forgot password flow
- [ ] Two-factor authentication setup (code received + validated)

### Search & Discovery
- [ ] Autocomplete for city, specific hotel name, "Near me"
- [ ] Calendar multi-night selection, check-out < check-in blocked
- [ ] "I'm flexible" — weekend vs month price differences
- [ ] Adults/Children/Rooms selector asks for child ages
- [ ] Search results match selected criteria

### Filters & Sorting
- [ ] Price filter
- [ ] Star rating filter
- [ ] Review score filter
- [ ] All sorting options
- [ ] Original search parameters kept after filtering

### Property & Rooms
- [ ] House Rules / Fine Print / Amenities findable and readable
- [ ] Room quantity dropdown → Total Price instant update
- [ ] Photo gallery loads high-resolution room images
- [ ] Save / share features

### Flights / Extras (if available for our location)
- [ ] Round-trip / One-way / Multi-city switching
- [ ] Cabin class filters update price + airlines
- [ ] Hand luggage / checked bag labels
- [ ] Hotel + Flights combination
- [ ] Car rentals
- [ ] Attractions
- [ ] Airport taxis

### Booking & Map
- [ ] Personal details form reachable (do not submit)
- [ ] Payment method selection screen reachable (do not add a card)
- [ ] "Show on Map" — price pins load while panning/zooming
- [ ] Bookings and Trips page (only if a personal booking exists)

## Bug Hunting Checklist

- [ ] Website freeze / unresponsive page
- [ ] Flow blocked (cannot continue to next step)
- [ ] Room marked "Available" becomes "Sold Out" after clicking Reserve
- [ ] Price mismatch: search results vs property page vs booking details page
- [ ] Search criteria lost after filtering or navigating back

## Test Case Submission

| Field | Status |
|-------|--------|
| Test case completed | ⬜ |
| Test case submitted (Submit Results) | ⬜ |
| Approved | ⬜ |

---

## Notes

- **Do NOT complete any booking or purchase**
- **Do NOT add payment methods**
- **Do NOT report field validation issues**
- **Max 3 bug reports**
- Need 1 approved bug + 1 approved test case to pass

---

**Created:** 2026-11-23
**Last Updated:** 2026-11-23
