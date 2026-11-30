import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import tls from 'node:tls';

const base = new URL(process.env.BASE_URL || 'https://www.edony.ink/');
const originHost = process.env.GHOST_ORIGIN_HOST || 'edony.ghost.io';
const expectedThemeRoot = process.env.EXPECTED_THEME_ROOT
    ? path.resolve(process.env.EXPECTED_THEME_ROOT)
    : null;
const sharedHtmlStatuses = new Set(['HIT', 'STALE', 'UPDATING']);

function fail(message) {
    throw new Error(`Cloudflare public smoke failed: ${message}`);
}

async function request(url, options = {}) {
    const response = await fetch(url, {
        redirect: options.redirect || 'follow',
        headers: {'user-agent': 'NDawn Cloudflare smoke/1.0'},
        signal: AbortSignal.timeout(15000),
    });
    let body = null;
    let bytes = null;
    if (options.body === false) {
        bytes = Buffer.from(await response.arrayBuffer());
    } else {
        body = await response.text();
    }
    return {body, bytes, response};
}

function sha256(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

function cacheEvidence(response) {
    return {
        status: response.status,
        cfCacheStatus: response.headers.get('cf-cache-status') || 'missing',
        age: response.headers.get('age'),
        cacheControl: response.headers.get('cache-control'),
        etag: response.headers.get('etag'),
        location: response.headers.get('location'),
    };
}

function requireLongCache(response, label) {
    const cacheControl = response.headers.get('cache-control') || '';
    if (!/max-age=31536000\b/.test(cacheControl)) {
        fail(`${label} is missing one-year Cache-Control: ${cacheControl}`);
    }
    if (!response.headers.get('etag')) {
        fail(`${label} is missing ETag`);
    }
}

function tlsEvidence(host, servername) {
    return new Promise((resolve, reject) => {
        const socket = tls.connect({
            host,
            port: 443,
            servername,
            rejectUnauthorized: true,
            timeout: 15000,
        });

        socket.once('secureConnect', () => {
            const certificate = socket.getPeerCertificate();
            const validTo = new Date(certificate.valid_to);
            const remainingDays = Math.floor((validTo.getTime() - Date.now()) / 86400000);

            if (!socket.authorized) {
                socket.destroy();
                reject(new Error(`${host} TLS authorization failed: ${socket.authorizationError}`));
                return;
            }
            if (!Number.isFinite(validTo.getTime()) || remainingDays < 7) {
                socket.destroy();
                reject(new Error(`${host} certificate has less than 7 days remaining`));
                return;
            }

            resolve({
                host,
                servername,
                authorized: socket.authorized,
                protocol: socket.getProtocol(),
                subject: certificate.subject?.CN || null,
                subjectAltName: certificate.subjectaltname || null,
                issuer: certificate.issuer?.CN || null,
                validTo: validTo.toISOString(),
                remainingDays,
            });
            socket.end();
        });
        socket.once('timeout', () => {
            socket.destroy(new Error(`${host} TLS timeout`));
        });
        socket.once('error', reject);
    });
}

const home = await request(base);
if (home.response.status !== 200) {
    fail(`home returned ${home.response.status}`);
}
const homeCacheStatus = home.response.headers.get('cf-cache-status');
if (homeCacheStatus && sharedHtmlStatuses.has(homeCacheStatus)) {
    fail(`home returned shared HTML cache status ${homeCacheStatus}`);
}

const assetMatches = [...home.body.matchAll(/(?:src|href)=["']([^"']*\/assets\/built\/(?:screen\.css|main\.min\.js|home\.min\.js)[^"']*)["']/g)]
    .map((match) => new URL(match[1].replaceAll('&amp;', '&'), base));
const assets = [...new Map(assetMatches.map((url) => [url.pathname, url])).values()];
if (assets.length !== 3) {
    fail(`expected screen/main/home built assets on the homepage, found ${assets.length}`);
}

const assetsWithoutVersion = assets.filter((url) => !url.searchParams.get('v'));
if (assetsWithoutVersion.length) {
    fail(
        `built assets must have non-empty version keys: ${assetsWithoutVersion
            .map((url) => url.pathname)
            .join(', ')}`
    );
}

const assetResults = [];
for (const url of assets) {
    const first = await request(url, {body: false});
    const second = await request(url, {body: false});

    if (first.response.status !== 200 || second.response.status !== 200) {
        fail(`${url.pathname} did not return 200 twice`);
    }
    requireLongCache(second.response, url.pathname);
    if (second.response.headers.get('cf-cache-status') !== 'HIT') {
        fail(`${url.pathname} second request was not a Cloudflare HIT`);
    }
    const remoteSha256 = sha256(second.bytes);
    if (sha256(first.bytes) !== remoteSha256) {
        fail(`${url.pathname} returned different bytes across repeated requests`);
    }

    let expectedSha256 = null;
    if (expectedThemeRoot) {
        const expectedPath = path.join(
            expectedThemeRoot,
            url.pathname.replace(/^\//, '')
        );
        expectedSha256 = sha256(await readFile(expectedPath));
        if (remoteSha256 !== expectedSha256) {
            fail(
                `${url.pathname} SHA-256 ${remoteSha256} does not match ${expectedPath} (${expectedSha256})`
            );
        }
    }

    assetResults.push({
        path: url.pathname,
        version: url.searchParams.get('v'),
        remoteSha256,
        expectedSha256,
        first: cacheEvidence(first.response),
        second: cacheEvidence(second.response),
    });
}

const storageImage = [...home.body.matchAll(/(?:src|href)=["'](https:\/\/storage\.ghost\.io\/[^"']+\/content\/images\/[^"']+)["']/g)]
    .map((match) => match[1].replaceAll('&amp;', '&'))
    .find((url) => url.includes('/content/images/size/'));
if (!storageImage) {
    fail('homepage contains no sized Ghost Storage image for the legacy redirect test');
}

const storageUrl = new URL(storageImage);
const legacyPath = storageUrl.pathname.slice(storageUrl.pathname.indexOf('/content/images/'));
const legacyUrl = new URL(legacyPath, base);
const legacyFirst = await request(legacyUrl, {redirect: 'manual', body: false});
const legacySecond = await request(legacyUrl, {redirect: 'manual', body: false});

for (const response of [legacyFirst.response, legacySecond.response]) {
    if (![301, 302].includes(response.status)) {
        fail(`${legacyUrl.pathname} expected redirect, received ${response.status}`);
    }
    if (!response.headers.get('location')?.startsWith('https://storage.ghost.io/')) {
        fail(`${legacyUrl.pathname} did not redirect to Ghost Storage`);
    }
}
if (legacySecond.response.headers.get('cf-cache-status') !== 'HIT') {
    fail(`${legacyUrl.pathname} second redirect request was not a Cloudflare HIT`);
}

const [edgeTls, originTls] = await Promise.all([
    tlsEvidence(base.hostname, base.hostname),
    tlsEvidence(originHost, base.hostname),
]);

console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    expectedThemeRoot,
    home: {
        url: base.href,
        cache: cacheEvidence(home.response),
    },
    assets: assetResults,
    legacyImageRedirect: {
        path: legacyUrl.pathname,
        first: cacheEvidence(legacyFirst.response),
        second: cacheEvidence(legacySecond.response),
    },
    tls: {edge: edgeTls, origin: originTls},
}, null, 2));
