<div id="top"></div>
<!--
*** Thanks for checking out the Best-README-Template. If you have a suggestion
*** that would make this better, please fork the repo and create a pull request
*** or simply open an issue with the tag "enhancement".
*** Don't forget to give the project a star!
*** Thanks again! Now go create something AMAZING! :D
-->



<!-- PROJECT SHIELDS -->
<!--
*** I'm using markdown "reference style" links for readability.
*** Reference links are enclosed in brackets [ ] instead of parentheses ( ).
*** See the bottom of this document for the declaration of the reference variables
*** for contributors-url, forks-url, etc. This is an optional, concise syntax you may use.
*** https://www.markdownguide.org/basic-syntax/#reference-style-links
-->
[![Firefox Add-on](https://img.shields.io/amo/v/comics-manga-dl-by-saptarshi?style=for-the-badge)](https://addons.mozilla.org/en-US/firefox/addon/comics-manga-dl-by-saptarshi/)
[![Contributors](https://img.shields.io/github/contributors/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge)](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/graphs/contributors)
[![AMO Users](https://img.shields.io/amo/users/comics-manga-dl-by-saptarshi?style=for-the-badge)](https://addons.mozilla.org/en-US/firefox/addon/comics-manga-dl-by-saptarshi/)
[![AMO Rating](https://img.shields.io/amo/rating/comics-manga-dl-by-saptarshi?style=for-the-badge)](https://addons.mozilla.org/en-US/firefox/addon/comics-manga-dl-by-saptarshi/reviews/)
[![AMO Downloads](https://img.shields.io/amo/dw/comics-manga-dl-by-saptarshi?style=for-the-badge)](https://addons.mozilla.org/en-US/firefox/addon/comics-manga-dl-by-saptarshi/)
[![Forks](https://img.shields.io/github/forks/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge)](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/network/members)
[![Stargazers](https://img.shields.io/github/stars/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge)](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/stargazers)
[![Issues](https://img.shields.io/github/issues/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge)](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/issues)
[![MIT License](https://img.shields.io/github/license/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge)](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/blob/master/LICENSE)



<!-- PROJECT LOGO -->
<br />
<div align="center">
  <a href="https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension">
    <img src="images/logo.png" alt="Logo" width="80" height="80">
  </a>

  <h3 align="center">Comics / Manga Downloader Extension (v2.0.0)</h3>
  <p align="center">
    <b>Enhanced Fork</b> of <a href="https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension">saptarshimondal/Comics-Manga-Downloader-Extension</a> (MIT License)
  </p>

  <p align="center">
    A fast, modern cross-browser (Chrome, Brave, Firefox MV3) extension to download comics, manga, and webtoons as compact PDF, CBZ, or ZIP from any site!
    <br />
    <a href="#whats-new-in-v200"><strong>What's New in v2.0.0 »</strong></a>
    ·
    <a href="#how-to-use"><strong>How to use »</strong></a>
  </p>
</div>



<!-- TABLE OF CONTENTS -->
<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
    </li>
    <li>
      <a href="#quick-start">Quick Start</a>
    </li>
    <li>
      <a href="#supported-sites-and-limitations">Supported sites and limitations</a>
    </li>
    <li>
      <a href="#permissions">Permissions</a>
    </li>
    <li>
      <a href="#troubleshooting">Troubleshooting</a>
    </li>
    <li>
      <a href="#features">Features</a>
    </li>
    <li>
      <a href="#how-to-use">How To Use</a>
    </li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
      	<li><a href="#installation">Installation</a>
      		<ul>
      			<li><a href="#firefox">Firefox</a></li>
      			<li><a href="#google-chrome">Google Chrome</a></li>
      		</ul>
      	</li>
        <li><a href="#development-setup">Development Setup</a>
        	<ul>
      			<li><a href="#prerequisites">Prerequisites</a></li>
      			<li><a href="#setting-up">Setting up</a></li>
      		</ul>
        </li>
      </ul>
    </li>
    <li><a href="#roadmap">Roadmap</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>



<!-- ABOUT THE PROJECT -->
## About The Project

[![Comics / Manga Downloader Screen Shot][product-screenshot]](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension) 

A simple cross-browser extension to download comics / manga as CBZ, PDF, or ZIP from any site.

**Although this extension was created to download comics / manga, it will also work on websites that render pages using `<img>` or `<canvas>` elements.**

<p align="right">(<a href="#top">back to top</a>)</p>

## What's New in v2.0.0

- **Compact, Anti-Bloat PDF Engine:**
  - **PDF Quality Presets** (`Compact` ~10–25 MB, `Balanced` ~20–45 MB, `Original` high-res) with JPEG `/DCTDecode` passthrough, smart PNG-to-JPEG handling, and an adaptive per-page size guard so PDFs never bloat to 200–300 MB.
  - **PDF Page Layout (`Fit` vs `A4`):** Default `Fit` mode sizes every PDF page to match each image's aspect ratio (zero white margins, automatic landscape two-page spreads, readable long-strip webtoons). Switch to `A4` in 1 click for printing.
  - **Exact Output Summary:** Completion overlay displays the exact saved file size and page count (e.g., `Saved 14.2 MB · 48 pages`).
- **Lazy-Load & Adaptive Auto-Scroll Capture:**
  - Instant extraction of highest-resolution `srcset`, `data-srcset`, `<picture><source>`, common lazy-load attributes (`data-src`, `data-original`, `data-lazy-src`, `data-full-src`, etc.), plus `.avif` and unloaded (`0×0`) sibling support in Auto-Detect.
  - Dedicated **Auto-Scroll** header button sweeps the chapter at an adaptive pace (~200 ms/step), captures images continuously (even on virtualized DOM readers that unmount offscreen pages), stops safely if infinite-scroll navigates to the next chapter, provides a live **Stop & Show Found** button, and restores your original scroll position when finished.
- **3–4× Faster Parallel Downloads & Anti-403 Fetch Pipeline:**
  - Fetches 4 images concurrently while preserving exact page order, with incremental RAM cleanup during PDF/archive assembly.
  - 3-tier fetch pipeline with temporary MV3 `declarativeNetRequest` `Referer` header rules to bypass CDN hotlink 403 errors across Chrome, Brave, and Firefox.
- **Modern UI, Dark Mode & Power-User Shortcuts:**
  - Automatic **Light & Dark Mode** following browser/OS theme.
  - 1-click segmented controls for **Format** (`PDF` / `CBZ` / `ZIP`), **PDF Quality**, and **Page Size** (`Fit` / `A4`), plus a collapsible **Filter** drawer and **2 col / 3 col** grid toggle.
  - Page numbers (`#1`, `#2`, ...) on every card, **Shift+Click** range selection, **Invert** / **None** quick buttons, inline filename clear + extension badge, and keyboard shortcuts (**`Enter`** in filename or **`Ctrl+Enter`** anywhere to download).

## Quick Start

1. Install the extension (see **<a href="#installation">Installation</a>** below).
2. Open a comic / manga chapter page and click the extension icon.
3. If the site lazy-loads pages only on scroll, click **Auto-Scroll** in the header — it will sweep the chapter, capture all pages, restore your scroll position, and run **Auto-detect** automatically.
4. Adjust pages if needed (click to toggle, **Shift+Click** to select a range, or use **Invert** / **Filter**).
5. Pick **PDF / CBZ / ZIP** (and **Compact / Balanced / Original** + **Fit / A4** for PDF), confirm the filename, and click **Download** (or press **`Enter`** / **`Ctrl+Enter`**).

## Supported sites and limitations

This extension works on many sites where pages are rendered as accessible `<img>` or `<canvas>` elements.
It is optimized to handle different comic formats, including standard comic pages, two-page spreads, and long-strip Webtoons.

It may not work (or may download blank/missing pages) on sites that:
- require login with restricted image access
- use DRM/encrypted viewers
- load images via `blob:` URLs or block cross-origin fetching

## Permissions

This extension only needs a few permissions to work:

- **activeTab**: Lets the extension access the current tab *only when you click the extension*. Used to read the images/canvases on the page you’re viewing.
- **scripting**: Allows injecting a small content script into the current page to detect and collect page images (and run auto-detect).
- **storage**: Saves your preferences (e.g., selected download format and Auto-detect toggle) so they persist between sessions.
- **declarativeNetRequestWithHostAccess**: Temporarily attaches the active page's `Referer` header (and image `Accept` header) to extension background image fetches so hotlink-protected CDNs do not reject downloads with HTTP 403.
- **host permissions (`<all_urls>`)**: Allows the extension to work on any website you choose to use it on, so it can detect images from the page you’re currently visiting.

**Privacy note:** The extension processes images locally in your browser to build CBZ/PDF/ZIP files. It does not upload your browsing data or images to any server.

<p align="right">(<a href="#top">back to top</a>)</p>


## Troubleshooting

**Pages are missing / blank**
- Many readers lazy-load or virtualize pages. Click **Auto-Scroll** in the popup header to automatically sweep the page and capture every page, or scroll manually and click **Rescan**.
- Try turning **Auto-detect** OFF and selecting pages manually (use **Shift+Click** for fast range selection).

**PDF file size is larger than expected**
- Switch **PDF Quality** to **Compact** (default, targets ~10–25 MB) or **Balanced** (~20–45 MB). **Original** preserves full resolution and will produce larger files.

**PDF margins look wrong (Built-in Browser print method)**
- Prefer Direct Download with **Fit** page layout for zero margins, or in the browser print dialog set Destination: **Save as PDF** and More settings → Margins: **None**.


<p align="right">(<a href="#top">back to top</a>)</p>

<!-- FEATURES -->
## Features

- **Output Formats & PDF Controls**
  - 1-click segmented selector for **PDF**, **CBZ**, and **ZIP** (your choice is saved and restored automatically).
  - **PDF Quality Presets:** **Compact** (1100px max width, q 0.68), **Balanced** (1400px, q 0.78), and **Original** (full resolution, JPEG passthrough).
  - **PDF Page Layout:** **Fit** (full-bleed page matching each image, landscape spreads, and long-strip webtoons) or **A4** (classic portrait A4 for printing).
  - **Browser Print Fallback:** Subtle print icon button next to PDF options if you prefer the browser's built-in Save as PDF dialog.

- **Auto-Detect & Auto-Scroll Capture**
  - **Auto-detect** automatically identifies comic/manga/webtoon pages (including `.webp`, `.avif`, spreads, and unloaded lazy siblings) while skipping logos, avatars, and ad banners.
  - **Auto-Scroll** sweeps the chapter adaptively, records images in real time (even on virtualized readers), stops safely on infinite-scroll chapter changes, supports **Stop & Show Found**, and restores your scroll position.
  - **Rescan** quickly re-reads the current DOM and re-runs auto-detect.

- **Fast Gallery & Selection Tools**
  - Automatic **Light & Dark Mode**, **2 col / 3 col** grid toggle, numbered cards (`#1`, `#2`, ...), collapsible **URL / Regex & Dimension Filter** drawer, **Shift+Click** range selection, **Invert** / **None** buttons, and **`Enter`** / **`Ctrl+Enter`** download shortcuts.

<p align="right">(<a href="#top">back to top</a>)</p>

<!-- HOW TO USE -->
## How to use
- Visit any comic, manga, or webtoon chapter page.
- Click the extension icon to open the popup.
- If the site only loads images as you scroll, click **Auto-Scroll** (you can click **Stop & Show Found** anytime).
- **Auto-detect** preselects the chapter pages automatically; fine-tune with click, **Shift+Click** (range), **Invert**, **None**, or the collapsible **Filter** drawer (URL/regex & dimensions).
- Choose **PDF**, **CBZ**, or **ZIP** (for PDF, pick **Compact / Balanced / Original** and **Fit / A4**), check the filename, and click **Download** (or press **`Enter`** / **`Ctrl+Enter`**).
  - **PDF:** Direct download with smart compression & page-fit layout, or click the print icon for Built-in Browser print-to-PDF.
  - **CBZ:** Direct download packaging original images in zero-padded order (`001.jpg`, `002.webp`, ...).
  - **ZIP:** Direct download packaging original images in zero-padded order.

### Download methods

**Direct Download**
- The file (CBZ, PDF, or ZIP) will be downloaded automatically.

**Built-in Browser**
- The browser’s print dialog will open.
- Set **Destination** to **Save as PDF**.
- Click **More settings**.
- Set **Margins** to **None**.
- Click **Save** to download the PDF.


<p align="right">(<a href="#top">back to top</a>)</p>


<!-- GETTING STARTED -->
## Getting Started

### Installation

#### Firefox

✅ **Recommended:** 🦊 **[Install from Firefox Add-ons (AMO)][amo-url]**


**Alternative:** Install from releases
* Go to the [Releases](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/releases) page on GitHub.
* Open the latest release and download the **.xpi** asset.
[![Installation Firefox xpi Screenshot][release-screenshot-firefox-xpi]](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/releases)
* Install the extension in Firefox using one of:
  * **Option 1:** Open the downloaded **.xpi** file with Firefox (double-click or drag it into a Firefox window).
  * **Option 2:** In Firefox, open the Add-ons Manager (`about:addons`), click the gear icon, choose **Install Add-on From File…**, and select the **.xpi** file.

The **.xpi** is signed (from AMO approval) so it should install normally. To update, install the newest **.xpi** from the latest GitHub [Release](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/releases).

**Alternative: Install from the Release ZIP (Temporary Add-on)**

This method is for testing or development. The add-on is **temporary**—Firefox removes it when you restart the browser.

* Go to the [Releases](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/releases) page, open the latest release, and download the release **.zip** asset for firefox.
[![Installation Firefox zip Screenshot][release-screenshot-firefox-zip]](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/releases)
* Open Firefox and go to `about:debugging#/runtime/this-firefox`.
* Click **Load Temporary Add-on…**.
[![Firefox Load Temporary Add-on Screenshot][firefox-load-temporary-add-on]](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension)
* Select the **.zip** file you have downloaded for firefox.

#### Google Chrome & Brave

* Visit the [releases](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/releases) page (or build locally with `npm run start:chrome` / `npm run pack:all -- --prod`).
* Download and unzip the release **.zip** asset for Chrome, or use the local **`dist/chrome`** folder directly.
* Open **Google Chrome** (`chrome://extensions`) or **Brave** (`brave://extensions`).
* Turn on **Developer mode**.
* Click **Load unpacked** and select the unzipped folder (or `dist/chrome`).

[![Installation Chrome Screen Shot][installation-chrome-screenshot]](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension)

* To pin the extension on the toolbar, click the extensions icon and then click the pin icon next to the extension.
[![Pin Chrome Screen Shot][pin-chrome-screenshot]](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension)


### Development Setup

Please read the following to setup the project locally for development.

#### Prerequisites

* [Install node](https://nodejs.org/en/download/) (Node.js 24+ recommended)
* Install Webpack
	```sh
	npm install -g webpack
	```

#### Setting up

1. Clone the repo
   ```sh
   git clone https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension.git
   ```

2. Install NPM packages
   ```sh
   npm install
   ```

3. **Build Commands** (one-time builds):
   
   For Firefox (outputs to `dist/firefox`):
   ```sh
   npm run start:firefox
   ```
   
   For Chrome & Brave (outputs to `dist/chrome`):
   ```sh
   npm run start:chrome
   ```
   
   For all browsers at once:
   ```sh
   npm run build:all
   ```

4. **Development Commands** (watch mode - auto-rebuild on file changes):
   
   For Firefox:
   ```sh
   npm run dev:firefox
   ```
   
   For Chrome & Brave:
   ```sh
   npm run dev:chrome
   ```
   
   These commands will bundle the project under **`dist/firefox`** or **`dist/chrome`** and watch for any code modification, automatically rebuilding when files change.

5. **Testing the Extension**:
   
   For Chrome & Brave:
   - Visit `chrome://extensions` (Chrome) or `brave://extensions` (Brave)
   - Turn on "Developer mode"
   - Click "Load unpacked" and select the **`dist/chrome`** directory
   - Reload the extension manually to update after code changes
   
   For Firefox:
   - Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select **`dist/firefox/manifest.json`**, or run:
   ```sh
   npm run ext
   ```
   This will open Firefox browser automatically with the extension pre-installed and watch for any code changes. If you change anything in code, the extension will be reloaded automatically.

6. **Packaging the Extension** (for distribution):
   
   For Firefox only:
   ```sh
   npm run pack:firefox
   ```
   Creates a **.zip** file under **"web-ext-artifacts/firefox"** directory.
   
   For Chrome only:
   ```sh
   npm run pack:chrome
   ```
   Creates a **.zip** file at **"web-ext-artifacts/chrome/chrome-extension.zip"**.
   
   For both Firefox and Chrome:
   ```sh
   npm run pack:all
   ```
   Creates packaged extensions for both browsers in their respective directories. You can use these to distribute your extension.

7. **Production Build** (minified, optimized for release):
   
   Build with production mode (enables minification and optimizations). Use the `--prod` flag by passing it after `--`:
   
   For Firefox only:
   ```sh
   npm run pack:firefox -- --prod
   ```
   
   For Chrome only:
   ```sh
   npm run pack:chrome -- --prod
   ```
   
   For both Firefox and Chrome:
   ```sh
   npm run pack:all -- --prod
   ```
   Creates production-ready packaged extensions in the same output locations as the regular pack commands. Use these when preparing a release.



<p align="right">(<a href="#top">back to top</a>)</p>



<!-- ROADMAP -->
## Roadmap

- [x] Filtering images by url
- [x] Add select all checkbox
- [x] Add "Direct download" feature
- [x] Migrate to Manifest v3

See the [open issues](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/issues) for a full list of proposed features (and known issues).

<p align="right">(<a href="#top">back to top</a>)</p>



<!-- CONTRIBUTING -->
## Contributing

Contributions are what make the open source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**.

If you have a suggestion that would make this better, please fork the repo and create a pull request. You can also simply open an issue with the tag "enhancement".
Don't forget to give the project a star! Thanks again!

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

<p align="right">(<a href="#top">back to top</a>)</p>



<!-- LICENSE -->
## License

Distributed under the MIT License. See `LICENSE.txt` for more information.

Original upstream project by [Saptarshi Mondal](https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension). All original copyright and MIT license notices are preserved.

<p align="right">(<a href="#top">back to top</a>)</p>



<!-- CONTACT -->
## Contact

Saptarshi Mondal - [@Saptarshi_77](https://twitter.com/Saptarshi_77) - mondalsaptarshi7@gmail.com

Project Link: [GitHub Repo][repo-url]

Follow me on GitHub - [saptarshimondal](https://github.com/saptarshimondal)

<p align="right">(<a href="#top">back to top</a>)</p>



<!-- ACKNOWLEDGMENTS -->
## Acknowledgments

* [Chrome Extension Webpack Boilerplate](https://github.com/samuelsimoes/chrome-extension-webpack-boilerplate)
* [Web extensions webpack boilerplate](https://github.com/fstanis/webextensions-webpack-boilerplate)
* [Readme template](https://github.com/othneildrew/Best-README-Template)

<p align="right">(<a href="#top">back to top</a>)</p>



<!-- MARKDOWN LINKS & IMAGES -->
<!-- https://www.markdownguide.org/basic-syntax/#reference-style-links -->
[contributors-shield]: https://img.shields.io/github/contributors/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge
[contributors-url]: https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge
[forks-url]: https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/network/members
[stars-shield]: https://img.shields.io/github/stars/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge
[stars-url]: https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/stargazers
[issues-shield]: https://img.shields.io/github/issues/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge
[issues-url]: https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/issues
[license-shield]: https://img.shields.io/github/license/saptarshimondal/Comics-Manga-Downloader-Extension?style=for-the-badge
[license-url]: https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension/blob/master/LICENSE.txt
[linkedin-shield]: https://img.shields.io/badge/-LinkedIn-black.svg?style=for-the-badge&logo=linkedin&colorB=555
[product-screenshot]: images/screenshot.jpg
[release-screenshot]: images/release.png
[release-screenshot-firefox-xpi]: images/release-firefox-xpi.png
[release-screenshot-firefox-zip]: images/release-firefox-zip.png
[release-screenshot-chrome-zip]: images/release-chrome-zip.png
[firefox-load-temporary-add-on]: images/firefox-load-temporary-add-on.png
[installation-chrome-screenshot]: images/installation-chrome.gif
[pin-chrome-screenshot]: images/pin-chrome.gif
[amo-url]: https://addons.mozilla.org/en-US/firefox/addon/comics-manga-dl-by-saptarshi/
[amo-shield]: https://img.shields.io/amo/v/comics-manga-dl-by-saptarshi?style=for-the-badge&logo=firefoxbrowser&logoColor=white
<!-- [amo-users-shield]: https://img.shields.io/amo/users/comics-manga-dl-by-saptarshi?style=for-the-badge&logo=mozilla-firefox&logoColor=white
[amo-rating-shield]: https://img.shields.io/amo/rating/comics-manga-dl-by-saptarshi?style=for-the-badge&logo=firefoxbrowser&logoColor=white -->
[repo-url]: https://github.com/saptarshimondal/Comics-Manga-Downloader-Extension
<!-- [amo-downloads-shield]: https://img.shields.io/amo/dw/comics-manga-dl-by-saptarshi?style=for-the-badge&logo=firefoxbrowser&logoColor=white -->
