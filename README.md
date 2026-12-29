# Baakki food share

Website where restaurants, hostels, halls and families give away extra food. It travels by free delivery, paid delivery (transport fee only) or self pickup. Restaurants, hotels, bakeries and caterers can also sell extra food at a low price, for pickup. Plain HTML, CSS and JavaScript, with Firebase for sign-in and data.

Open `public/index.html` to try it. While `public/config.js` is `null` it runs in demo mode with sample accounts, saved only in that browser.

## Go live
1. In the Firebase console create a project. Turn on Authentication > Email/Password, and create a Firestore database (production mode, asia-south1).
2. Firestore > Rules: replace everything with the contents of `firestore.rules`, then Publish. Do this before anyone uses the site.
3. Project settings > Your apps > Web: copy `firebaseConfig` into `public/config.js` in place of `null`.
4. Put the `public` folder online: `npx firebase-tools login`, then `npx firebase-tools deploy --only hosting --project YOUR_PROJECT_ID`. If you host it elsewhere, add that address under Authentication > Settings > Authorized domains.

5. Optional: write an email in `BAAKKI_CONTACT` in `public/config.js` to show it on the Help page. In `public/index.html` change `share.jpg` in the `og:image` line to the full address, like `https://YOUR_PROJECT_ID.web.app/share.jpg`, so the picture shows when the link is shared.

If you change `firestore.rules` later, publish the rules again.

## Make an admin
Create a normal account on the site. In Authentication > Users copy its User UID. In Firestore create collection `admins` with a document whose ID is that UID (any one field, such as `ok: true`). Reload the site.

## Food safety limits
No time limit is built in. An admin can set one for each kind of storage under Admin > Food safety limits, with the name of the authority who advised it.

## Low-price food
Only restaurants, hotels, bakeries and catering services can sell. The price is for the whole listing, at most ₹50 a serving (`MAX_PRICE` in `public/app.js`, and the same number in `firestore.rules`). ₹50 is this site's own choice, not an official figure. The buyer collects the food and pays the seller directly; the site handles no money. Sellers tick a box to say they have an FSSAI licence or registration, but the site does not check it. Free food is always listed first, and sales never count as donations, points, badges or ranking.

## Tips
With paid delivery the recipient can add a tip of up to ₹100 (`TIPS` in `public/app.js`, and the limit in `firestore.rules`). The rider sees it before accepting. The site only records it. It never changes scores.

## Food needed
A recipient can say how many servings they need, for 24 hours at most. Donors within 25 km see the amount, the area and a rounded distance, never a name. It is saved in `needs`, one per recipient.

## Contribution score
The full method is on the site under "How scores work". It is generated from `SCORE` and `BADGES` in `public/app.js`, so the page and the sums always match.
- Volunteers (100): free deliveries completed 40, servings 20, reliability 20, reviews 20. Paid deliveries never count.
- Donors (100): completed donations 30, servings 25, consistency over 8 weeks 15, accurate food information 15, reviews 15.
- The leaderboard ranks by servings in completed handovers.

Scores are not stored. Each completed handover writes one line to `activity`, and the rules allow that only together with the real step, once, after a second person confirms. Cloud Functions would need the paid plan, so the rules do this checking instead.

## Files
- `public/app.js` pages, forms, steps of a listing, score and badges
- `public/store-demo.js` demo storage, `public/store-firebase.js` live storage
- `firestore.rules` who can read and change what

Each listing can have one optional photo, and each profile one logo or photo. The browser shrinks them and saves them in Firestore, so Firebase Storage (paid plan) is not needed.

## Leaving and records
- Donors and delivery people can print their own profile as a contribution record. It says that it is not an official certificate.
- "Delete my account" removes the sign-in, profile, phone and address. Finished food records stay, with the names shown at the time. A suspended or admin account cannot delete itself.
- Impact > Download records saves a CSV file. Donors, recipients and delivery people get their own records, admins get all.
- Food that nobody has taken 30 minutes before the end gives an "ending soon" alert.

## Limits
- One listing goes to one person. "Share it as" on the form posts the food as several equal packs, so several people can take it. Packs posted together count as one donation in the score.
- Alerts show while the site is open. There are no phone notifications.
- Payments happen between people. The site only records them.
- Two people who work together with two accounts can still confirm false handovers. Admin > Contribution check lists unusual ones, and an admin can leave them out.
- The leaderboard reads up to 3,000 records per visit, and Firebase's free plan has a daily read limit. Watch the Usage page if many people visit.

## Tests
See `tests/README.md`. They run against a local copy of Firebase, never the real project.
