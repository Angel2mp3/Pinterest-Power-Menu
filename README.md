<div align="center">

<img src="https://upload.wikimedia.org/wikipedia/commons/0/08/Pinterest-logo.png" width="60" alt="Pinterest Logo" />

# Pinterest Power Menu

**An all-in-one userscript that makes Pinterest actually good.**

[![Version](https://img.shields.io/badge/Version-v2.1.0-red?style=flat-square)](https://github.com/Angel2mp3/Pinterest-Power-Menu)
[![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)
[![Installs](https://img.shields.io/endpoint?url=https%3A%2F%2Fuserscript-install-tracker.vercel.app%2Fapi%2Fbadge%3Frepo%3DPinterestPowerMenu&style=flat-square)](https://github.com/Angel2mp3/Pinterest-Power-Menu)
[![FMHY](https://img.shields.io/badge/Featured%20on-FMHY-purple?style=flat-square)](https://fmhy.net/social-media-tools#social-media-tools)

<br/>

### ⬇️ One-Click Install

> Requires a userscript manager like [Violentmonkey](https://violentmonkey.github.io/get-it/) or [Tampermonkey](https://www.tampermonkey.net/) for Chrome, Edge, Firefox, or Safari.

> This script has declutter tools, but it is not a full ad blocker. For the best results, use it with [uBlock Origin](https://github.com/gorhill/uBlock).

[![Install Pinterest Power Menu](https://img.shields.io/badge/%E2%AC%87%EF%B8%8F%20Install%20Script-Pinterest%20Power%20Menu-E60023?style=for-the-badge&logoColor=white)](https://userscript-install-tracker.vercel.app/install/PinterestPowerMenu.user.js)

*Click the button above, then confirm the install in your userscript manager.*

</div>

---

## 📌 Overview

Pinterest Power Menu adds the Pinterest features that should have been there already. It improves image quality, fixes downloads, adds one-click image and video downloading, supports reverse image search, translates visible text, fixes awkward media sizing, filters AI-generated content, and gives you toggles to hide the Pinterest clutter you do not want.

Most features work on the mobile Pinterest website too. A few are desktop-only, like the right-click image menu and custom logo controls, because they depend on desktop layout or mouse behavior.

## ✨ Features
#### Most of these features are supported for the mobile website version!

### ⭐ Feature Highlights

- Separate Original Quality toggles for Closeup and Grid
- Download Fixer with cleaner filenames and detected file types
- Board downloader with incremental "Download New", ZIP archives, failure reporting, pin metadata export, and optional backup notifications/auto-start
- Downloaded-pin tracking with grey-out or hide options
- Quick Download button for images and videos in pin closeups
- Desktop pin-card hover Download button for feed, search, discovery, and related pins
- Focused carousel downloads for the currently visible slide
- Reverse image search menu for the current closeup image
- Auto-translate titles, descriptions, and comments on visible pins
- GIF hover play and optional auto-play for visible GIFs
- Stop grid video autoplay to save data and CPU (the opened pin still plays)
- Loop closeup videos so they auto-replay instead of showing "Watch again"
- Optional video-pin removal
- Declutter tools for sponsored, shopping, product, support, and suggestion modules
- **Hide AI Content** — filter AI-generated pins with Conservative / Balanced / Aggressive detection tiers and custom keywords
- **Less AI in Search** — apply Pinterest's own Less AI filter to search results automatically
- **Hide AI Insights** — hide Pinterest's AI-written summaries on pin pages
- **Hide by Keywords** — block pins whose title or auto-label matches a word list you define
- **Hide Comments by Keywords** — collapse individual comments that contain phrases you define, before you read them
- **Hide by Pin ID** — hide specific pins by their numeric Pinterest IDs
- **Hide Already-Seen Pins** — automatically hide pins you have already opened
- Custom Pinterest logo replacement on desktop
- Per-button custom nav images on desktop
- Custom solid background theme (Beta)
- **Media Brightness** — dim images, GIFs, and videos with any background theme
- Hide controls for action buttons, comments, reactions, share sheets, search suggestions, composer tools, and proactive outreach popups
- **Statistics** — optional all-time counters for ads blocked, AI content blocked, images/videos downloaded, and comments translated
- **Backup & Restore** — export/import settings, hidden pin IDs, and board download history
- **Convert WebP to PNG** — optional re-encoding of WebP downloads as PNG
- Lightweight update notice with a permanent opt-out

---

## ⚙️ Settings Panel

Click the gear button in the bottom-right corner of Pinterest to open Pinterest Power Menu settings.

The settings are organized into groups that match the menu:

- **Essentials** — Original Quality toggles and Download Fixer
- **Declutter** — main declutter toggle and extra declutter options
- **Hide UI Elements** — Navigation & Actions, Comments & More
- **Downloads** — filename strategies, Board Downloader, tracking, and backup options
- **Media & Appearance** — GIF/video playback and visual customization
- **Content Filtering** — AI, keyword, comment, and pin-ID filters
- **Tools** — Image Context Menu and Reverse Image Search Button
- **Translate** — automatic translation options
- **Statistics** — lifetime counters
- **Other (Backup, Restore & Debug)** — export/import settings, hidden pin IDs, board download history, and debug logging

Most settings apply immediately without a page reload. Settings are saved through your userscript manager with `GM_setValue` / `GM_getValue`.

The script also includes a small "What's new" popup for major version highlights. It appears once per script version unless you choose **Never show me updates**.

---

## ⭐ Essentials

Essentials contains the core power features: image quality and the download fixer.

### 🖼️ Original Quality

Pinterest often loads scaled-down thumbnails. Original Quality rewrites Pinterest image URLs to request the original file when possible, with a high-resolution fallback when the original is unavailable.

The menu offers two toggles:

- **Original Quality (Closeup)** — full-res for the opened pin only. This is the setting to use when **Original Quality (Grid)** is off.
- **Original Quality (Grid)** — full-res images everywhere, including related pins on closeup pages. This can cause lag on slower devices, so it is off by default.

Both toggles apply immediately. When Grid is enabled, the Closeup toggle is automatically covered by Grid and shown as disabled.

### 🛠️ Download Fixer

Pinterest's built-in downloads can save compressed or badly named files. Download Fixer grabs the best available file URL, checks the real file format, and saves it with a cleaner name.

---

## 🧹 Declutter

Declutter contains the main declutter toggle and the extra declutter options.

### Declutter

The Declutter toggle is enabled by default. It removes or collapses noisy Pinterest modules without leaving huge empty gaps where possible.

It can clean up:

- Sponsored pins
- Shoppable pins
- Product cards and product-price pins
- Shop-by banners
- Quiz posts
- "Explore featured boards" promos
- "Still shopping?" prompts
- Ad-blocker modals
- Download upsell popovers
- Explore tab notification badges
- Removed or unavailable pins
- Shop Similar sections
- Shop the Look modules and product carousels
- Curated spotlight carousels on search pages

### Declutter Options

| Toggle | Default | What it does |
|---|---:|---|
| Hide Shop The Look Modules | Off | Collapses Shop the Look shopping modules and product carousels |
| Hide Search Support Advisory | Off | Collapses Pinterest's search support advisory cards when Declutter is also on |
| Hide Shop Posts | Off | Collapses pins linked to known shop domains such as Amazon, Etsy, eBay, TeePublic, Redbubble, and AliExpress when Declutter is also on |
| Hide "See More Like This" Popup | Off | Collapses the proactive outreach flyout that appears over pins asking "See more like this?" |

---

## 🙈 Hide UI Elements

The Hide UI Elements group lets you remove smaller Pinterest controls independently. It is split into two compact sub-menus so the list stays manageable:

### Navigation & Actions

| Toggle | What it hides |
|---|---|
| Hide Visit Site | "Visit site" and external-link buttons |
| Hide Updates Bell | The notifications/updates bell in the navigation |
| Hide Messages Button | The Messages/chat button in the navigation |
| Hide Share Button | Closeup Share/Send buttons, mobile share sheet contents, provider buttons, and copy-link share controls |
| Hide React Button | The full React heart slot in closeup action rows |
| Hide Reaction Count | Only the numeric reaction count |
| Hide Upload Image Button | The Lens upload image button in Pinterest search (desktop only) |
| Hide Search Image Button | The Search image visual-search overlay button |
| Hide Search Suggestions | One-bar related search suggestion chips and mobile "Ideas you might love" suggestion cards |
| Hide View Larger Button | The View larger/media viewer overlay button |
| Hide More Options Button | Closeup More actions/ellipsis buttons |
| Hide Reverse Image Search Button | The custom Reverse Image Search button |

### Comments & More

| Toggle | What it hides |
|---|---|
| Hide Comment Button | Only the Comments button in closeup action rows |
| Hide Comment Section | Comment sections and comment input areas |
| Hide Comment Emoji Button | The emoji picker in the comment composer |
| Hide Comment Sticker Button | The sticker picker in the comment composer |
| Hide Comment Photo Button | The photo picker in the comment composer |

The hide rules target known Pinterest areas so they do not wipe out unrelated mobile layouts.

---

## 💾 Downloads

### 💾 Download Filename

Choose how single-pin downloads are named:

| Option | Filename |
|---|---|
| Pin name | `My Pin Title` |
| Pin code | `Pin-<id>` |
| Pin name + code | `Title - Pin-<id>` |
| Random number | random numeric name |

### 📥 Board Downloader

Board Downloader adds a download action to board pages. It scrolls the current board, finds pins, skips the "More Ideas" section, and downloads original-quality images when available. If an original is unavailable, it automatically falls back to the next-best size so you still get the largest version Pinterest allows.

The board download menu gives several choices:

- **Download All** — save each pin as a separate file.
- **Download All as ZIP** — collect all pins into a single `.zip` archive named after the board.
- **Download New** — only pins not saved before (requires tracking).
- **Download New as ZIP** — same as above, bundled into a ZIP.
- **Export JSON / CSV** — export pin metadata (pin ID, title, type, closeup URL, and optional columns) instead of downloading media.

You can filter a board by date range or section before downloading or exporting. If you open a board section, the downloader selects that section automatically. Selecting a single section fetches only its pins.

### 📊 Track Downloaded Pins

Enable **Track Downloaded Pins** so the script remembers which pins you have already saved from each board. This unlocks:

- **Download New** / **Download New as ZIP**
- **Grey Out Downloaded Pins** — dim saved pins so you can still see them
- **Hide Downloaded Pins** — collapse already-saved pins entirely

### 🔔 Board Backup Notifications

When tracking is enabled, you can also enable:

- **Notify When Board Has New Pins** — a toast appears when you open a board that has pins not yet in your backup history.
- **Auto-Start Board Backup (Beta)** — automatically downloads those new pins as a ZIP shortly after you land on the board.
- **Backup Notification Cooldown** — choose to be alerted once per session or once per day for each board.

When a board download finishes, the completion popup shows how many pins were saved, failed, or skipped. If any failed, a **Show failed pins** list gives the Pinterest ID, title, and reason for each one, and a **Copy list** button copies them to your clipboard.

### 🔄 Convert WebP to PNG

Enable **Convert WebP to PNG** to re-encode WebP image downloads as PNG before saving. This is useful for tools or workflows that prefer PNG files, or when Pinterest serves the original image as WebP.

### ⬇️ Quick Download Button

Quick Download adds a Pinterest-style **Download** button to pin closeups. It downloads images and videos with one click, using the actual Pinterest video file when video data is available. It grabs video pins through the same Download button when Pinterest exposes the video data.

On a carousel pin it downloads the currently visible carousel image and does not advance carousel slides while saving. The desktop pin-card Download button is also independent of Share, so hiding Share does not remove quick card downloads.

---

## ▶️ Media & Appearance

### 🎞️ GIF Hover Play

GIF Hover Play keeps GIF pins still until you hover them. Only one hover GIF plays at a time.

### ▶️ Auto-Play Visible GIFs

Auto-Play Visible GIFs plays GIFs while they are visible and pauses them when they leave the viewport.

### ⏸️ Stop Grid Video Autoplay

Pinterest plays grid videos automatically while they are on screen. Turn this on to keep them still until you open the pin. It uses Pinterest's own autoplay switch, so the grid video players are never created and no video data is downloaded for them; the opened pin's video still plays. While scrolling a video-heavy search this saved about 15 MB of video per 12 seconds on desktop and 44 MB on mobile. Takes effect after a reload.

### 🔁 Loop Closeup Videos

Auto-replays closeup videos instead of showing Pinterest's "Watch again" prompt every time a video ends.

### 🎬 Remove Videos

Remove Videos collapses video pins from feeds while leaving GIFs alone. It looks for real Pinterest video sources instead of treating every animated-looking pin as a video.

### 🎨 Customize

Under **Media & Appearance → Customize**, the Background Theme and Media Brightness controls also work on the mobile website. Custom logo and button images are desktop-only.

#### Custom Pinterest Logo (desktop only)

Replace Pinterest's home logo with your own image URL.

Controls:

- Logo image URL
- Logo size
- Circular crop toggle

By default, custom logos render as a circular `32px` image with `object-fit: cover`, which keeps square images closer to Pinterest's normal round logo button. Non-circle mode uses contained square rendering.

#### Button Images (desktop only)

Replace each main navigation button with your own image. This is hidden on mobile because it can be laggy or unreliable on touch devices.

#### Background Theme (Beta)

Recolor Pinterest with one solid color: it sets Pinterest's own color tokens, so pages, menus and pop-ups all follow it with no extra work while scrolling. The theme is **off by default**. Choose a preset or enter your own hex color. Mid-tone colors (like Rose) give lower contrast for secondary text than very dark or very light ones. Pinterest also has its own dark mode (Settings → Display settings → Theme), which you can use instead.

#### Media Brightness

Open **Media & Appearance → Customize → Background Theme** and set **Media Brightness** from 20% to 100%. It dims images, GIFs, and videos immediately with Pinterest's default or dark theme or a custom background. Return the slider to 100% to turn dimming off.

---

## 🤖 Content Filtering

The Content Filtering group controls which pins and comments are hidden.

### Hide AI Content

The Hide AI Content toggle filters AI-generated pins from feeds. Detection is heuristic — the script inspects pin titles, alt text, descriptions, and Pinterest's own AI disclosure labels rather than analyzing image pixels.

| Tier | What it matches |
|---|---|
| Conservative | Pinterest's own AI labels and explicit `#aigenerated` / "ai generated" text |
| Balanced | Conservative + common tool names (Midjourney, DALL-E, Stable Diffusion, "ai art") |
| Aggressive | Balanced + loose "ai" tokens and prompt-like phrasing |

A **custom keywords** field lets you add comma-separated words that augment the selected tier. Any pin whose title or auto-label contains one of your keywords is also hidden.

### Less AI in Search

Enable this setting to apply Pinterest's own **Less AI** filter on search pages. If you turn Pinterest's filter off manually, your choice is respected for that search. This setting is off by default.

### Hide AI Insights

Enable this setting to hide the AI-written **AI Insights** summary on pin pages. It is off by default.

### Hide by Keywords

Hide by Keywords lets you block pins by words in their title or auto-generated alt label. Enter a comma-separated list in the keyword field — any pin whose title or aria-label contains a match is hidden from feeds and search.

This filter runs on the same observer as Hide AI Content, so both can be active at once without extra overhead.

### Hide Comments by Keywords

Hide Comments by Keywords collapses individual comments that contain phrases you define. Enter a comma-separated list of phrases; the script checks both the original comment text and any auto-translated text, and hides the comment before it can be read.

Use specific phrases rather than broad single words to avoid false positives. The filter only hides comments — it does not hide the pin itself or the whole comment section.

### Hide Already-Seen Pins

Hide Already-Seen Pins automatically removes pins you have already opened from feeds and search. Once a pin closeup has been viewed, that pin ID is remembered and hidden wherever it appears again, except for the currently open closeup pin.

Seen pin IDs are saved across reloads when the setting is enabled. This works independently of Hide by Pin ID and the other content filters.

### Hide by Pin ID

Hide by Pin ID lets you hide specific pins by entering their numeric Pinterest IDs. Add one or more comma-separated pin IDs in the text area; any matching pin is removed from feeds and search results.

Open a pin's native "More options" (⋯) menu and choose **Hide pin** / **Unhide pin** to populate the list automatically, or enter IDs manually.

---

## 🔧 Tools

The Tools group contains desktop-only utilities that are not tied to a specific settings category.

### 🖱️ Image Context Menu

On desktop, right-click Pinterest media to copy or save the original. Disabled on mobile.

### 🔎 Reverse Image Search Button

Adds a provider menu to pin closeups. Google Lens, Yandex, SauceNAO, and TinEye each open a search using the displayed image’s Pinterest URL. If a provider opens a blank search form, **Copy image URL** lets you paste the link manually. The script sends the URL only to the provider you choose and does not upload image files.

---

## 🌐 Translate

The Translate group can automatically translate visible Pinterest text:

- Pin titles
- Pin descriptions
- Expanded visible comments

Titles, descriptions, and comments each have their own toggle, so you can choose exactly what gets translated.

The target language defaults to your browser language, but you can change it in settings. If Google reports that the text is already in your selected language, the script leaves it alone.

Title display modes:

| Mode | Behavior |
|---|---|
| Translated only | Replaces the visible title and stores the original in metadata/tooltip |
| Original + translated | Shows the translated title with the original beneath it |

Comment translation mode:

| Mode | Behavior |
|---|---|
| Visible comments only (balanced) | Translates comments that are currently visible |
| Conservative / fewer at once | Queues fewer comments at a time |
| Aggressive / more & faster | Queues more comments, including off-screen ones |

Translation uses Google's unofficial `translate.googleapis.com/translate_a/single?client=gtx` endpoint by default. You can also select a LibreTranslate instance. If the selected provider fails, the script may send the same text to the other provider, including Google when LibreTranslate was selected.

---

## 📊 Statistics

The Statistics group keeps optional all-time counters of what the script has done for you. It sits at the bottom of the settings panel and is collapsed by default.

Each counter is opt-in and off by default. Turning a counter on both starts counting and reveals its running total; turning it off stops counting. Nothing is tracked until you enable it.

| Counter | What it counts |
|---|---|
| Ads Blocked | Sponsored / promoted pins removed by Declutter |
| AI Content Blocked | Likely AI-generated pins hidden by Hide AI Content |
| Images Downloaded | Image files saved by the script |
| Videos Downloaded | Video files saved by the script |
| Comments Translated | Comments auto-translated |

Totals are cumulative across sessions and saved like your other settings. A **Reset** button clears every counter back to zero.

---

## 🔧 Other (Backup, Restore & Debug)

The Other group contains backup, restore, and debug options. It lets you save and restore your Pinterest Power Menu data and toggle diagnostic logging.

A backup includes:

- All settings
- Hidden pin IDs
- Board download history
- Board backup metadata (last backup time and counts)

Choose **Export** to download a JSON backup file, **Import** to load a backup file (hold Shift while clicking Import to merge instead of replace), or **Copy** to copy the backup JSON to your clipboard.

**Debug Logging** can also be enabled here. When on, the script writes diagnostic messages to the browser console, which is useful when troubleshooting a feature.

---

## 🚀 Installation

1. Install a userscript manager such as [Violentmonkey](https://violentmonkey.github.io/get-it/) or [Tampermonkey](https://www.tampermonkey.net/).
2. Click the install button near the top of this README.
3. Confirm the install in your userscript manager.
4. Visit [pinterest.com](https://www.pinterest.com).
5. Open the gear button in the bottom-right corner to adjust settings.

Manual install:

1. Open `PinterestPowerMenu.user.js`.
2. Copy the script contents.
3. Create a new userscript in your manager.
4. Paste the script and save it.

---

## 🧭 Usage

After installation, visit Pinterest and open the gear button in the bottom-right corner. Most options apply immediately, so you can turn downloads, declutter tools, translation, reverse image search, and UI hiding on or off without reloading.

Reverse image search and download buttons appear on supported pins, closeups, and media surfaces when their settings are enabled. If Pinterest changes its layout, refresh the page first, then check the troubleshooting notes below.

---

## 🔐 Privacy And Security

- The script runs on Pinterest pages and sends no usage analytics. The README's one-click install link uses an external install counter.
- The script stores settings and enabled pin histories in your userscript manager and mirrors them to Pinterest's site storage. Exported backups can contain settings, hidden pin IDs, and board download history.
- Downloads request Pinterest-hosted media. Board and pin lookup requests use your current Pinterest session and send the site's CSRF token back to Pinterest.
- Reverse image search can share the current image URL with the provider you select. Custom logo and navigation images load from the image hosts you configure.
- Translation is off by default. When used, it sends pin or comment text to Google or LibreTranslate and can retry with the other provider. An `http://` LibreTranslate URL sends text without HTTPS encryption.
- The `@connect *` permission supports configurable LibreTranslate hosts. Your userscript manager checks GitHub for updates.

---

## 🧪 Testing

Run the regression checks and stylesheet/template validation with Node.js.

```bash
node tools/regression-tests.js
node tools/check-template-literals.js
```

For live browser testing on Pinterest, see the [DevTools instructions](AGENTS.md#2-live-browser-testing-required-for-behavior-changes).

---

## 🛠️ Troubleshooting

- If the install button does not open your userscript manager, install Violentmonkey or Tampermonkey first, then try again.
- If a feature does not appear, make sure it is enabled in settings and refresh Pinterest.
- If downloads or reverse image search do not work, check whether another extension or ad blocker is blocking Pinterest media URLs.
- If the layout looks wrong after a Pinterest update, disable declutter or hide-UI options one at a time to find the changed selector.
- If an old version keeps loading, force-update the script from your userscript manager dashboard.
- Enable **Debug Logging** in settings and check the browser console for diagnostic messages when a feature is not working as expected.

---

## 🔧 Technical Notes

- Runs at `document-start` so image and declutter behavior can start early
- Uses vanilla JavaScript with no external runtime dependencies
- Uses `GM_xmlhttpRequest` for binary downloads
- Uses `GM_setValue` and `GM_getValue` for settings persistence
- Uses `GM_setClipboard` for the reverse-search menu’s **Copy image URL** action
- Handles Pinterest's single-page navigation through history and `popstate` hooks
- Uses scoped CSS and targeted observers instead of broad page-wide polling
- Uses `IntersectionObserver`, visible-node checks, small request queues, caching, and timeouts for translation work
- Keeps mobile closeup action buttons scoped to the mobile action row
- Avoids broad class-only selectors that can hide mobile page roots

---

## 🙏 Credits

This script builds upon and was inspired by the work of these scripts:

| Script | Author | Link |
|---|---|---|
| Use Pinterest Raw Image | **jcunews** | [Greasy Fork](https://greasyfork.org/en/scripts/389707-use-pinterest-raw-image) |
| Declutter Pinterest | **August4067** | [Greasy Fork](https://greasyfork.org/en/scripts/512469-declutter-pinterest) |

---

<div align="center">

Made with ❤️ by Angel · MIT License

</div>
