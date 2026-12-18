# HSR Finance

HSR Finance is a browser-based personal finance app built with plain HTML, CSS, and JavaScript. User profiles, transactions, savings goals, themes, and allocation settings remain in the browser's existing LocalStorage.

## Features

- Financial dashboard, daily and monthly transaction tracking, reports, charts, and savings goals.
- Six-category automatic income allocation with editable percentages.
- Dark and light themes.
- Installable Progressive Web App with an offline application shell.

## PWA files

- `manifest.json` defines the app name, standalone display, colors, and install icons.
- `service-worker.js` caches only the static app shell. It never caches LocalStorage or financial records. Increment `CACHE_NAME` when changing the service worker's cached files.
- `assets/logo.svg` is the scalable brand mark. PNG, ICO, app icon, and splash screen assets are in `assets/`.
- `vercel.json` prevents the service worker script from being cached so deployments can update it promptly.

## Run and install

Serve the project root over HTTPS, or use `localhost` for local testing. Service workers and PWA installation are not available when opening `index.html` directly with a `file://` URL. In a supported browser, open **Pengaturan** and choose **Install HSR Finance**. If the browser does not provide an install prompt, follow the instructions shown below the button.

## Deploy to Vercel

Deploy the repository root as a static site; no build command or output directory is required. Vercel's HTTPS deployment enables service workers and PWA installation.
