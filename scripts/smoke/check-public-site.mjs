import process from 'node:process';

const base = new URL(process.env.BASE_URL || 'https://www.edony.ink/');
const contentJqueryExpectation = process.env.EXPECT_CONTENT_JQUERY || 'ignore';
const allowedContentJqueryExpectations = new Set(['ignore', 'present', 'absent']);

if (!allowedContentJqueryExpectations.has(contentJqueryExpectation)) {
    throw new Error('EXPECT_CONTENT_JQUERY must be ignore, present or absent');
}

const pages = [
    {type: 'home', path: '/', jquery: 'present'},
    {type: 'post', path: '/why-does-left-come-before-right/', jquery: contentJqueryExpectation},
    {type: 'long-post', path: '/deep-insight-of-langgraph-and-bsp-model-in-agent-developing/', jquery: contentJqueryExpectation},
    {type: 'image-post', path: '/touring-to-japan-osaka/', jquery: contentJqueryExpectation},
    {type: 'code-post', path: '/chai-jie-kimi-cli-coding-agent-de-neng-li-shang-xian-wei-shi-yao-zai-mo-xing-zhi-wai/', jquery: contentJqueryExpectation},
    {type: 'page', path: '/bio/', jquery: contentJqueryExpectation},
    {type: 'paged', path: '/page/2/', jquery: 'present'},
    {type: 'tag', path: '/tag/ai/', jquery: 'present'},
    {type: 'author', path: '/author/edony/', jquery: 'present'},
    {type: 'custom-narrow', path: '/vscode-docker-container-env/', jquery: contentJqueryExpectation}
];

function fail(message) {
    throw new Error(`Public smoke failed: ${message}`);
}

async function get(path) {
    const url = new URL(path, base);
    const response = await fetch(url, {
        redirect: 'follow',
        headers: {'user-agent': 'NDawn release smoke/1.0'},
        signal: AbortSignal.timeout(15000)
    });
    const body = await response.text();
    return {body, response, url};
}

function canonicalFrom(html, pageUrl) {
    const tags = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi) || [];
    if (tags.length !== 1) {
        fail(`${pageUrl} expected one canonical, found ${tags.length}`);
    }

    const href = tags[0].match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!href) {
        fail(`${pageUrl} canonical has no href`);
    }
    return new URL(href, pageUrl);
}

function hasNoindex(html) {
    return (html.match(/<meta\b[^>]*>/gi) || []).some((tag) => {
        const name = tag.match(/\bname=["']([^"']+)["']/i)?.[1];
        const content = tag.match(/\bcontent=["']([^"']+)["']/i)?.[1];
        return name?.toLowerCase() === 'robots' && /(?:^|[\s,])noindex(?:[\s,]|$)/i.test(content || '');
    });
}

function metaCount(html, attribute, value) {
    return (html.match(/<meta\b[^>]*>/gi) || []).filter((tag) => {
        const actual = tag.match(new RegExp(`\\b${attribute}=["']([^"']+)["']`, 'i'))?.[1];
        return actual?.toLowerCase() === value;
    }).length;
}

function seoMetadataCounts(html) {
    const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
    return {
        description: metaCount(html, 'name', 'description'),
        ogUrl: metaCount(html, 'property', 'og:url'),
        twitterCard: metaCount(html, 'name', 'twitter:card'),
        jsonLd: scriptTags.filter((tag) =>
            /\btype=["']application\/ld\+json["']/i.test(tag)
        ).length
    };
}

const results = [];

for (const page of pages) {
    const {body, response, url} = await get(page.path);
    if (response.status !== 200) {
        fail(`${url} returned ${response.status}`);
    }
    if (!response.headers.get('content-type')?.includes('text/html')) {
        fail(`${url} did not return HTML`);
    }

    const canonical = canonicalFrom(body, url);
    const finalUrl = new URL(response.url);
    if (canonical.origin !== base.origin || canonical.pathname !== finalUrl.pathname) {
        fail(`${url} canonical ${canonical} does not match final URL ${finalUrl}`);
    }
    if (hasNoindex(body)) {
        fail(`${url} unexpectedly contains noindex`);
    }

    const seoMetadata = seoMetadataCounts(body);
    const expectedSeoMetadata = page.type === 'paged'
        ? {description: 0, ogUrl: 0, twitterCard: 0, jsonLd: 0}
        : {description: 1, ogUrl: 1, twitterCard: 1, jsonLd: 1};
    for (const [signal, expectedCount] of Object.entries(expectedSeoMetadata)) {
        if (seoMetadata[signal] !== expectedCount) {
            fail(`${url} expected ${expectedCount} ${signal} signal(s), found ${seoMetadata[signal]}`);
        }
    }

    const jqueryCount = (body.match(/code\.jquery\.com\/jquery-[^"']+/g) || []).length;
    if (page.jquery === 'present' && jqueryCount !== 1) {
        fail(`${url} expected one jQuery script, found ${jqueryCount}`);
    }
    if (page.jquery === 'absent' && jqueryCount !== 0) {
        fail(`${url} expected no jQuery script, found ${jqueryCount}`);
    }

    const cfCacheStatus = response.headers.get('cf-cache-status');
    if (cfCacheStatus && ['HIT', 'STALE', 'UPDATING'].includes(cfCacheStatus)) {
        fail(`${url} returned shared Cloudflare HTML cache status ${cfCacheStatus}`);
    }

    results.push({
        type: page.type,
        path: finalUrl.pathname,
        status: response.status,
        canonical: canonical.href,
        seoMetadata,
        cfCacheStatus: cfCacheStatus || 'missing',
        jqueryCount
    });
}

const robots = await get('/robots.txt');
if (robots.response.status !== 200) fail('/robots.txt did not return 200');
for (const signal of ['search=yes', 'ai-train=no', 'use=reference']) {
    if (!robots.body.includes(signal)) fail(`/robots.txt is missing ${signal}`);
}
if (!robots.body.includes(new URL('/sitemap.xml', base).href)) {
    fail('/robots.txt is missing the canonical sitemap URL');
}

const sitemap = await get('/sitemap.xml');
if (sitemap.response.status !== 200) fail('/sitemap.xml did not return 200');
for (const child of ['sitemap-pages.xml', 'sitemap-posts.xml', 'sitemap-authors.xml', 'sitemap-tags.xml']) {
    if (!sitemap.body.includes(child)) fail(`/sitemap.xml is missing ${child}`);
}

const rss = await get('/rss/');
if (rss.response.status !== 200 || !/<rss\b/i.test(rss.body)) {
    fail('/rss/ is not a valid RSS response');
}

console.log(JSON.stringify({
    baseUrl: base.href,
    checkedAt: new Date().toISOString(),
    contentJqueryExpectation,
    pages: results,
    endpoints: {robots: 200, sitemap: 200, rss: 200}
}, null, 2));
