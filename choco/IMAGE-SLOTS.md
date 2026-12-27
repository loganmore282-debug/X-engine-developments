# Choco pictures: every place the member app shows art

The owner replaces any of these from the admin panel, **Pictures** tab, for **one country at a time** (Uganda and Côte d'Ivoire each keep their own).
Nothing to deploy: an upload shows in the app on the next load; **Remove** brings the built-in picture back. This file is checked by
`test-choco-images.js` (every place in `art.js` must be listed here), so add a row here when you add a place there.

## How it works

- **Table of places**: `art.js` (key, label, where it shows, CSS size, recommended size, transparency, built-in file, longest side accepted). The admin tab, the server limits and this file all come from it.
- **Upload**: admin panel -> Pictures -> Upload (or Replace). The panel checks the type and size, shows progress, and only shrinks a picture that is larger than the longest side accepted (halving steps, high quality, never enlarged, WebP 92 or PNG for transparency). A picture that already fits is sent byte for byte. API: `POST /admin/art/:slot?region=ug|ci` with the raw file as the body (`image/png`, `image/jpeg`, `image/webp`), owner only, one country.
- **Checks on the server** (`art.js` `inspect`): file type by its first bytes (never by name), PNG / JPEG / WebP only (**no SVG**, it is a program; no GIF; no animated WebP), at most 6 MB, 16 px minimum, at most 6000 px and 36 megapixels, aspect at most 8:1, and not above the longest side of that place. Metadata is removed without touching the pixels: PNG text/time/EXIF chunks, JPEG EXIF/XMP/comments (the orientation tag is kept), WebP EXIF/XMP. Nothing is re-encoded on the server, so nothing can be blurred or re-compressed there.
- **Storage**: collection `banners`, one document per place and country (`art-<slot>`) plus a small index document (`art-index`). Older pictures (`choco-logo`, `choco-banner2` ... and the Banners tab ones) are moved into it the first time the country is read.
- **Serving**: `GET /public/art/<slot>.<ext>?region=<ug|ci>&v=<version>` (a separate file, not JSON). An exact version is cached for a year (`immutable`), any other version shows the current picture with `max-age=300, must-revalidate`; ETag and 304; `nosniff`; sandboxed CSP; usable from the app origin. A new upload has a new version, so it shows at once.
- **List for the app**: `GET /public/choco-images?region=` returns about a few hundred bytes: `art: { slot: { url, w, h, v } }` plus the older fields (`logo`, `authhero`, `banner2`, `banner3`, `checkinbanner`, `promo`, `home`) as addresses (never `data:`). The app keeps the last list per country in the browser, so a repeat visit paints the owner's pictures on the first frame.
- **Products** have their own picture in the Assets tab; it is served as `/public/product-image/<key>` (cached like the above). The `product1..6` places below are the defaults for products that have none.

## Sizes

Display size is in CSS pixels at the phone's width (390). Phones draw at 2 to 3 device pixels per CSS pixel, so the **recommended upload is 3 x the display size**: that is what stays sharp on a 3x phone, and the app sets the picture's width and height so the page never jumps. Smaller pictures still work (the panel warns below two thirds of the recommended size); larger ones are shrunk to the longest side shown in the last column.

| Place | Group | Where it shows | Display (CSS px) | Upload (px) | Aspect | Built-in picture | Longest side accepted |
|---|---|---|---|---|---|---|---|
| `logo` | Brand | Logo - Top bar (next to the name), sign-in pages, loading ring, centre button of the bottom bar, wheel hub, About page, App Download | 53 x 53 | 512 x 512 (transparent PNG/WebP) | 1.00:1 | `design/art/logo-mark.svg` | 1024 |
| `authhero` | Brand | Sign-in background - Band at the top of Log In, Sign Up and Forgot Password | 390 x 250 | 1170 x 750 | 1.56:1 | none (nothing shows until uploaded) | 2000 |
| `home` | Home | Home banner 1 - First slide of the Home carousel | 366 x 156 | 1098 x 468 | 2.35:1 | `design/art/hero-1.webp` | 2400 |
| `banner2` | Home | Home banner 2 - Second slide of the Home carousel | 366 x 156 | 1098 x 468 | 2.35:1 | `design/art/hero-2.webp` | 2400 |
| `banner3` | Home | Home banner 3 - Third slide of the Home carousel | 366 x 156 | 1098 x 468 | 2.35:1 | `design/art/hero-3.webp` | 2400 |
| `salaryweekly` | Home | Weekly Salary icon - Weekly Salary card on Home | 91 x 70 | 273 x 210 (transparent PNG/WebP) | 1.30:1 | `design/art/salary-weekly.webp` | 900 |
| `salarymonthly` | Home | Monthly Salary icon - Monthly Salary card on Home | 91 x 70 | 273 x 210 (transparent PNG/WebP) | 1.30:1 | `design/art/salary-monthly.webp` | 900 |
| `salaryannual` | Home | Annual Salary icon - Annual Salary card on Home | 91 x 70 | 273 x 210 (transparent PNG/WebP) | 1.30:1 | `design/art/salary-annual.webp` | 900 |
| `promo` | Home | Promo banner - Wide banner under the Salary cards on Home | 366 x 143 | 1098 x 429 | 2.56:1 | `design/art/promo-banner.webp` | 2400 |
| `checkinbanner` | Rewards | Daily Check-in banner - Top of the Daily Check-in page | 366 x 150 | 1098 x 450 | 2.44:1 | none (nothing shows until uploaded) | 2400 |
| `luckyhero` | Rewards | Lucky Draw picture - Top card of the Lucky Draw page | 100 x 90 | 300 x 270 (transparent PNG/WebP) | 1.11:1 | `design/art/lucky-hero.svg` | 900 |
| `giftcode` | Rewards | Gift Code picture - Top card of the Gift Code page | 104 x 104 | 312 x 312 (transparent PNG/WebP) | 1.00:1 | `design/art/spot-gift.webp` | 900 |
| `redeemtoken` | Rewards | Redeem Points: token item - Redeem Points items that give Lucky Draw tokens (when the item has no picture) | 76 x 76 | 240 x 240 (transparent PNG/WebP) | 1.00:1 | `design/art/empty-ticket.svg` | 900 |
| `redeemcash` | Rewards | Redeem Points: cash item - Redeem Points items that give cash (when the item has no picture) | 76 x 76 | 240 x 240 (transparent PNG/WebP) | 1.00:1 | `design/art/spot-wallet.svg` | 900 |
| `salarypageweekly` | Salary pages | Weekly Salary page picture - Top card of the Weekly Salary page | 104 x 104 | 312 x 312 (transparent PNG/WebP) | 1.00:1 | `design/art/salary-page-weekly.webp` | 900 |
| `salarypagemonthly` | Salary pages | Monthly Salary page picture - Top card of the Monthly Salary page | 104 x 104 | 312 x 312 (transparent PNG/WebP) | 1.00:1 | `design/art/salary-page-monthly.webp` | 900 |
| `salarypageannual` | Salary pages | Annual Salary page picture - Top card of the Annual Salary page | 104 x 104 | 312 x 312 (transparent PNG/WebP) | 1.00:1 | `design/art/salary-page-annual.webp` | 900 |
| `profilebanner` | Profile | Profile banner - Banner on the Profile page | 362 x 155 | 1086 x 465 | 2.34:1 | `design/art/profile-banner.webp` | 2400 |
| `announcement` | Profile | Announcement picture - Top of the announcement sheet | 390 x 128 | 1170 x 384 | 3.05:1 | `design/art/profile-banner.webp` | 2400 |
| `helpbanner` | Profile | Help Center banner - Top of the Help Center page | 366 x 140 | 1098 x 420 | 2.61:1 | none (nothing shows until uploaded) | 2400 |
| `appdownload` | Profile | App Download picture - Right side of the App Download card (replaces the phone drawing) | 132 x 200 | 396 x 600 (transparent PNG/WebP) | 0.66:1 | none (nothing shows until uploaded) | 1200 |
| `product1` | Shop | Product picture 1 (default) - Product 1 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-1.svg` | 1200 |
| `product2` | Shop | Product picture 2 (default) - Product 2 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-2.svg` | 1200 |
| `product3` | Shop | Product picture 3 (default) - Product 3 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-3.svg` | 1200 |
| `product4` | Shop | Product picture 4 (default) - Product 4 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-4.svg` | 1200 |
| `product5` | Shop | Product picture 5 (default) - Product 5 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-5.svg` | 1200 |
| `product6` | Shop | Product picture 6 (default) - Product 6 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-6.svg` | 1200 |
| `product7` | Shop | Product picture 7 (default) - Product 7 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-7.svg` | 1200 |
| `product8` | Shop | Product picture 8 (default) - Product 8 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-8.svg` | 1200 |
| `product9` | Shop | Product picture 9 (default) - Product 9 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-9.svg` | 1200 |
| `product10` | Shop | Product picture 10 (default) - Product 10 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-10.svg` | 1200 |
| `product11` | Shop | Product picture 11 (default) - Product 11 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-11.svg` | 1200 |
| `product12` | Shop | Product picture 12 (default) - Product 12 when the product has no picture of its own | 75 x 75 | 450 x 450 | 1.00:1 | `design/art/product-12.svg` | 1200 |
| `linkpreview` | Link preview | Link preview picture - The card shown when a link to the app is pasted into WhatsApp, Telegram, Facebook or X (the wide picture under the title and text) | 400 x 210 | 1200 x 630 | 1.90:1 | none (the logo's own card, else the shipped Choco card) | 2400 |
| `emptybox` | Empty states | Empty: box - Nothing here yet (shop, orders, errors) | 140 x 120 | 420 x 360 (transparent PNG/WebP) | 1.17:1 | `design/art/empty-box.webp` | 900 |
| `emptybell` | Empty states | Empty: bell - No notifications | 140 x 120 | 420 x 360 (transparent PNG/WebP) | 1.17:1 | `design/art/empty-bell.svg` | 900 |
| `emptyreceipt` | Empty states | Empty: receipt - No transactions or claims yet | 140 x 120 | 420 x 360 (transparent PNG/WebP) | 1.17:1 | `design/art/empty-receipt.svg` | 900 |
| `emptyteam` | Empty states | Empty: team - No team members yet | 140 x 120 | 420 x 360 (transparent PNG/WebP) | 1.17:1 | `design/art/empty-team.webp` | 900 |
| `emptyticket` | Empty states | Empty: ticket - Lucky Draw paused, no tokens | 140 x 120 | 420 x 360 (transparent PNG/WebP) | 1.17:1 | `design/art/empty-ticket.svg` | 900 |

## The logo: one upload replaces the built-in gold C everywhere

The gold C is a placeholder. **Pictures tab -> Logo (first card)**: upload the final logo once (a square PNG with a transparent background, at least 512 x 512 px is best). The panel keeps the picture as it is and draws these files from it in the browser, sends them with it, and the server checks each (PNG, exact size, size cap, metadata stripped):

| File (`/public/brand/<file>?region=&v=`) | Size | Used for |
|---|---|---|
| `icon-192.png`, `icon-512.png` | 192, 512 | installed-app icon (manifest), push-notification icon (`/public/app-icon-192.png` serves the same file) |
| `icon-maskable-512.png` | 512 | Android round / rounded icon: the logo sits in the middle 80% on a solid colour (the logo's corner colour, else white) |
| `apple-touch-icon.png` | 180 | iPhone / iPad home-screen icon (opaque) |
| `favicon.png` | 64 | browser tab icon |
| `og-image.png` | 1200 x 630 | link-preview picture (served; the preview crawlers still get the empty page, see below) |

- **Per country or shared**: with a country chosen, the logo is that country's; with **All countries** chosen, the logo is shared by every country that has none of its own. A country's own logo wins; removing it brings the shared one back; removing both brings the built-in C back. The Banners tab's old "Brand logo" card goes down the same path.
- **Where it shows**: member app sign-in, sign-up, forgot password, loading / splash screen, opening countdown, Home header, bottom-bar centre button, wheel hub, About, App Download; the admin panel's sign-in and header mark; the browser tab icon, the iPhone icon, the installed-app icon and the manifest (the service worker builds the icon list from `/public/brand-icons?region=`, per country); push notifications. The built-in C only shows when nothing is uploaded.
- **No redeploy**: the app's list (`/public/choco-images`) carries the logo address and `brand: { ready, v, shared }`; every address has the logo version in it, so a change is a new address everywhere (a year of caching for an exact version, five minutes and a recheck for an address without it). A new upload also makes the installed-app manifest new (`/manifest.json?region=&v=`).
- **Icons not yet made** (a logo changed through some other route): the icon addresses keep serving the shipped icons until the panel makes the set; the card says "Upload the logo again to make the icons". Icons are never mixed from two logos.
- **Not changed on purpose**: `no-preview.html` stays empty (the owner removed link previews: crawlers get the empty page), so `og-image.png` is ready but nothing links it. Putting `og:image` tags there is a one-line decision for the owner.

## Art that is not a replaceable picture (and why)

| Art | Where | Notes |
|---|---|---|
| App icon (home screen / install) | `icon-192.png`, `icon-512.png`, manifest | Admin -> Banners -> App icon (existing tool); installed apps keep the icon they were installed with. |
| Country flags | country picker, sign-in | Built-in vector files `art/flag-*.svg`. |
| Icons (menu, tabs, tiles) | everywhere | One vector sprite `design/icons.svg`: always sharp, recoloured by CSS. |
| QR codes | App Download, My Team | Generated in the browser from the real address (vector), styled like `design/art/qr-sample.svg`; not a picture. |
| Swirl background, wave lines | page backgrounds | Pure CSS gradients. |
| Redeem Points items | Redeem Points | Each item can carry its own picture (Rewards tab); `redeemtoken` / `redeemcash` above are the defaults. |
| VIP badges | VIP page | Drawn from the icon sprite, no picture file. |
| Wave payment logos | Côte d'Ivoire payment page | The provider's own marks; set in Wave payments. |
