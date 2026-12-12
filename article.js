(async () => {
    'use strict';

    let client = window.skyNationSupabase || null;
    const $ = (selector) => document.querySelector(selector);
    const status = $('#articleStatus');
    const story = $('#story');
    const readerGate = $('#readerGate');
    const relatedSection = $('#relatedSection');
    const adminPortalLink = $('#adminPortalLink');
    const accountStatusBadge = $('#accountStatusBadge');
    const accountStatusText = $('#accountStatusText');
    const accountStatusVerified = $('#accountStatusVerified');
    const planAction = $('#articlePlanAction');
    const premiumPlanModal = $('#premiumPlanModal');
    const premiumPlanModalContent = $('#premiumPlanModalContent');
    let currentUser = null;
    let accountStatusRequestId = 0;
    let currentArticle = null;
    let articlePreview = '';
    let fullArticleDisplayed = false;
    let articleAccessCheckInProgress = false;
    let articleAccessRefreshQueued = false;
    let articleAccessPoll = null;
    let articleViewCounted = false;
    let premiumPlanPrompted = false;
    let subscriptionCardSequence = 0;
    let engagementRequestId = 0;
    const networkErrorMessage = 'Network error, please refresh.';
    const networkFailurePattern = /failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|failed to send (?:a )?request to the edge function|sdk|edge function|database (?:is )?(?:unreachable|connection|request|fetch)|functionsfetcherror|err_network|err_connection|internetdisconnected|econn(?:reset|refused|aborted)|etimedout|enotfound|eai_again|connection (?:refused|reset|timed out|failed|lost)|(?:request )?timed out|offline/i;

    const normalizeUserMessage = (message) => {
        const text = String(message || '');
        return text === networkErrorMessage || networkFailurePattern.test(text)
            ? networkErrorMessage
            : text;
    };

    const requireClient = async () => {
        if (!client) {
            await (window.skyNationSupabaseReady || Promise.resolve());
            client = window.skyNationSupabase || null;
        }
        if (!client) throw new Error(networkErrorMessage);
    };

    const appendSafeInlineNode = (sourceNode, target) => {
        if (sourceNode.nodeType === Node.TEXT_NODE) {
            target.append(document.createTextNode(sourceNode.textContent || ''));
            return;
        }
        if (sourceNode.nodeType !== Node.ELEMENT_NODE) return;
        const tag = sourceNode.tagName;
        if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'SVG', 'MATH'].includes(tag)) return;
        const allowed = new Set(['STRONG', 'B', 'EM', 'I', 'U', 'S', 'SUB', 'SUP', 'A', 'BR']);
        if (!allowed.has(tag)) {
            Array.from(sourceNode.childNodes).forEach((child) => appendSafeInlineNode(child, target));
            return;
        }
        const element = document.createElement(tag.toLowerCase());
        if (tag === 'A') {
            const href = safeImageUrl(sourceNode.getAttribute('href'));
            if (!href) {
                Array.from(sourceNode.childNodes).forEach((child) => appendSafeInlineNode(child, target));
                return;
            }
            element.href = href;
            element.rel = 'noopener noreferrer';
        }
        Array.from(sourceNode.childNodes).forEach((child) => appendSafeInlineNode(child, element));
        target.append(element);
    };

    const appendSafeArticleImage = (sourceNode, target) => {
        const imageNode = sourceNode.tagName === 'IMG' ? sourceNode : sourceNode.querySelector('img');
        if (!imageNode) return false;
        const src = safeImageUrl(imageNode.getAttribute('src'));
        if (!src) return false;
        const figure = makeElement('figure', undefined, 'story-inline-image');
        const image = document.createElement('img');
        image.src = src;
        image.alt = (imageNode.getAttribute('alt') || 'Article image').slice(0, 300);
        image.loading = 'lazy';
        image.decoding = 'async';
        figure.append(image);
        const caption = sourceNode.tagName === 'FIGURE' && sourceNode.querySelector('figcaption');
        if (caption && caption.textContent.trim()) figure.append(makeElement('figcaption', caption.textContent.trim()));
        target.append(figure);
        return true;
    };

    const appendSafeArticleNodes = (sourceNodes, target) => {
        let paragraph = document.createElement('p');
        const flushParagraph = () => {
            if (paragraph.hasChildNodes()) target.append(paragraph);
            paragraph = document.createElement('p');
        };
        Array.from(sourceNodes).forEach((sourceNode) => {
            if (sourceNode.nodeType === Node.TEXT_NODE) {
                if (sourceNode.textContent.trim()) paragraph.append(document.createTextNode(sourceNode.textContent));
                return;
            }
            if (sourceNode.nodeType !== Node.ELEMENT_NODE) return;
            const tag = sourceNode.tagName;
            if (tag === 'IMG' || tag === 'FIGURE') {
                flushParagraph();
                appendSafeArticleImage(sourceNode, target);
                return;
            }
            if (tag === 'P' || tag === 'DIV') {
                flushParagraph();
                appendSafeArticleNodes(sourceNode.childNodes, target);
                return;
            }
            if (tag === 'H2' || tag === 'H3') {
                flushParagraph();
                const heading = document.createElement(tag.toLowerCase());
                Array.from(sourceNode.childNodes).forEach((child) => appendSafeInlineNode(child, heading));
                if (heading.hasChildNodes()) target.append(heading);
                return;
            }
            if (tag === 'UL' || tag === 'OL') {
                flushParagraph();
                const list = document.createElement(tag.toLowerCase());
                Array.from(sourceNode.children).filter((child) => child.tagName === 'LI').forEach((item) => {
                    const listItem = document.createElement('li');
                    Array.from(item.childNodes).forEach((child) => appendSafeInlineNode(child, listItem));
                    if (listItem.hasChildNodes()) list.append(listItem);
                });
                if (list.hasChildNodes()) target.append(list);
                return;
            }
            if (tag === 'BLOCKQUOTE') {
                flushParagraph();
                const quote = document.createElement('blockquote');
                appendSafeArticleNodes(sourceNode.childNodes, quote);
                if (quote.hasChildNodes()) target.append(quote);
                return;
            }
            appendSafeInlineNode(sourceNode, paragraph);
        });
        flushParagraph();
    };

    const appendArticleBody = (container, contentText) => {
        const source = String(contentText || '');
        if (/<(?:p|div|h[1-6]|figure|img|ul|ol|blockquote|br)\b/i.test(source)) {
            const parsed = new DOMParser().parseFromString(source, 'text/html');
            appendSafeArticleNodes(parsed.body.childNodes, container);
            return;
        }
        const paragraphs = source
            .split(/\r?\n\s*\n/)
            .map((paragraph) => paragraph.trim())
            .filter(Boolean);
        paragraphs.forEach((paragraph) => {
            const imageMatch = paragraph.match(/^!\[([^\]\r\n]*)\]\(([^)\s]+)\)$/);
            const imageUrl = imageMatch ? safeImageUrl(imageMatch[2]) : null;
            if (imageMatch && imageUrl) {
                const figure = makeElement('figure', undefined, 'story-inline-image');
                const image = document.createElement('img');
                image.src = imageUrl;
                image.alt = imageMatch[1] || 'Article image';
                image.loading = 'lazy';
                image.decoding = 'async';
                figure.append(image);
                container.append(figure);
                return;
            }
            container.append(makeElement('p', paragraph));
        });
    };

    const isNetworkFailure = (error) => {
        const messages = [];
        let current = error;
        for (let depth = 0; current && depth < 4; depth += 1) {
            if (typeof current === 'string') {
                messages.push(current);
                break;
            }
            if (current.message) messages.push(current.message);
            if (current.name) messages.push(current.name);
            if (current.context && current.context.message) messages.push(current.context.message);
            if (current.context && current.context.status === 0) messages.push('network error');
            current = current.cause;
        }
        return networkFailurePattern.test(messages.join(' '));
    };

    const accountDisplayName = (user) => {
        const metadata = user && user.user_metadata ? user.user_metadata : {};
        const fullName = String(metadata.full_name || metadata.name || '').trim();
        return fullName || String(user && user.email || '').split('@')[0] || 'Reader';
    };

    const canAccessAdminPortal = (user) => Boolean(
        user
        && user.email_confirmed_at
        && String(user.email || '').trim().toLowerCase() === 'naibeisamwel19@gmail.com'
    );

    const subscriptionPlanLabel = (plan) => ({
        daily: '1 Day',
        weekly: 'Weekly',
        monthly: 'Monthly',
        quarterly: '3 Months',
        yearly: 'Yearly',
        premium: 'Premium Articles'
    }[String(plan || '').toLowerCase()] || 'Paid');

    const updateAccountStatusBadge = async (user) => {
        const requestId = ++accountStatusRequestId;
        if (adminPortalLink) adminPortalLink.hidden = !canAccessAdminPortal(user);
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
            const [subscriptionResult, adminResult, adminIdentityResult] = await Promise.all([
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
                client.rpc('is_sky_nation_admin'),
                client.rpc('is_sky_nation_admin_identity')
            ]);
            if (subscriptionResult.error) throw subscriptionResult.error;
            if (adminResult.error) throw adminResult.error;
            if (adminIdentityResult.error) throw adminIdentityResult.error;
            if (requestId !== accountStatusRequestId || !currentUser || currentUser.id !== user.id) return;

            if (adminResult.data === true || adminIdentityResult.data === true) {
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
            accountStatusText.textContent = isNetworkFailure(error)
                ? networkErrorMessage
                : `${displayName} • Status unavailable`;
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
        if (!status) return;
        const userMessage = normalizeUserMessage(message);
        status.textContent = userMessage;
        status.hidden = !userMessage;
        if (isError) status.dataset.state = 'error';
        else delete status.dataset.state;
    };

    const errorMessage = (error) => {
        if (isNetworkFailure(error)) return networkErrorMessage;
        const message = error && error.message ? error.message : String(error);
        return message;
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
        const content = String(value || '');
        const firstParagraph = /<(?:p|div|h[1-6]|figure|img|ul|ol|blockquote|br)\b/i.test(content)
            ? new DOMParser().parseFromString(content, 'text/html').body.querySelector('p')?.textContent
            : content
                .split(/\r?\n\s*\r?\n/)
                .map((paragraph) => paragraph.trim())
                .find((paragraph) => paragraph && !/^!\[[^\]\r\n]*\]\([^) \r\n]+\)$/.test(paragraph));
        const normalizedParagraph = String(firstParagraph || '').replace(/\s+/g, ' ').trim();
        if (!normalizedParagraph) return '';
        if (typeof Intl.Segmenter === 'function') {
            const segments = Array.from(new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(normalizedParagraph));
            if (segments.length) return segments[0].segment.trim();
        }
        const match = normalizedParagraph.match(/^.*?[.!?](?:["'”’)\]]*)(?=\s|$)/);
        return match ? match[0].trim() : normalizedParagraph;
    };

    const articleSlug = (article) => {
        const titleSlug = String(article && article.title || '')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return titleSlug || `article-${String(article && article.id || '')}`;
    };

    const articleUrl = (article) => {
        return `/article/${encodeURIComponent(articleSlug(article))}`;
    };

    const normalizeArticlePreview = (article, fallbackSlug = '') => {
        const publishedAt = article.published_at || article.created_at || '';
        const author = article.author_name || article.author || 'News Team';
        const preview = String(article.summary || article.preview || '');
        return {
            id: article.id || null,
            slug: String(article.slug || fallbackSlug || articleSlug(article)).toLowerCase(),
            title: String(article.title || 'Untitled story'),
            summary: preview,
            preview,
            category: String(article.category || 'News'),
            author,
            author_name: author,
            published_at: publishedAt,
            created_at: article.created_at || publishedAt,
            image_url: String(article.image_url || ''),
            video_url: String(article.video_url || ''),
            content_type: String(article.content_type || 'article'),
            is_premium: Boolean(article.is_premium),
            views: Number(article.views) || 0
        };
    };

    const readSessionValue = (key) => {
        try {
            const value = sessionStorage.getItem(key);
            return value ? JSON.parse(value) : null;
        } catch (error) {
            console.warn(`Could not read article session cache "${key}":`, error);
            return null;
        }
    };

    const writeSessionValue = (key, value) => {
        try {
            sessionStorage.setItem(key, JSON.stringify(value));
        } catch (error) {
            console.warn(`Could not write article session cache "${key}":`, error);
        }
    };

    const articleCacheKeys = (article) => [...new Set(
        [article && article.id, article && article.slug, article && articleSlug(article)]
            .filter(Boolean)
            .map((identifier) => String(identifier))
    )];

    const saveArticlePreview = (article) => {
        const preview = normalizeArticlePreview(article);
        articleCacheKeys(preview).forEach((identifier) => {
            writeSessionValue(`skynation_preview_${identifier}`, preview);
        });
    };

    const readArticlePreview = (route) => {
        const identifiers = [route.id, route.slug].filter(Boolean);
        for (const identifier of identifiers) {
            const cached = readSessionValue(`skynation_preview_${identifier}`);
            if (cached && typeof cached === 'object' && cached.title) {
                return normalizeArticlePreview(cached, route.slug);
            }
        }
        return null;
    };

    const saveFullArticle = (article, content) => {
        if (typeof content !== 'string') return;
        const entry = {
            version: 1,
            article: normalizeArticlePreview(article),
            content
        };
        articleCacheKeys(article).forEach((identifier) => {
            writeSessionValue(`skynation_article_${identifier}`, entry);
        });
    };

    const readFullArticle = (article) => {
        if (!article) return null;
        for (const identifier of articleCacheKeys(article)) {
            const cached = readSessionValue(`skynation_article_${identifier}`);
            if (cached && cached.version === 1 && cached.article && typeof cached.content === 'string') {
                return cached;
            }
        }
        return null;
    };

    const articleShareUrl = (article) => {
        return new URL(articleUrl(article), window.location.origin).href;
    };

    const articleSignInUrl = () => {
        const url = new URL('/', window.location.origin);
        url.searchParams.set('login', '1');
        url.searchParams.set('returnTo', `${window.location.pathname}${window.location.search}${window.location.hash}`);
        return url.href;
    };

    const configureArticleSignInLinks = () => {
        const signInUrl = articleSignInUrl();
        const commentLink = $('#commentSignIn a');
        const readerGateLink = $('#readerGateAction');
        if (commentLink) commentLink.href = signInUrl;
        if (readerGateLink) readerGateLink.href = signInUrl;
    };

    const safeImageUrl = (value) => {
        if (!value) return null;
        try {
            const url = new URL(value, window.location.href);
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
        } catch (error) {
            return null;
        }
    };

    const subscriptionPlanLinks = (method) => {
        const links = document.createElement('nav');
        links.className = 'subscription-plan-links';
        links.setAttribute('aria-label', `Choose a ${method === 'mpesa' ? 'KES' : 'USD'} subscription plan`);
        [
            { plan: 'daily', label: '1 Day', kes: 19, usd: '0.50' },
            { plan: 'weekly', label: 'Weekly', kes: 99, usd: '1.50' },
            { plan: 'monthly', label: 'Monthly', kes: 199, usd: '4.50' },
            { plan: 'quarterly', label: '3 Months', kes: 399, usd: '7.50' },
            { plan: 'yearly', label: 'Yearly', kes: 599, usd: '10.50' },
            { plan: 'premium', label: 'Premium Articles', kes: 999, usd: '20.00' }
        ].forEach(({ plan, label, kes, usd }) => {
            const price = method === 'mpesa' ? `Ksh ${kes}` : `$${usd} USD`;
            const link = makeElement('a', `${label} · ${price}`);
            link.href = `/?subscribe=1&plan=${plan}&method=${method}`;
            links.append(link);
        });
        return links;
    };

    const makeSubscriptionChoiceCard = (premium) => {
        const card = document.createElement('section');
        card.className = 'subscription-choice-card';
        card.append(makeElement(
            'h2',
            'Choose Your Subscription Plan'
        ));
        card.append(makeElement(
            'p',
            premium
                ? 'Unlock this and all premium stories. Choose a plan and pay with M-Pesa or PayPal.'
                : 'Unlock all premium stories with a subscription. Choose a plan and pay with M-Pesa or PayPal.'
        ));
        const methodTabs = document.createElement('div');
        methodTabs.className = 'subscription-payment-tabs';
        methodTabs.setAttribute('role', 'tablist');
        methodTabs.setAttribute('aria-label', 'Choose a payment method');
        const methodPanels = [];
        const prefix = `subscription-${premium ? 'premium' : 'support'}-${++subscriptionCardSequence}`;
        [
            { id: 'mpesa', label: 'M-Pesa (KES — Kenya)' },
            { id: 'paypal', label: 'PayPal (USD — USA & International)' }
        ].forEach(({ id, label }, index) => {
            const tabId = `${prefix}-${id}-tab`;
            const panelId = `${prefix}-${id}-panel`;
            const tab = document.createElement('button');
            tab.type = 'button';
            tab.className = 'subscription-payment-tab';
            tab.id = tabId;
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-controls', panelId);
            tab.setAttribute('aria-selected', String(index === 0));
            tab.tabIndex = index === 0 ? 0 : -1;
            tab.textContent = label;

            const panel = document.createElement('section');
            panel.className = 'subscription-payment-panel';
            panel.id = panelId;
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', tabId);
            panel.hidden = index !== 0;
            panel.append(makeElement('p', id === 'mpesa' ? 'Confirm your M-Pesa' : 'Complete PayPal checkout in USD.'));
            panel.append(subscriptionPlanLinks(id));
            const checkoutLink = makeElement('a', id === 'mpesa' ? 'Pay with M-Pesa' : 'Pay with PayPal');
            checkoutLink.href = `/?subscribe=1&method=${id}`;
            panel.append(checkoutLink);

            tab.addEventListener('click', () => {
                methodTabs.querySelectorAll('[role="tab"]').forEach((item) => {
                    const selected = item === tab;
                    item.setAttribute('aria-selected', String(selected));
                    item.tabIndex = selected ? 0 : -1;
                });
                methodPanels.forEach((item) => {
                    item.hidden = item !== panel;
                });
            });
            tab.addEventListener('keydown', (event) => {
                const tabs = Array.from(methodTabs.querySelectorAll('[role="tab"]'));
                const currentIndex = tabs.indexOf(tab);
                const nextIndex = event.key === 'ArrowRight' || event.key === 'ArrowDown'
                    ? (currentIndex + 1) % tabs.length
                    : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                        ? (currentIndex - 1 + tabs.length) % tabs.length
                        : event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                                ? tabs.length - 1
                                : -1;
                if (nextIndex < 0) return;
                event.preventDefault();
                tabs[nextIndex].focus();
                tabs[nextIndex].click();
            });
            methodTabs.append(tab);
            methodPanels.push(panel);
            card.append(panel);
        });
        card.insertBefore(methodTabs, methodPanels[0]);
        return card;
    };

    const openPremiumPlanModal = () => {
        if (!premiumPlanModal || !premiumPlanModalContent) return;
        premiumPlanModalContent.replaceChildren(makeSubscriptionChoiceCard(true));
        premiumPlanModal.hidden = false;
        premiumPlanModal.classList.add('show');
        const closeButton = $('#closePremiumPlanModal');
        if (closeButton) closeButton.focus();
    };

    const closePolicyModal = (modal) => {
        modal.classList.remove('show');
        modal.hidden = true;
    };

    const setupPolicyModals = () => {
        document.querySelectorAll('.article-policy-trigger[data-modal]').forEach((link) => {
            link.addEventListener('click', (event) => {
                event.preventDefault();
                const modal = document.getElementById(link.dataset.modal);
                if (!modal) return;
                modal.hidden = false;
                modal.classList.add('show');
                const closeButton = modal.querySelector('.policy-close');
                if (closeButton) closeButton.focus();
            });
        });
        document.querySelectorAll('.policy-modal .policy-close').forEach((button) => {
            button.addEventListener('click', () => closePolicyModal(button.closest('.policy-modal')));
        });
        document.querySelectorAll('.policy-modal').forEach((modal) => {
            modal.addEventListener('click', (event) => {
                if (event.target === modal) closePolicyModal(modal);
            });
        });
        const premiumClose = $('#closePremiumPlanModal');
        if (premiumClose) premiumClose.addEventListener('click', () => closePolicyModal(premiumPlanModal));
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                document.querySelectorAll('.policy-modal.show').forEach(closePolicyModal);
            }
        });
    };

    const setEngagementStatus = (message, isError = false) => {
        const statusElement = $('#engagementStatus');
        if (!statusElement) return;
        statusElement.replaceChildren();
        statusElement.textContent = normalizeUserMessage(message);
        if (isError) statusElement.dataset.state = 'error';
        else delete statusElement.dataset.state;
    };

    const showSignInPrompt = () => {
        const statusElement = $('#engagementStatus');
        if (!statusElement) return;
        statusElement.replaceChildren(document.createTextNode('Please sign in to like this article. '));
        const link = makeElement('a', 'Sign in');
        link.href = articleSignInUrl();
        statusElement.append(link);
        delete statusElement.dataset.state;
    };

    const updateCommentComposer = () => {
        const form = $('#commentForm');
        const signIn = $('#commentSignIn');
        if (form) form.hidden = !currentUser;
        if (signIn) signIn.hidden = Boolean(currentUser);
    };

    const renderComments = (comments) => {
        const list = $('#commentList');
        if (!list) return;
        list.replaceChildren();
        if (!comments.length) {
            list.append(makeElement('p', 'No comments yet. Start the conversation.', 'data-status'));
            return;
        }

        comments.forEach((comment) => {
            const item = document.createElement('article');
            item.className = 'comment-item';
            const header = document.createElement('div');
            header.className = 'comment-item-header';
            const author = makeElement('span', comment.author_name || 'Reader', 'comment-author');
            const createdAt = new Date(comment.created_at);
            const dateText = Number.isNaN(createdAt.getTime())
                ? formatDate(comment.created_at)
                : createdAt.toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' });
            const date = makeElement('time', dateText, 'comment-date');
            date.dateTime = comment.created_at || '';
            header.append(author, date);
            if (currentUser && comment.user_id === currentUser.id) {
                const deleteButton = makeElement('button', 'Delete', 'comment-delete');
                deleteButton.type = 'button';
                deleteButton.setAttribute('aria-label', 'Delete your comment');
                deleteButton.addEventListener('click', () => deleteComment(comment, deleteButton));
                header.append(deleteButton);
            }
            item.append(header, makeElement('p', comment.body || '', 'comment-body'));
            list.append(item);
        });
    };

    const loadEngagement = async (article = currentArticle) => {
        if (!client || !article) return false;
        const requestId = ++engagementRequestId;
        updateCommentComposer();

        const likesRequest = client
            .from('article_likes')
            .select('article_id', { count: 'exact', head: true })
            .eq('article_id', article.id);
        const ownLikeRequest = currentUser
            ? client
                .from('article_likes')
                .select('article_id')
                .eq('article_id', article.id)
                .eq('user_id', currentUser.id)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null });
        const commentsRequest = client
            .from('article_comments')
            .select('article_id,user_id,author_name,body,created_at')
            .eq('article_id', article.id)
            .order('created_at', { ascending: true });

        const results = await Promise.allSettled([likesRequest, ownLikeRequest, commentsRequest]);
        if (requestId !== engagementRequestId) return;

        const errors = [];
        const likesResult = results[0];
        if (likesResult.status === 'fulfilled' && !likesResult.value.error) {
            const likeCount = $('#likeCount');
            if (likeCount) likeCount.textContent = String(likesResult.value.count || 0);
        } else {
            const error = likesResult.status === 'rejected' ? likesResult.reason : likesResult.value.error;
            errors.push(`Likes could not be loaded: ${errorMessage(error)}`);
        }

        const ownLikeResult = results[1];
        if (ownLikeResult.status === 'fulfilled' && !ownLikeResult.value.error) {
            const likeButton = $('#likeButton');
            if (likeButton) likeButton.setAttribute('aria-pressed', String(Boolean(ownLikeResult.value.data)));
        } else {
            const error = ownLikeResult.status === 'rejected' ? ownLikeResult.reason : ownLikeResult.value.error;
            errors.push(`Your like status could not be loaded: ${errorMessage(error)}`);
        }

        const commentsResult = results[2];
        if (commentsResult.status === 'fulfilled' && !commentsResult.value.error) {
            const comments = commentsResult.value.data;
            if (!Array.isArray(comments)) {
                errors.push(`Comments could not be loaded: ${networkErrorMessage}`);
            } else {
                const commentCount = $('#commentCount');
                const headingCount = $('#commentsHeadingCount');
                if (commentCount) commentCount.textContent = String(comments.length);
                if (headingCount) headingCount.textContent = `(${comments.length})`;
                renderComments(comments);
            }
        } else {
            const error = commentsResult.status === 'rejected' ? commentsResult.reason : commentsResult.value.error;
            errors.push(`Comments could not be loaded: ${errorMessage(error)}`);
        }

        setEngagementStatus(errors.join(' '), errors.length > 0);
        if (errors.length) console.error('Loading article engagement failed:', errors);
        return errors.length === 0;
    };

    const deleteComment = async (comment, button) => {
        if (!currentUser || comment.user_id !== currentUser.id) return;
        button.disabled = true;
        try {
            const { error } = await client
                .from('article_comments')
                .delete()
                .eq('article_id', currentArticle.id)
                .eq('user_id', currentUser.id)
                .eq('body', comment.body)
                .eq('created_at', comment.created_at);
            if (error) throw error;
            if (await loadEngagement()) setEngagementStatus('Your comment was deleted.');
        } catch (error) {
            button.disabled = false;
            setEngagementStatus(`Your comment could not be deleted: ${errorMessage(error)}`, true);
            console.error('Deleting article comment failed:', error);
        }
    };

    const postComment = async (event) => {
        event.preventDefault();
        if (!currentUser) {
            window.location.href = articleSignInUrl();
            return;
        }
        const bodyInput = $('#commentBody');
        const submitButton = $('#commentSubmit');
        if (!bodyInput || !submitButton || !currentArticle || !client) return;
        const body = bodyInput.value.trim();
        if (!body) {
            bodyInput.focus();
            return;
        }

        submitButton.disabled = true;
        try {
            const { error } = await client.from('article_comments').insert({
                article_id: currentArticle.id,
                user_id: currentUser.id,
                author_name: accountDisplayName(currentUser),
                body
            });
            if (error) throw error;
            bodyInput.value = '';
            if (await loadEngagement()) setEngagementStatus('Your comment was posted.');
        } catch (error) {
            setEngagementStatus(`Your comment could not be posted: ${errorMessage(error)}`, true);
            console.error('Posting article comment failed:', error);
        } finally {
            submitButton.disabled = false;
        }
    };

    const toggleLike = async () => {
        if (!currentUser) {
            showSignInPrompt();
            return;
        }
        const button = $('#likeButton');
        if (!button || !currentArticle || !client) return;
        button.disabled = true;
        const isLiked = button.getAttribute('aria-pressed') === 'true';
        try {
            const result = isLiked
                ? await client
                    .from('article_likes')
                    .delete()
                    .eq('article_id', currentArticle.id)
                    .eq('user_id', currentUser.id)
                : await client.from('article_likes').insert({
                    article_id: currentArticle.id,
                    user_id: currentUser.id
                });
            if (result.error) throw result.error;
            if (await loadEngagement()) {
                setEngagementStatus(isLiked ? 'Like removed.' : 'You liked this article.');
            }
        } catch (error) {
            setEngagementStatus(`Your like could not be updated: ${errorMessage(error)}`, true);
            console.error('Updating article like failed:', error);
        } finally {
            button.disabled = false;
        }
    };

    const copyArticleLink = async (url) => {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(url);
            return;
        }
        const input = document.createElement('textarea');
        input.value = url;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.append(input);
        input.select();
        const copied = document.execCommand('copy');
        input.remove();
        if (!copied) throw new Error('Clipboard access is unavailable in this browser.');
    };

    const shareArticle = async () => {
        const url = articleShareUrl(currentArticle);
        const title = currentArticle.title || 'The Sky Nation article';
        if (typeof navigator.share === 'function' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
            try {
                await navigator.share({ title, text: title, url });
                setEngagementStatus('Article shared.');
                return;
            } catch (error) {
                if (error && error.name === 'AbortError') return;
                console.warn('Native article sharing failed; trying clipboard fallback:', error);
            }
        }

        try {
            await copyArticleLink(url);
            setEngagementStatus('Link copied!');
        } catch (error) {
            setEngagementStatus(`The article link could not be copied: ${errorMessage(error)}`, true);
            console.error('Copying article link failed:', error);
        }
    };

    const configureShareLinks = () => {
        const url = articleShareUrl(currentArticle);
        const title = currentArticle.title || 'The Sky Nation article';
        const shareText = `${title} ${url}`;
        $('#whatsappShare').href = `https://wa.me/254707668915?text=${encodeURIComponent(shareText)}`;
        $('#xShare').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`;
        $('#facebookShare').href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
    };

    const loadRelated = async (article, cachedPreviews) => {
        let data = cachedPreviews;
        if (!Array.isArray(data)) {
            const result = await client.rpc('get_public_article_previews');
            if (result.error) throw result.error;
            data = result.data;
        }
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        const relatedStories = $('#relatedStories');
        relatedStories.replaceChildren();
        const latestItems = data.map((item) => ({
            id: item.id,
            title: item.title,
            category: item.category,
            image_url: item.image_url,
            created_at: item.created_at
        }))
            .filter((item) => String(item.id) !== String(article.id))
            .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime());
        const category = String(article.category || '').toLowerCase();
        const relatedItems = [
            ...latestItems.filter((item) => String(item.category || '').toLowerCase() === category),
            ...latestItems.filter((item) => String(item.category || '').toLowerCase() !== category)
        ].slice(0, 6);
        if (!relatedItems.length) return;
        relatedItems.forEach((item) => {
            const card = document.createElement('a');
            card.className = 'related-card';
            card.href = articleUrl(item);
            const imageWrap = makeElement('div', undefined, 'related-image');
            const imageUrl = safeImageUrl(item.image_url);
            const image = document.createElement('img');
            image.src = imageUrl || '/article-image-placeholder.svg';
            image.alt = imageUrl
                ? `Illustrative image for ${item.title || 'news story'}`
                : 'The Sky Nation';
            image.loading = 'lazy';
            image.decoding = 'async';
            image.addEventListener('error', () => {
                if (image.dataset.fallbackApplied) return;
                image.dataset.fallbackApplied = 'true';
                image.alt = 'The Sky Nation';
                image.src = '/article-image-placeholder.svg';
            }, { once: true });
            imageWrap.append(image);
            const copy = makeElement('div', undefined, 'related-copy');
            copy.append(makeElement('span', item.category || 'News', 'related-category'));
            copy.append(makeElement('h3', item.title || 'Untitled story'));
            card.append(imageWrap, copy);
            relatedStories.append(card);
        });
        relatedSection.hidden = false;
    };

    const appendArticleVideo = (container, value) => {
        let url;
        try {
            url = new URL(String(value || ''));
        } catch (error) {
            return;
        }
        if (url.protocol !== 'https:' && url.protocol !== 'http:') return;

        const videoFrame = makeElement('div', undefined, 'article-video');
        const youtubeMatch = url.hostname === 'youtu.be'
            ? url.pathname.match(/^\/([A-Za-z0-9_-]{11})/)
            : url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/);
        const youtubeId = youtubeMatch
            ? youtubeMatch[1]
            : url.hostname === 'www.youtube.com' || url.hostname === 'youtube.com'
                ? url.searchParams.get('v')
                : null;
        if (youtubeId && /^[A-Za-z0-9_-]{11}$/.test(youtubeId)) {
            const iframe = document.createElement('iframe');
            iframe.src = `https://www.youtube-nocookie.com/embed/${youtubeId}`;
            iframe.title = `${currentArticle.title || 'The Sky Nation video'}`;
            iframe.loading = 'lazy';
            iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
            iframe.allowFullscreen = true;
            videoFrame.append(iframe);
            container.append(videoFrame);
            return;
        }

        if (/\.(?:mp4|webm|ogg)$/i.test(url.pathname)) {
            const video = document.createElement('video');
            video.src = url.href;
            video.controls = true;
            video.preload = 'metadata';
            videoFrame.append(video);
            container.append(videoFrame);
            return;
        }

        const link = makeElement('a', 'Watch video', 'article-video-link');
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        container.append(link);
    };

    const renderArticleHeader = (article) => {
        $('#storyCategory').textContent = article.category || 'News';
        $('#storyTitle').textContent = article.title || 'Untitled story';
        const publishedAt = article.published_at || article.created_at;
        $('#storyMeta').textContent = `Published: ${formatDate(publishedAt)} | By: ${normalizeAuthor(article.author_name || article.author)}`;
        $('#viewCount').textContent = `Views: ${Number(article.views) || 0}`;
        document.title = `${article.title || 'Article'} | The Sky Nation`;

        const imageUrl = article.image_url;
        const figure = $('#storyImage');
        if (imageUrl) {
            let parsed;
            try {
                parsed = new URL(imageUrl, window.location.href);
            } catch (error) {
                parsed = null;
            }
            if (parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) {
                let image = figure.querySelector('#article-image');
                if (!image || image.src !== parsed.href) {
                    figure.replaceChildren();
                    image = document.createElement('img');
                    image.id = 'article-image';
                    image.src = parsed.href;
                    image.addEventListener('error', () => {
                        if (image.dataset.fallbackApplied) return;
                        image.dataset.fallbackApplied = 'true';
                        image.alt = 'The Sky Nation';
                        image.src = '/article-image-placeholder.svg';
                    }, { once: true });
                    figure.append(image);
                }
                image.alt = `Illustrative image for ${article.title || 'news story'}`;
                image.loading = 'eager';
                image.decoding = 'async';
                image.fetchPriority = 'high';
            } else {
                const fallbackImage = document.createElement('img');
                fallbackImage.id = 'article-image';
                fallbackImage.src = '/article-image-placeholder.svg';
                fallbackImage.alt = 'The Sky Nation';
                figure.replaceChildren(fallbackImage);
            }
        } else {
            const fallbackImage = document.createElement('img');
            fallbackImage.id = 'article-image';
            fallbackImage.src = '/article-image-placeholder.svg';
            fallbackImage.alt = 'The Sky Nation';
            figure.replaceChildren(fallbackImage);
        }
    };

    const renderArticleSkeleton = (article) => {
        renderArticleHeader(article);
        const content = $('#storyContent');
        const skeleton = document.createElement('div');
        skeleton.className = 'article-body-skeleton';
        skeleton.setAttribute('aria-label', 'Loading article text');
        skeleton.setAttribute('role', 'status');
        [100, 94, 88, 52].forEach((width) => {
            const line = document.createElement('span');
            line.style.width = `${width}%`;
            skeleton.append(line);
        });
        readerGate.hidden = true;
        content.replaceChildren(skeleton);
        story.hidden = false;
        fullArticleDisplayed = false;
    };

    const renderArticle = (article, contentText, previewOnly) => {
        renderArticleHeader(article);

        const content = $('#storyContent');
        content.replaceChildren();
        if (previewOnly) {
            const teaser = firstSentence(contentText);
            content.append(makeElement('p', teaser || 'A preview is not available for this article.'));
            readerGate.replaceChildren(makeSubscriptionChoiceCard(true));
            readerGate.hidden = false;
            content.append(readerGate);
            fullArticleDisplayed = false;
        } else {
            if (currentArticle.content_type === 'video' && currentArticle.video_url) {
                appendArticleVideo(content, currentArticle.video_url);
            }
            appendArticleBody(content, contentText);
            if (!content.childElementCount) content.append(makeElement('p', 'No article text has been published.'));
            readerGate.hidden = true;
            fullArticleDisplayed = true;
            if (!currentArticle.is_premium) content.append(makeSubscriptionChoiceCard(false));
        }

        story.hidden = false;
    };

    const startArticleAccessPolling = () => {
        if (articleAccessPoll !== null) return;
        articleAccessPoll = window.setInterval(() => {
            if (!document.hidden) refreshArticleAccess();
        }, 3000);
    };

    const showArticlePreview = async (article = currentArticle) => {
        currentArticle = article;
        articlePreview = String(article.preview || article.summary || '');
        renderArticle(currentArticle, articlePreview, true);
        setStatus('', false);
        if (currentArticle.is_premium && !premiumPlanPrompted) {
            premiumPlanPrompted = true;
            openPremiumPlanModal();
        }
        startArticleAccessPolling();
    };

    const countArticleView = async (article) => {
        if (articleViewCounted) return;
        articleViewCounted = true;
        const { data: updatedViews, error: viewError } = await client.rpc('increment_article_views', {
            p_article_id: String(article.id)
        });
        if (String(currentArticle && currentArticle.id) !== String(article.id)) return;
        if (viewError) {
            $('#viewCount').textContent = `Views: ${Number(article.views) || 0}`;
            setStatus(`Article loaded, but its view counter could not be updated: ${viewError.message}`, true);
        } else if (updatedViews !== null && updatedViews !== undefined) {
            $('#viewCount').textContent = `Views: ${updatedViews}`;
        }
    };

    const loadFullArticle = async (article = currentArticle) => {
        const { data: content, error: contentError } = await client.rpc(
            'get_article_content',
            { p_article_id: String(article.id) }
        );
        if (contentError) throw contentError;
        if (String(currentArticle && currentArticle.id) !== String(article.id)) return;
        const resolvedArticle = currentArticle || article;
        renderArticle(resolvedArticle, content, false);
        if (!resolvedArticle.is_premium) saveFullArticle(resolvedArticle, content);
        setStatus('', false);
        if (articleAccessPoll !== null) {
            window.clearInterval(articleAccessPoll);
            articleAccessPoll = null;
        }
        countArticleView(resolvedArticle).catch((error) => {
            setStatus(`Article loaded, but its view counter could not be updated: ${errorMessage(error)}`, true);
            console.error('Updating the article view counter failed:', error);
        });
    };

    const loadPremiumArticle = async (article = currentArticle) => {
        const { data: canRead, error } = await client.rpc('can_read_all_articles');
        if (error) throw error;
        if (String(currentArticle && currentArticle.id) !== String(article.id)) return;
        if (canRead === true) {
            const cachedArticle = readFullArticle(article);
            if (cachedArticle) {
                const resolvedArticle = currentArticle || article;
                renderArticle(resolvedArticle, cachedArticle.content, false);
                setStatus('', false);
                if (articleAccessPoll !== null) {
                    window.clearInterval(articleAccessPoll);
                    articleAccessPoll = null;
                }
                countArticleView(resolvedArticle).catch((countError) => {
                    setStatus(`Article loaded, but its view counter could not be updated: ${errorMessage(countError)}`, true);
                    console.error('Updating the article view counter failed:', countError);
                });
                return;
            }
            await loadFullArticle(article);
            return;
        }
        await showArticlePreview(article);
    };

    const refreshArticleAccess = async () => {
        if (!client || !currentArticle) return;
        if (!currentArticle.is_premium) return;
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
                await showArticlePreview();
            }
        } catch (error) {
            if (error && error.code === '42501' && currentArticle && !fullArticleDisplayed) {
                await showArticlePreview();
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

    const getArticleRoute = () => {
        const params = new URLSearchParams(window.location.search);
        const id = params.get('id');
        const pathMatch = window.location.pathname.match(/\/article\/([^/]+)\/?$/);
        let slug = params.get('slug');
        if (!slug && pathMatch) {
            try {
                slug = decodeURIComponent(pathMatch[1]);
            } catch (error) {
                slug = pathMatch[1];
            }
        }
        if (slug) slug = slug.toLowerCase();
        return { id, slug };
    };

    const fetchArticlePreview = async (route, cachedArticle, preloadedPreviews) => {
        const id = route.id || (cachedArticle && cachedArticle.id);
        let previews = null;
        if (id) {
            const { data, error } = await client.rpc(
                'get_public_article_previews',
                { p_article_id: id }
            );
            if (error) throw error;
            previews = data;
        }
        if ((!Array.isArray(previews) || !previews.length) && route.slug) {
            let data = preloadedPreviews;
            if (!Array.isArray(data)) {
                const result = await client.rpc('get_public_article_previews');
                if (result.error) throw result.error;
                data = result.data;
            }
            if (!Array.isArray(data)) throw new Error(networkErrorMessage);
            const visibleArticle = data.find((item) => articleSlug(item) === route.slug) || null;
            if (visibleArticle) previews = [visibleArticle];
        }
        if ((!Array.isArray(previews) || !previews.length) && route.slug) {
            let offset = 0;
            const pageSize = 500;
            let matchingArticle = null;
            while (!matchingArticle) {
                const { data, error } = await client
                    .from('articles')
                    .select('id,title')
                    .order('created_at', { ascending: false })
                    .range(offset, offset + pageSize - 1);
                if (error) throw error;
                if (!Array.isArray(data)) throw new Error(networkErrorMessage);
                matchingArticle = data.find((article) => articleSlug(article) === route.slug) || null;
                if (matchingArticle || data.length < pageSize) break;
                offset += pageSize;
            }
            if (!matchingArticle) {
                throw new Error('This article could not be found or is no longer available.');
            }
            const { data, error } = await client.rpc(
                'get_public_article_previews',
                { p_article_id: String(matchingArticle.id) }
            );
            if (error) throw error;
            previews = data;
        }
        if (!Array.isArray(previews) || !previews.length) {
            throw new Error('This article could not be found or is no longer available.');
        }
        return normalizeArticlePreview(previews[0], route.slug);
    };

    const prepareArticle = (article, showSkeleton = false) => {
        currentArticle = normalizeArticlePreview(article);
        window.history.replaceState(null, '', articleUrl(currentArticle));
        const canonicalLink = document.querySelector('link[rel="canonical"]');
        if (canonicalLink) canonicalLink.href = new URL(articleUrl(currentArticle), window.location.origin).href;
        configureArticleSignInLinks();
        articlePreview = String(currentArticle.preview || currentArticle.summary || '');
        $('#commentsSection').hidden = false;
        configureShareLinks();
        saveArticlePreview(currentArticle);
        if (showSkeleton) renderArticleSkeleton(currentArticle);
        else if (!story.hidden) renderArticleHeader(currentArticle);
        setStatus('', false);
    };

    const showRelatedError = (error) => {
        relatedSection.hidden = false;
        $('#relatedStories').replaceChildren(makeElement(
            'p',
            normalizeUserMessage(`Related stories could not be loaded: ${errorMessage(error)}`),
            'data-status'
        ));
    };

    const loadArticleTasks = async (article, relatedRequest = loadRelated(article)) => {
        const bodyRequest = article.is_premium
            ? loadPremiumArticle(article)
            : loadFullArticle(article);
        const results = await Promise.allSettled([
            bodyRequest,
            relatedRequest,
            loadEngagement(article)
        ]);
        if (results[0].status === 'rejected') {
            const error = results[0].reason;
            if (article.is_premium && error && error.code === '42501') {
                await showArticlePreview(currentArticle || article);
            } else if (!fullArticleDisplayed) {
                setStatus(errorMessage(error), true);
                console.error('Loading the article body failed:', error);
            } else {
                console.warn('Article revalidation failed; keeping cached content visible:', error);
            }
        }
        if (results[1].status === 'rejected') {
            showRelatedError(results[1].reason);
            console.error('Loading related stories failed:', results[1].reason);
        }
    };

    const loadArticle = async () => {
        await requireClient();
        const route = getArticleRoute();
        if (!route.id && !route.slug) throw new Error('No article ID or headline slug was provided in the link.');

        if (currentArticle) {
            const cachedArticle = currentArticle;
            const previewRequest = fetchArticlePreview(route, cachedArticle).then((article) => {
                prepareArticle(article);
                return article;
            });
            const bodyRequest = cachedArticle.is_premium
                ? loadPremiumArticle(cachedArticle)
                : loadFullArticle(cachedArticle);
            const results = await Promise.allSettled([
                previewRequest,
                loadRelated(cachedArticle),
                loadEngagement(cachedArticle),
                bodyRequest
            ]);
            if (results[0].status === 'rejected') {
                console.warn('Revalidating the cached article preview failed:', results[0].reason);
            }
            const refreshedArticle = results[0].status === 'fulfilled'
                ? results[0].value
                : cachedArticle;
            if (results[0].status === 'fulfilled') {
                const articleChanged = String(refreshedArticle.id) !== String(cachedArticle.id);
                const premiumStateChanged = refreshedArticle.is_premium !== cachedArticle.is_premium;
                if (articleChanged || premiumStateChanged) await loadArticleTasks(refreshedArticle);
            }
            if (results[1].status === 'rejected') showRelatedError(results[1].reason);
            if (results[3].status === 'rejected') {
                const error = results[3].reason;
                if (refreshedArticle.is_premium && error && error.code === '42501') {
                    await showArticlePreview(refreshedArticle);
                } else if (!fullArticleDisplayed) {
                    setStatus(errorMessage(error), true);
                    console.error('Revalidating cached article content failed:', error);
                } else {
                    console.warn('Cached article content remains visible after a failed refresh:', error);
                }
            }
            return;
        }

        const relatedDataRequest = client.rpc('get_public_article_previews').then((result) => {
            if (result.error) throw result.error;
            if (!Array.isArray(result.data)) throw new Error(networkErrorMessage);
            return result.data;
        });
        const articleRequest = route.id
            ? fetchArticlePreview(route, null)
            : relatedDataRequest.then((previews) => fetchArticlePreview(route, null, previews));
        const [articleResult, relatedResult] = await Promise.allSettled([articleRequest, relatedDataRequest]);
        if (articleResult.status === 'rejected') throw articleResult.reason;
        const article = articleResult.value;
        prepareArticle(article, true);
        const relatedRequest = relatedResult.status === 'fulfilled'
            ? loadRelated(article, relatedResult.value)
            : Promise.reject(relatedResult.reason);
        await loadArticleTasks(article, relatedRequest);
    };

    const year = $('#year');
    if (year) year.textContent = String(new Date().getFullYear());
    setupPolicyModals();
    const initialRoute = getArticleRoute();
    const cachedPreview = readArticlePreview(initialRoute);
    if (cachedPreview) {
        const cachedFullArticle = readFullArticle(cachedPreview);
        prepareArticle(cachedPreview, !cachedFullArticle || cachedPreview.is_premium);
        if (cachedFullArticle && !cachedPreview.is_premium) {
            renderArticle(currentArticle, cachedFullArticle.content, false);
            setStatus('', false);
        }
    }

    updateCommentComposer();
    const likeButton = $('#likeButton');
    const commentButton = $('#commentButton');
    const commentsSection = $('#commentsSection');
    const commentForm = $('#commentForm');
    const shareButton = $('#shareButton');
    if (likeButton) likeButton.addEventListener('click', toggleLike);
    if (commentButton && commentsSection) {
        commentButton.addEventListener('click', () => {
            commentsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }
    if (commentForm) commentForm.addEventListener('submit', postComment);
    if (shareButton) shareButton.addEventListener('click', shareArticle);

    requireClient().then(() => {
        client.auth.getUser().then(({ data, error }) => {
            if (error) throw error;
            currentUser = data.user || null;
            updateCommentComposer();
            loadEngagement();
            return updateAccountStatusBadge(currentUser);
        }).catch((error) => {
            console.error('Restoring article-page account status failed:', error);
        });
        client.auth.onAuthStateChange((_event, session) => {
            currentUser = session && session.user ? session.user : null;
            updateAccountStatusBadge(currentUser);
            loadEngagement();
            refreshArticleAccess();
        });
        window.addEventListener('focus', refreshAccountStatus);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) refreshAccountStatus();
        });
        loadArticle().catch((error) => {
            if (!currentArticle || !fullArticleDisplayed) setStatus(errorMessage(error), true);
            console.error('Loading article failed:', error);
        });
    }).catch((error) => {
        if (!currentArticle || !fullArticleDisplayed) setStatus(errorMessage(error), true);
        console.error('Initializing the article page failed:', error);
    });
})().catch(() => {
    const status = document.querySelector('#articleStatus');
    const story = document.querySelector('#story');
    if (status && (!story || story.hidden)) {
        status.textContent = 'Network error, please refresh.';
        status.hidden = false;
        status.dataset.state = 'error';
    }
});
