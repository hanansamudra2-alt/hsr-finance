"use strict";

const CACHE_NAME = "hsr-finance-static-v1";
const APP_SHELL = [
    "./index.html",
    "./style.css",
    "./script.js",
    "./manifest.json",
    "./assets/logo.svg",
    "./assets/logo.png",
    "./assets/favicon.ico",
    "./assets/icon-192.png",
    "./assets/icon-512.png",
    "./assets/splash-screen.svg",
    "./assets/splash-screen.png"
];

self.addEventListener("install", event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        const files = APP_SHELL.map(path => new URL(path, self.registration.scope).href);
        await cache.addAll(files);
        await self.skipWaiting();
    })());
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames
            .filter(name => name.startsWith("hsr-finance-static-") && name !== CACHE_NAME)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET") {
        return;
    }

    const requestUrl = new URL(request.url);
    if (requestUrl.origin !== self.location.origin) {
        return;
    }

    if (request.mode === "navigate") {
        const indexUrl = new URL("./index.html", self.registration.scope);
        event.respondWith(fetch(request)
            .then(async response => {
                if (response.ok) {
                    try {
                        const cache = await caches.open(CACHE_NAME);
                        await cache.put(indexUrl.href, response.clone());
                    } catch (error) {
                        console.error("HSR Finance offline page cache update failed.", error);
                    }
                }
                return response;
            })
            .catch(async () => (await caches.match(indexUrl.href)) ||
                new Response("HSR Finance tidak dapat dibuka saat offline.", {
                    status: 503,
                    headers: { "Content-Type": "text/plain; charset=utf-8" }
                })));
        return;
    }

    const isAppShellAsset = APP_SHELL.some(path =>
        new URL(path, self.registration.scope).href === requestUrl.href
    );
    if (!isAppShellAsset) {
        return;
    }

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) {
            return cached;
        }
        const response = await fetch(request);
        if (response.ok) {
            await cache.put(request, response.clone());
        }
        return response;
    })());
});
