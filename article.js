(() => {
    'use strict';

    const client = window.skyNationSupabase;
    const $ = (selector) => document.querySelector(selector);
    const status = $('#articleStatus');
    const story = $('#story');
    const readerGate = $('#readerGate');
    const relatedSection = $('#relatedSection');
    const trendingList = $('#trendingList');
    const accountStatusBadge = $('#accountStatusBadge');
    const accountStatusText = $('#accountStatusText');
    const accountStatusVerified = $('#accountStatusVerified');
    const planAction = $('#articlePlanAction');
    const readerGateAction = $('#readerGateAction');
    let currentUser = null;
    let accountStatusRequestId = 0;
    let currentArticle = null;
    let articlePreview = '';
    let fullArticleDisplayed = false;
    let articleAccessCheckInProgress = false;
    let articleAccessRefreshQueued = false;
    let articleAccessPoll = null;
    let articleViewCounted = false;

    const accountDisplayName = (user) => {
        const metadata = user && user.user_metadata ? user.user_metadata : {};
        const fullName = String(metadata.full_name || metadata.name || '').trim();
        return fullName || String(user && user.email || '').split('@')[0] || 'Reader';
    };

    const subscriptionPlanLabel = (plan) => ({
        weekly: 'Weekly',
        monthly: 'Monthly',
        yearly: 'Yearly',
        premium: 'Premium'
    }[String(plan || '').toLowerCase()] || 'Paid');

    const updateAccountStatusBadge = async (user) => {
        const requestId = ++accountStatusRequestId;
        if (!accountStatusBadge || !accountStatusText || !planAction) return;
        if (!user) {
            accountStatusBadge.hidden = true;
            accountStatusBadge.dataset.state = '';
            accountStatusText.textContent = '';
            if (accountStatusVerified) accountStatusVerified.hidden = true;
            planAction.hidden = false;
            planAction.textContent = 'View Plans';
            planAction.dataset.planState = 'default';
            return;
        }

        const displayName = accountDisplayName(user);
        accountStatusBadge.hidden = false;
        accountStatusBadge.dataset.state = 'loading';
        accountStatusText.textContent = `${displayName} • Checking plan…`;
        if (accountStatusVerified) accountStatusVerified.hidden = true;
        planAction.hidden = false;
        planAction.textContent = 'View Plans';
        planAction.dataset.planState = 'loading';

        try {
            const now = new Date().toISOString();
            const [subscriptionResult, adminResult] = await Promise.all([
                client
                    .from('subscriptions')
                    .select('plan,ends_at')
                    .eq('user_id', user.id)
                    .eq('status', 'active')
                    .lte('starts_at', now)
                    .gt('ends_at', now)
                    .order('ends_at', { ascending: false })
                    .limit(1)
                    .maybeSingle(),
                client.rpc('is_sky_nation_admin')
            ]);
            if (subscriptionResult.error) throw subscriptionResult.error;
            if (adminResult.error) throw adminResult.error;
            if (requestId !== accountStatusRequestId || !currentUser || currentUser.id !== user.id) return;

            if (adminResult.data === true) {
                accountStatusBadge.dataset.state = 'admin';
                accountStatusText.textContent = `${displayName} • Editorial Admin`;
                planAction.hidden = true;
            } else if (subscriptionResult.data) {
                accountStatusBadge.dataset.state = 'active';
                accountStatusText.textContent = `${displayName} • ${subscriptionPlanLabel(subscriptionResult.data.plan)} Subscriber`;
                if (accountStatusVerified) accountStatusVerified.hidden = false;
                planAction.textContent = 'Active Plan';
                planAction.dataset.planState = 'active';
            } else {
                accountStatusBadge.dataset.state = 'free';
                accountStatusText.textContent = `${displayName} • Free Reader`;
                planAction.textContent = 'Upgrade Plan';
                planAction.dataset.planState = 'upgrade';
            }
        } catch (error) {
            if (requestId !== accountStatusRequestId) return;
            accountStatusBadge.dataset.state = 'error';
            accountStatusText.textContent = `${displayName} • Status unavailable`;
            planAction.hidden = false;
            planAction.dataset.planState = 'loading';
            console.error('Checking article-page subscription status failed:', error);
        }
    };

    const refreshAccountStatus = () => {
        updateAccountStatusBadge(currentUser);
        refreshArticleAccess();
    };

    const setStatus = (message, isError) => {
        status.textContent = message;
        status.hidden = !message;
        if (isError) status.dataset.state = 'error';
        else delete status.dataset.state;
    };

    const errorMessage = (error) => {
        const message = error && error.message ? error.message : String(error);
        return /failed to fetch|networkerror/i.test(message)
            ? `${message}. Supabase is unreachable; verify the project URL in supabase-client.js, confirm the project is active, and check network/DNS access.`
            : message;
    };

    const makeElement = (tag, text, className) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        if (className) element.className = className;
        return element;
    };

    const formatDate = (value) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? 'Date unavailable'
            : date.toLocaleDateString('en-KE', { year: 'numeric', month: 'long', day: 'numeric' });
    };

    const normalizeAuthor = (value) => String(value || '').replace(/^(?:by(?:\s*:\s*|\s+))+/i, '').trim() || 'News Team';

    const firstSentence = (value) => {
        const firstParagraph = String(value || '')
            .split(/\r?\n\s*\r?\n/)[0]
            .trim()
            .replace(/\s+/g, ' ');
        if (!firstParagraph) return '';
        if (typeof Intl.Segmenter === 'function') {
            const segments = Array.from(new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(firstParagraph));
            if (segments.length) return segments[0].segment.trim();
        }
        const match = firstParagraph.match(/^.*?[.!?](?:["'”’)\]]*)(?=\s|$)/);
        return match ? match[0].trim() : firstParagraph;
    };

    const articleUrl = (id) => `article.html?id=${encodeURIComponent(String(id))}`;

    const renderTrending = (articles) => {
        trendingList.replaceChildren();
        if (!articles.length) {
            trendingList.append(makeElement('li', 'No trending stories yet.', 'data-status'));
            return;
        }
        articles.forEach((article) => {
            const item = document.createElement('li');
            const link = makeElement('a', article.title || 'Untitled story');
            link.href = articleUrl(article.id);
            item.append(link);
            trendingList.append(item);
        });
    };

    const loadTrending = async () => {
        const { data, error } = await client
            .from('articles')
            .select('id,title,views,created_at')
            .order('views', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false })
            .limit(5);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Supabase returned an invalid trending response.');
        renderTrending(data);
    };

    const loadRelated = async (article) => {
        const { data, error } = await client.rpc('get_public_article_previews');
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Supabase returned an invalid related-articles response.');
        const relatedStories = $('#relatedStories');
        relatedStories.replaceChildren();
        const relatedItems = data.filter((item) =>
            String(item.id) !== String(article.id)
            && String(item.category || '') === String(article.category || '')
        ).slice(0, 4);
        if (!relatedItems.length) return;
        relatedItems.forEach((item) => {
            const card = document.createElement('article');
            card.className = 'related-card';
            const title = makeElement('h3');
            const link = makeElement('a', item.title || 'Untitled story');
            link.href = articleUrl(item.id);
            title.append(link);
            card.append(title);
            const excerpt = String(item.preview || '').trim();
            if (excerpt) card.append(makeElement('p', excerpt));
            relatedStories.append(card);
        });
        relatedSection.hidden = false;
    };

    const renderArticle = (article, contentText, previewOnly) => {
        $('#storyCategory').textContent = article.category || 'News';
        $('#storyTitle').textContent = article.title || 'Untitled story';
        $('#storyMeta').textContent = `Published: ${formatDate(article.created_at)} | By: ${normalizeAuthor(article.author)}`;
        $('#viewCount').textContent = `Views: ${Number(article.views) || 0}`;
        document.title = `${article.title || 'Article'} | The Sky Nation`;

        const imageUrl = article.image_url;
        const figure = $('#storyImage');
        figure.replaceChildren();
        if (imageUrl) {
            let parsed;
            try {
                parsed = new URL(imageUrl, window.location.href);
            } catch (error) {
                parsed = null;
            }
            if (parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) {
                const image = document.createElement('img');
                image.src = parsed.href;
                image.alt = `Illustrative image for ${article.title || 'news story'}`;
                image.fetchPriority = 'high';
                figure.append(image);
            } else {
                figure.append(makeElement('span', 'Image unavailable', 'image-placeholder'));
            }
        } else {
            figure.append(makeElement('span', 'Image unavailable', 'image-placeholder'));
        }

        const content = $('#storyContent');
        content.replaceChildren();
        if (previewOnly) {
            const teaser = firstSentence(contentText);
            content.append(makeElement('p', teaser || 'A preview is not available for this article.'));
            readerGateAction.href = currentUser ? 'index.html?subscribe=1' : 'index.html?signup=1';
            readerGateAction.textContent = currentUser ? 'Subscribe Now' : 'Sign In / Sign Up';
            readerGate.hidden = false;
            content.append(readerGate);
            relatedSection.hidden = true;
            fullArticleDisplayed = false;
        } else {
            const paragraphs = String(contentText || '')
                .split(/\r?\n\s*\n/)
                .map((paragraph) => paragraph.trim())
                .filter(Boolean);
            paragraphs.forEach((paragraph) => content.append(makeElement('p', paragraph)));
            if (!paragraphs.length) content.append(makeElement('p', 'No article text has been published.'));
            readerGate.hidden = true;
            fullArticleDisplayed = true;
        }

        story.hidden = false;
    };

    const startArticleAccessPolling = () => {
        if (articleAccessPoll !== null) return;
        articleAccessPoll = window.setInterval(() => {
            if (!document.hidden) refreshArticleAccess();
        }, 3000);
    };

    const showArticlePreview = () => {
        renderArticle(currentArticle, articlePreview, true);
        setStatus('', false);
        startArticleAccessPolling();
    };

    const loadFullArticle = async () => {
        const { data: content, error: contentError } = await client.rpc(
            'get_article_content',
            { p_article_id: String(currentArticle.id) }
        );
        if (contentError) throw contentError;
        renderArticle(currentArticle, content, false);
        setStatus('', false);
        if (articleAccessPoll !== null) {
            window.clearInterval(articleAccessPoll);
            articleAccessPoll = null;
        }

        if (!articleViewCounted) {
            articleViewCounted = true;
            const { data: updatedViews, error: viewError } = await client.rpc('increment_article_views', {
                p_article_id: String(currentArticle.id)
            });
            if (viewError) {
                $('#viewCount').textContent = `Views: ${Number(currentArticle.views) || 0}`;
                setStatus(`Article loaded, but its view counter could not be updated: ${viewError.message}`, true);
            } else if (updatedViews !== null && updatedViews !== undefined) {
                $('#viewCount').textContent = `Views: ${updatedViews}`;
            }
        }

        try {
            await loadRelated(currentArticle);
        } catch (error) {
            relatedSection.hidden = false;
            $('#relatedStories').replaceChildren(makeElement('p', `Related stories could not be loaded: ${errorMessage(error)}`, 'data-status'));
        }
    };

    const refreshArticleAccess = async () => {
        if (!client || !currentArticle) return;
        if (articleAccessCheckInProgress) {
            articleAccessRefreshQueued = true;
            return;
        }
        articleAccessCheckInProgress = true;
        try {
            const { data: canRead, error } = await client.rpc('can_read_all_articles');
            if (error) throw error;
            if (canRead === true) {
                if (!fullArticleDisplayed) await loadFullArticle();
            } else if (fullArticleDisplayed) {
                showArticlePreview();
            }
        } catch (error) {
            if (error && error.code === '42501' && currentArticle && !fullArticleDisplayed) {
                showArticlePreview();
            } else {
                setStatus(`Could not verify article access: ${errorMessage(error)}`, true);
                console.error('Refreshing article access failed:', error);
            }
        } finally {
            articleAccessCheckInProgress = false;
            if (articleAccessRefreshQueued) {
                articleAccessRefreshQueued = false;
                refreshArticleAccess();
            }
        }
    };

    const loadArticle = async () => {
        if (!client) throw new Error('Supabase client is unavailable. Check the SDK and client configuration scripts.');
        const id = new URLSearchParams(window.location.search).get('id');
        if (!id) throw new Error('No article ID was provided in the link.');

        const { data: previews, error: previewError } = await client.rpc(
            'get_public_article_previews',
            { p_article_id: id }
        );
        if (previewError) throw previewError;
        if (!Array.isArray(previews) || !previews.length) {
            throw new Error('This article could not be found or is no longer available.');
        }
        currentArticle = previews[0];
        articlePreview = String(currentArticle.preview || '');
        const { data: canRead, error: accessError } = await client.rpc('can_read_all_articles');
        if (accessError) throw accessError;
        if (canRead === true) {
            try {
                await loadFullArticle();
            } catch (error) {
                if (error && error.code === '42501') {
                    showArticlePreview();
                    return;
                }
                throw error;
            }
            return;
        }
        showArticlePreview();
    };

    $('#year').textContent = String(new Date().getFullYear());
    if (!client) {
        setStatus('Supabase could not be initialized. Check the SDK and client configuration scripts.', true);
    } else {
        client.auth.getUser().then(({ data, error }) => {
            if (error) throw error;
            currentUser = data.user || null;
            return updateAccountStatusBadge(currentUser);
        }).catch((error) => {
            console.error('Restoring article-page account status failed:', error);
        });
        client.auth.onAuthStateChange((_event, session) => {
            currentUser = session && session.user ? session.user : null;
            updateAccountStatusBadge(currentUser);
            refreshArticleAccess();
        });
        window.addEventListener('focus', refreshAccountStatus);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) refreshAccountStatus();
        });
        loadArticle().catch((error) => {
            setStatus(errorMessage(error), true);
            console.error('Loading article failed:', error);
        });
        loadTrending().catch((error) => {
            trendingList.replaceChildren(makeElement('li', `Trending stories could not be loaded: ${errorMessage(error)}`, 'data-status'));
            console.error('Loading trending stories failed:', error);
        });
    }
})();
