(async () => {
    'use strict';

    await (window.skyNationSupabaseReady || Promise.resolve());
    const client = window.skyNationSupabase;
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
    const networkFailurePattern = /failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|failed to send (?:a )?request to the edge function|supabase|sdk|edge function|database (?:is )?(?:unreachable|connection|request|fetch)|functionsfetcherror|err_network|err_connection|internetdisconnected|econn(?:reset|refused|aborted)|etimedout|enotfound|eai_again|connection (?:refused|reset|timed out|failed|lost)|(?:request )?timed out|offline/i;

    const normalizeUserMessage = (message) => {
        const text = String(message || '');
        return text === networkErrorMessage || networkFailurePattern.test(text)
            ? networkErrorMessage
            : text;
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
        if (adminPortalLink) {
            adminPortalLink.hidden = String(user && user.email || '').trim().toLowerCase() !== 'naibeisamwel19@gmail.com';
        }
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
            premium ? 'Choose Your Subscription Plan' : 'Support The Sky Nation'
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
        const donation = document.createElement('section');
        donation.className = 'subscription-donation';
        donation.append(makeElement('h3', 'Support / Donation'));
        donation.append(makeElement('p', 'Make a one-time contribution to support independent journalism.'));
        const donationLink = makeElement('a', 'Donate — $25.00 USD / Ksh 1,500');
        donationLink.href = '/?subscribe=1&donate=1';
        donation.append(donationLink);
        card.insertBefore(donation, methodPanels[0]);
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
        statusElement.replaceChildren();
        statusElement.textContent = normalizeUserMessage(message);
        if (isError) statusElement.dataset.state = 'error';
        else delete statusElement.dataset.state;
    };

    const showSignInPrompt = () => {
        const statusElement = $('#engagementStatus');
        statusElement.replaceChildren(document.createTextNode('Please sign in to like this article. '));
        const link = makeElement('a', 'Sign in');
        link.href = articleSignInUrl();
        statusElement.append(link);
        delete statusElement.dataset.state;
    };

    const updateCommentComposer = () => {
        $('#commentForm').hidden = !currentUser;
        $('#commentSignIn').hidden = Boolean(currentUser);
    };

    const renderComments = (comments) => {
        const list = $('#commentList');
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

    const loadEngagement = async () => {
        if (!client || !currentArticle) return false;
        const requestId = ++engagementRequestId;
        updateCommentComposer();

        const likesRequest = client
            .from('article_likes')
            .select('article_id', { count: 'exact', head: true })
            .eq('article_id', currentArticle.id);
        const ownLikeRequest = currentUser
            ? client
                .from('article_likes')
                .select('article_id')
                .eq('article_id', currentArticle.id)
                .eq('user_id', currentUser.id)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null });
        const commentsRequest = client
            .from('article_comments')
            .select('article_id,user_id,author_name,body,created_at')
            .eq('article_id', currentArticle.id)
            .order('created_at', { ascending: true });

        const results = await Promise.allSettled([likesRequest, ownLikeRequest, commentsRequest]);
        if (requestId !== engagementRequestId) return;

        const errors = [];
        const likesResult = results[0];
        if (likesResult.status === 'fulfilled' && !likesResult.value.error) {
            $('#likeCount').textContent = String(likesResult.value.count || 0);
        } else {
            const error = likesResult.status === 'rejected' ? likesResult.reason : likesResult.value.error;
            errors.push(`Likes could not be loaded: ${errorMessage(error)}`);
        }

        const ownLikeResult = results[1];
        if (ownLikeResult.status === 'fulfilled' && !ownLikeResult.value.error) {
            $('#likeButton').setAttribute('aria-pressed', String(Boolean(ownLikeResult.value.data)));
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
                $('#commentCount').textContent = String(comments.length);
                $('#commentsHeadingCount').textContent = `(${comments.length})`;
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
        const body = $('#commentBody').value.trim();
        if (!body) {
            $('#commentBody').focus();
            return;
        }

        const submitButton = $('#commentSubmit');
        submitButton.disabled = true;
        try {
            const { error } = await client.from('article_comments').insert({
                article_id: currentArticle.id,
                user_id: currentUser.id,
                author_name: accountDisplayName(currentUser),
                body
            });
            if (error) throw error;
            $('#commentBody').value = '';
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

    const loadRelated = async (article) => {
        const { data, error } = await client.rpc('get_public_article_previews');
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        const relatedStories = $('#relatedStories');
        relatedStories.replaceChildren();
        const latestItems = [...data]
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
            if (imageUrl) {
                const image = document.createElement('img');
                image.src = imageUrl;
                image.alt = `Illustrative image for ${item.title || 'news story'}`;
                image.loading = 'lazy';
                imageWrap.append(image);
            } else {
                imageWrap.append(makeElement('span', 'Image unavailable'));
            }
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

    const showArticlePreview = async () => {
        renderArticle(currentArticle, articlePreview, true);
        setStatus('', false);
        if (currentArticle.is_premium && !premiumPlanPrompted) {
            premiumPlanPrompted = true;
            openPremiumPlanModal();
        }
        startArticleAccessPolling();
        try {
            await loadRelated(currentArticle);
        } catch (error) {
            relatedSection.hidden = false;
            $('#relatedStories').replaceChildren(makeElement(
                'p',
                normalizeUserMessage(`Related stories could not be loaded: ${errorMessage(error)}`),
                'data-status'
            ));
        }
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
            $('#relatedStories').replaceChildren(makeElement('p', normalizeUserMessage(`Related stories could not be loaded: ${errorMessage(error)}`), 'data-status'));
        }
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

    const loadArticle = async () => {
        if (!client) throw new Error(networkErrorMessage);
        const params = new URLSearchParams(window.location.search);
        const id = params.get('id');
        const pathMatch = window.location.pathname.match(/^\/article\/([^/]+)\/?$/);
        let slug = params.get('slug');
        if (!slug && pathMatch) {
            try {
                slug = decodeURIComponent(pathMatch[1]);
            } catch (error) {
                slug = pathMatch[1];
            }
        }
        if (slug) slug = slug.toLowerCase();
        if (!id && !slug) throw new Error('No article ID or headline slug was provided in the link.');

        let previews = null;
        if (id) {
            const { data, error } = await client.rpc(
                'get_public_article_previews',
                { p_article_id: id }
            );
            if (error) throw error;
            previews = data;
        }
        if ((!Array.isArray(previews) || !previews.length) && slug) {
            const { data, error } = await client.rpc('get_public_article_previews');
            if (error) throw error;
            if (!Array.isArray(data)) throw new Error(networkErrorMessage);
            const visibleArticle = data.find((item) => articleSlug(item) === slug) || null;
            if (visibleArticle) previews = [visibleArticle];
        }
        if ((!Array.isArray(previews) || !previews.length) && slug) {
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
                matchingArticle = data.find((article) => articleSlug(article) === slug) || null;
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
        currentArticle = previews[0];
        window.history.replaceState(null, '', articleUrl(currentArticle));
        const canonicalLink = document.querySelector('link[rel="canonical"]');
        if (canonicalLink) canonicalLink.href = new URL(articleUrl(currentArticle), window.location.origin).href;
        configureArticleSignInLinks();
        articlePreview = String(currentArticle.preview || '');
        $('#commentsSection').hidden = false;
        configureShareLinks();
        await loadEngagement();
        if (!currentArticle.is_premium) {
            await loadFullArticle();
            return;
        }
        const { data: canRead, error: accessError } = await client.rpc('can_read_all_articles');
        if (accessError) throw accessError;
        if (canRead === true) {
            try {
                await loadFullArticle();
            } catch (error) {
                if (error && error.code === '42501') {
                    await showArticlePreview();
                    return;
                }
                throw error;
            }
            return;
        }
        await showArticlePreview();
    };

    $('#year').textContent = String(new Date().getFullYear());
    setupPolicyModals();
    if (!client) {
        setStatus(networkErrorMessage, true);
    } else {
        $('#likeButton').addEventListener('click', toggleLike);
        $('#commentButton').addEventListener('click', () => {
            $('#commentsSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        $('#commentForm').addEventListener('submit', postComment);
        $('#shareButton').addEventListener('click', shareArticle);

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
            setStatus(errorMessage(error), true);
            console.error('Loading article failed:', error);
        });
    }
})().catch(() => {
    const status = document.querySelector('#articleStatus');
    if (status) {
        status.textContent = 'Network error, please refresh.';
        status.hidden = false;
        status.dataset.state = 'error';
    }
});
