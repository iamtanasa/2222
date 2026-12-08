// Versiunea. O schimbi doar dacă vrei să golești forțat cache-ul vechi;
// actualizarea automată nu depinde de ea.
const CACHE_NAME = 'univers-2222-v10';

// Ce ținem offline, ca plasă de siguranță
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/2222.html',
  '/style.css',
  '/script.js'
];

self.addEventListener('install', (event) => {
  // Versiunea nouă preia imediat, fără să aștepte închiderea tuturor filelor.
  self.skipWaiting();

  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // Fiecare fișier separat: dacă unul lipsește, instalarea nu cade toată.
      Promise.all(
        ASSETS_TO_CACHE.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME && key !== CACHE_POZE).map((key) => caches.delete(key))
      ))
      // Preluăm controlul filelor deja deschise, ca să nu mai fie nevoie de refresh manual.
      .then(() => self.clients.claim())
  );
});

// Pozele din galerie (Supabase): fiecare fișier are nume unic și nu se schimbă,
// deci după prima descărcare le dăm direct de pe telefon, fără internet.
// Cache separat, ca să nu se golească la fiecare versiune nouă a site-ului.
const CACHE_POZE = 'poze-amintiri-v1';
const POZE_SUPABASE = /\/storage\/v1\/object\/public\/amintiri\//;

function pozaDinCache(request) {
  return caches.open(CACHE_POZE).then((cache) =>
    cache.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        // doar răspunsurile reușite și citibile (nu cele „opace”, care ocupă mult loc)
        if (response && response.ok && response.type !== 'opaque') {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      });
    })
  );
}

// Pozele, iconițele, sunetele: aproape nu se schimbă niciodată. Le dăm direct
// din cache (instant) și le actualizăm în fundal pentru data viitoare.
const ESTE_MEDIA = /\.(?:png|jpe?g|gif|webp|svg|ico|mp3|wav|ogg)$/i;

// Dacă rețeaua nu răspunde în atâtea milisecunde și avem o copie salvată,
// o folosim pe aceea în loc să lăsăm ecranul blocat (net slab, metrou etc.).
const ASTEPTARE_RETEA_MS = 4000;

function salveazaInCache(request, response) {
  if (response && response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
}

function dinCacheApoiActualizeaza(event, request) {
  return caches.match(request).then((cached) => {
    const deLaRetea = fetch(request).then((r) => salveazaInCache(request, r));
    if (cached) {
      event.waitUntil(deLaRetea.catch(() => {}));
      return cached;
    }
    return deLaRetea;
  });
}

// REȚEA ÎNTÂI pentru pagini, CSS și JS, ca actualizările de pe Netlify să
// apară imediat. Cache-ul se folosește doar offline sau când rețeaua întârzie.
function reteaIntai(request) {
  const deLaRetea = fetch(request).then((r) => salveazaInCache(request, r));

  return new Promise((resolve, reject) => {
    let terminat = false;

    const timer = setTimeout(() => {
      caches.match(request).then((cached) => {
        if (cached && !terminat) {
          terminat = true;
          resolve(cached);
        }
      });
    }, ASTEPTARE_RETEA_MS);

    deLaRetea
      .then((response) => {
        clearTimeout(timer);
        if (!terminat) { terminat = true; resolve(response); }
      })
      .catch(() => {
        clearTimeout(timer);
        if (terminat) return;
        caches.match(request).then((cached) => {
          if (terminat) return;
          terminat = true;
          if (cached) return resolve(cached);
          if (request.mode === 'navigate') {
            return caches.match('/index.html').then((r) => resolve(r || Response.error()));
          }
          resolve(Response.error());
        });
      });
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.hostname.endsWith('.supabase.co') && POZE_SUPABASE.test(url.pathname)) {
    event.respondWith(pozaDinCache(request));
    return;
  }

  // Restul Supabase, fonturi, CDN-uri, serverul de jocuri: le lăsăm în seama browserului.
  if (url.origin !== self.location.origin) return;

  // Cererile de verificare a versiunii (HEAD, no-store) trec direct.
  if (request.cache === 'no-store') return;

  if (ESTE_MEDIA.test(url.pathname)) {
    event.respondWith(dinCacheApoiActualizeaza(event, request));
    return;
  }

  event.respondWith(reteaIntai(request));
});

// Keep-alive-ul pentru serverul de jocuri NU mai stă aici: browserul oprește
// service worker-ul după ~30 de secunde de liniște, așa că intervalul nu
// rula de fapt. Acum serverul de pe Render se ține singur treaz (server.js).
