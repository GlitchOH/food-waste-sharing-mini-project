# Tests

These open the real site in a browser, as several people at once (donor, volunteers, recipient, admin, visitor), and check each step. They use a copy of Firebase that runs on your own computer, so no Firebase project or key is needed and no real data is touched.

You need Node 20 or newer and Java 21 or newer.

```
cd tests
npm install
npx playwright install chromium
npm test
```

The first run downloads the local Firebase. To run only some tests: `npm test -- rules scores`. To go faster on a strong computer, set `JOBS=4`.

| File | What it checks |
|---|---|
| `demo` | The site opened as a plain file with sample accounts |
| `flow` | A free pickup from sign-up to delivered; two volunteers accepting at the same moment |
| `rules` | What the database must refuse, verification, safety limits, suspension |
| `delivery` | Self pickup, free delivery, paid delivery, payment records |
| `sale` | Low-price food: who can sell, price limit, price changes, counted apart from donations |
| `chaos` | Eight people pressing random buttons at once; every record must still add up |
| `needs` | "Food needed": what donors see, and what stays private |
| `profiles` | Public profiles, reviews, what stays private |
| `scores` | Contribution score, badges, leaderboards, suspicious handovers |
| `extras` | WhatsApp sharing, ending soon alerts, posting again, records, deleting an account |
| `access` | Automatic accessibility check of every page, light and dark, on wide and phone screens |

Not covered: a real Firebase project, real phones, and how the site behaves with very many users. The emulator also does not check whether a query needs an index.
