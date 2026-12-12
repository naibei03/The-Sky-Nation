const siteOrigin = 'https://skynation.co.ke';
const supabaseUrl = 'https://ayzktzyklovilgvpiyhr.supabase.co';
const supabasePublishableKey = 'sb_publishable_cJA5PcOVoMRGkjsHGcMXTQ_meu2jgn-';
const pageSize = 1000;
const informationPages = [
    '/about.html',
    '/contact.html',
    '/privacy-policy.html',
    '/terms.html',
    '/cookie-policy.html',
    '/editorial-policy.html'
];

const slugify = (value, id) => {
    const slug = String(value || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return slug || `article-${String(id || '')}`;
};

const escapeXml = (value) => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export async function onRequestGet({ next }) {
    try {
        const articles = [];
        for (let offset = 0; ; offset += pageSize) {
            const endpoint = new URL('/rest/v1/articles', supabaseUrl);
            endpoint.searchParams.set('select', 'id,title');
            endpoint.searchParams.set('publication_status', 'eq.published');
            endpoint.searchParams.set('order', 'id.asc');
            endpoint.searchParams.set('limit', String(pageSize));
            endpoint.searchParams.set('offset', String(offset));
            const response = await fetch(endpoint, {
                headers: {
                    apikey: supabasePublishableKey,
                    Authorization: `Bearer ${supabasePublishableKey}`
                }
            });
            if (!response.ok) return next();
            const page = await response.json();
            if (!Array.isArray(page)) return next();
            articles.push(...page);
            if (page.length < pageSize) break;
        }

        const locations = [
            `${siteOrigin}/`,
            ...informationPages.map((path) => `${siteOrigin}${path}`),
            ...articles.map((article) =>
                `${siteOrigin}/article/${encodeURIComponent(slugify(article.title, article.id))}`
            )
        ];
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locations
            .map((location) => `  <url><loc>${escapeXml(location)}</loc></url>`)
            .join('\n')}\n</urlset>\n`;
        return new Response(xml, {
            headers: {
                'Content-Type': 'application/xml; charset=utf-8',
                'Cache-Control': 'public, max-age=300, s-maxage=300'
            }
        });
    } catch (error) {
        console.error('Could not generate the dynamic sitemap:', error);
        return next();
    }
}
