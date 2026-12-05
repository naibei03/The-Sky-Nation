(async () => {
    'use strict';

    let client = window.skyNationSupabase || null;
    const $ = (selector, context = document) => context.querySelector(selector);
    const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));
    const homepageStatus = $('#homepageStatus');
    const showcaseViewport = $('#showcaseViewport');
    const showcaseSlide = $('#showcaseSlide');
    const showcaseDots = $('#showcaseDots');
    const latestShowcase = $('#latestShowcase');
    const highlightsSection = $('#topHighlights');
    const highlightsContainer = $('#highlightsContainer');
    const archiveSection = $('#newsArchive');
    const archiveContainer = $('#archiveContainer');
    const archiveButton = $('#browseAllNews');
    const breakingNews = $('#breakingNews');
    const breakingNewsLink = $('#breakingNewsLink');
    const breakingNewsCopy = $('#breakingNewsCopy');
    const currentCategory = $('#currentCategory');
    const loginButton = $('#loginBtn');
    const signUpButton = $('#signUpBtn');
    const adminPortalLink = $('#adminPortalLink');
    const accountStatusBadge = $('#accountStatusBadge');
    const accountStatusText = $('#accountStatusText');
    const accountStatusVerified = $('#accountStatusVerified');
    const subscribeButton = $('#subscribeBtn');
    const loginMessage = $('#loginMessage');
    const topicMessage = $('#topicMessage');
    const submitTopicButton = $('#submitTopicButton');
    const subscriptionMessage = $('#subscriptionMessage');
    const storySubmissionMessage = $('#storySubmissionMessage');
    const submitStoryForm = $('#storySubmissionForm');
    const submitStorySaveButton = $('#submitStoryButton');
    const modals = {
        subscribe: $('#subscribeModal'),
        login: $('#loginModal'),
        forgotPassword: $('#forgotPasswordModal'),
        postTopic: $('#postTopicModal'),
        storySubmission: $('#storySubmissionModal'),
        about: $('#aboutModal'),
        editorial: $('#editorialModal'),
        contact: $('#contactModal'),
        privacy: $('#privacyModal'),
        cookies: $('#cookiesModal'),
        terms: $('#termsModal')
    };

    const homepageArticlesCacheKey = 'skyNation.homepageArticles.v1';
    const readHomepageArticlesCache = () => {
        try {
            const cached = JSON.parse(sessionStorage.getItem(homepageArticlesCacheKey) || 'null');
            if (!cached || cached.version !== 1 || !Array.isArray(cached.articles)) return null;
            if (!cached.articles.every((article) => article && typeof article === 'object' && article.id !== undefined)) {
                return null;
            }
            return cached.articles;
        } catch (error) {
            console.warn('Could not read cached homepage articles:', error);
            return null;
        }
    };
    const cacheHomepageArticles = (items) => {
        try {
            sessionStorage.setItem(homepageArticlesCacheKey, JSON.stringify({
                version: 1,
                articles: items
            }));
        } catch (error) {
            console.warn('Could not cache homepage articles:', error);
        }
    };
    const cachedHomepageArticles = readHomepageArticlesCache();
    let articles = [];
    let activeCategory = 'news';
    let spotlightStories = [];
    let spotlightIndex = 0;
    let spotlightTransitionTimer = null;
    let spotlightTransitionId = 0;
    let spotlightPaused = false;
    let spotlightTouchStartX = null;
    let archiveExpanded = false;
    let activeUser = null;
    let authMode = 'login';
    let pendingTopic = false;
    let pendingSubscribe = false;
    let pendingStory = false;
    let pendingConfirmationRedirect = null;
    let storyRefreshInProgress = false;
    let registrationFeeDue = true;
    let accountStatusRequestId = 0;
    let accountAccessRequestId = 0;
    let promptedSubscriptionUserId = null;
    const networkErrorMessage = 'Network error, please refresh.';
    const networkFailurePattern = /failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|failed to send (?:a )?request to the edge function|supabase|sdk|edge function|database (?:is )?(?:unreachable|connection|request|fetch)|functionsfetcherror|err_network|err_connection|internetdisconnected|econn(?:reset|refused|aborted)|etimedout|enotfound|eai_again|connection (?:refused|reset|timed out|failed|lost)|(?:request )?timed out|offline/i;

    const normalizeUserMessage = (message) => {
        const text = String(message || '');
        return text === networkErrorMessage || networkFailurePattern.test(text)
            ? networkErrorMessage
            : text;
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

    const makeElement = (tag, text, className) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        if (className) element.className = className;
        return element;
    };

    const showStatus = (element, message, isError) => {
        if (!element) return;
        element.textContent = normalizeUserMessage(message);
        element.hidden = false;
        if (isError) element.dataset.state = 'error';
        else delete element.dataset.state;
    };

    const clearStatus = (element) => {
        if (!element) return;
        element.textContent = '';
        element.hidden = true;
        delete element.dataset.state;
    };

    const subscriptionPlans = {
        daily: { amount: 19, usdAmount: '0.50', durationDays: 1, label: '1 Day' },
        weekly: { amount: 99, usdAmount: '1.50', durationDays: 7, label: 'Weekly' },
        monthly: { amount: 199, usdAmount: '4.50', durationDays: 30, label: 'Monthly' },
        quarterly: { amount: 399, usdAmount: '7.50', durationDays: 90, label: '3 Months' },
        yearly: { amount: 599, usdAmount: '10.50', durationDays: 365, label: 'Yearly' },
        premium: { amount: 999, usdAmount: '20.00', durationDays: 365, label: 'Premium Articles' }
    };
    const paypalRecipientEmail = 'naibeisamwel19@gmail.com';
    const mpesaPaymentFunction = ['hyper', 'api'].join('-');
    let activePaymentMethod = 'mpesa';

    const submitPayPalCheckout = ({ amount, itemName, email }) => {
        const form = document.createElement('form');
        form.method = 'post';
        form.action = 'https://www.paypal.com/cgi-bin/webscr';
        form.target = '_blank';
        const fields = {
            cmd: '_xclick',
            business: paypalRecipientEmail,
            item_name: itemName,
            amount,
            currency_code: 'USD',
            email,
            no_shipping: '1',
            return: 'https://skynation.co.ke/?paypal=success',
            cancel_return: 'https://skynation.co.ke/?paypal=cancel'
        };
        Object.entries(fields).forEach(([name, value]) => {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = name;
            input.value = String(value);
            form.append(input);
        });
        document.body.append(form);
        form.submit();
        window.setTimeout(() => form.remove(), 1000);
    };

    const showInlineMessage = (element, message, isError) => {
        if (!element) return;
        element.textContent = normalizeUserMessage(message);
        if (isError) element.dataset.state = 'error';
        else delete element.dataset.state;
    };

    const setLoginButton = (user) => {
        if (!loginButton) return;
        loginButton.textContent = user ? 'Sign out' : 'Login';
        loginButton.setAttribute('aria-label', user ? 'Sign out of your account' : 'Log in to your account');
        if (signUpButton) signUpButton.hidden = Boolean(user);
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

    const setSubscribeButtonState = (label, state) => {
        if (!subscribeButton) return;
        subscribeButton.textContent = label;
        subscribeButton.dataset.planState = state;
        subscribeButton.setAttribute('aria-label', label === 'Active Plan' ? 'Your subscription is active' : `${label} subscription`);
    };

    const getAccountAccessStatus = async (userId) => {
        await requireClient();
        const now = new Date().toISOString();
        const [subscriptionResult, adminResult] = await Promise.all([
            client
                .from('subscriptions')
                .select('plan,ends_at')
                .eq('user_id', userId)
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
        return {
            subscription: subscriptionResult.data,
            isAdmin: adminResult.data === true
        };
    };

    const updateAccountStatusBadge = async (user, knownAccess) => {
        const requestId = ++accountStatusRequestId;
        if (adminPortalLink) {
            adminPortalLink.hidden = String(user && user.email || '').trim().toLowerCase() !== 'naibeisamwel19@gmail.com';
        }
        if (!accountStatusBadge || !accountStatusText) return;
        if (!user) {
            accountStatusBadge.hidden = true;
            accountStatusBadge.dataset.state = '';
            accountStatusText.textContent = '';
            if (accountStatusVerified) accountStatusVerified.hidden = true;
            if (subscribeButton) subscribeButton.hidden = false;
            setSubscribeButtonState('Subscribe', 'default');
            return;
        }

        const displayName = accountDisplayName(user);
        accountStatusBadge.hidden = false;
        accountStatusBadge.dataset.state = 'loading';
        accountStatusText.textContent = `${displayName} • Checking plan…`;
        if (accountStatusVerified) accountStatusVerified.hidden = true;
        if (subscribeButton) subscribeButton.hidden = false;
        setSubscribeButtonState('View Plans', 'loading');

        try {
            const access = knownAccess || await getAccountAccessStatus(user.id);
            if (requestId !== accountStatusRequestId || !activeUser || activeUser.id !== user.id) return;

            if (access.isAdmin) {
                accountStatusBadge.dataset.state = 'admin';
                accountStatusText.textContent = `${displayName} • Editorial Admin`;
                if (subscribeButton) subscribeButton.hidden = true;
            } else if (access.subscription) {
                accountStatusBadge.dataset.state = 'active';
                accountStatusText.textContent = `${displayName} • ${subscriptionPlanLabel(access.subscription.plan)} Subscriber`;
                if (accountStatusVerified) accountStatusVerified.hidden = false;
                setSubscribeButtonState('Active Plan', 'active');
            } else {
                accountStatusBadge.dataset.state = 'free';
                accountStatusText.textContent = `${displayName} • Free Reader`;
                setSubscribeButtonState('Upgrade Plan', 'upgrade');
            }
        } catch (error) {
            if (requestId !== accountStatusRequestId) return;
            accountStatusBadge.dataset.state = 'error';
            accountStatusText.textContent = isNetworkFailure(error)
                ? networkErrorMessage
                : `${displayName} • Status unavailable`;
            setSubscribeButtonState('View Plans', 'loading');
            console.error('Checking account subscription status failed:', error);
        }
    };

    const ensurePaidAccountAccess = async (user) => {
        const requestId = ++accountAccessRequestId;
        if (!user) {
            promptedSubscriptionUserId = null;
            updateAccountStatusBadge(null);
            return false;
        }

        try {
            const access = await getAccountAccessStatus(user.id);
            if (requestId !== accountAccessRequestId || !activeUser || activeUser.id !== user.id) return false;
            await updateAccountStatusBadge(user, access);
            if (access.isAdmin || access.subscription) {
                promptedSubscriptionUserId = null;
                return true;
            }

            if (promptedSubscriptionUserId !== user.id) {
                promptedSubscriptionUserId = user.id;
                pendingSubscribe = false;
                showInlineMessage(
                    subscriptionMessage,
                    'Complete your M-Pesa plan payment to verify and unlock your account.',
                    false
                );
                closeAllModals();
                openModal(modals.subscribe);
            }
            return false;
        } catch (error) {
            if (requestId !== accountAccessRequestId) return false;
            if (accountStatusBadge && accountStatusText && activeUser && activeUser.id === user.id) {
                accountStatusBadge.hidden = false;
                accountStatusBadge.dataset.state = 'error';
                accountStatusText.textContent = isNetworkFailure(error)
                    ? networkErrorMessage
                    : `${accountDisplayName(user)} • Status unavailable`;
            }
            showInlineMessage(loginMessage, `Could not verify account access: ${errorMessage(error)}`, true);
            console.error('Checking paid account access failed:', error);
            return false;
        }
    };

    const openModal = (modal) => {
        if (!modal) return;
        modal.classList.add('show');
        modal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        const target = $('input, select, textarea, button', modal);
        if (target) target.focus();
    };

    const closeAllModals = () => {
        Object.values(modals).forEach((modal) => {
            if (!modal) return;
            modal.classList.remove('show');
            modal.setAttribute('aria-hidden', 'true');
        });
        document.body.style.overflow = '';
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

    const articlePreviewPaths = new Map();
    const articleUrl = (article) => {
        const path = `/article/${encodeURIComponent(articleSlug(article))}`;
        articlePreviewPaths.set(path, article);
        return path;
    };

    const saveArticlePreview = (article) => {
        const slug = articleSlug(article);
        const preview = {
            id: article.id || null,
            slug,
            title: article.title || '',
            summary: article.summary || article.preview || '',
            category: article.category || 'News',
            author_name: article.author_name || article.author || 'News Team',
            published_at: article.published_at || article.created_at || '',
            image_url: article.image_url || '',
            video_url: article.video_url || '',
            is_premium: Boolean(article.is_premium)
        };
        try {
            [preview.id, preview.slug].filter(Boolean).forEach((identifier) => {
                sessionStorage.setItem(`skynation_preview_${identifier}`, JSON.stringify(preview));
            });
        } catch (error) {
            console.warn('Could not save the article preview for navigation:', error);
        }
    };

    document.addEventListener('click', (event) => {
        const target = event.target;
        const link = target instanceof Element ? target.closest('a[href]') : null;
        if (!link) return;
        let path;
        try {
            const url = new URL(link.href, window.location.href);
            if (url.origin !== window.location.origin) return;
            path = url.pathname;
        } catch (error) {
            return;
        }
        let slug = path.split('/').filter(Boolean).pop() || '';
        try {
            slug = decodeURIComponent(slug);
        } catch (error) {
            slug = '';
        }
        const article = articlePreviewPaths.get(path)
            || articles.find((item) => articleSlug(item) === slug);
        if (article) saveArticlePreview(article);
    }, true);

    const resolveArticleReturnUrl = (value) => {
        if (!value) return null;
        try {
            const target = new URL(value, window.location.origin);
            if (target.origin !== window.location.origin || !/^\/article(?:\/|$)/.test(target.pathname)) {
                return null;
            }
            return `${target.pathname}${target.search}${target.hash}`;
        } catch (error) {
            return null;
        }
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

    const normalizeKenyanMobile = (value) => {
        const digits = String(value || '').replace(/\D/g, '');
        if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
        if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
        return null;
    };

    const formatTimestamp = (value) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? 'Date unavailable'
            : date.toLocaleString('en-KE', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit'
            });
    };

    const newestFirst = (items) => [...items].sort((a, b) => {
        const aTime = new Date(a.created_at).getTime();
        const bTime = new Date(b.created_at).getTime();
        return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
    });

    const appendCardImage = (container, article, className, loading = 'lazy') => {
        const imageUrl = safeImageUrl(article.image_url);
        if (!imageUrl) {
            container.append(makeElement('span', 'Image unavailable', 'image-placeholder'));
            return;
        }
        const image = document.createElement('img');
        image.className = className;
        image.src = imageUrl;
        image.alt = `Illustrative image for ${article.title || 'news story'}`;
        image.loading = loading;
        image.decoding = 'async';
        if (loading === 'eager') image.fetchPriority = 'high';
        container.append(image);
    };

    const createSpotlightStory = (article) => {
        const link = document.createElement('a');
        link.className = 'spotlight-story';
        link.href = articleUrl(article);
        link.setAttribute('aria-label', `Read story: ${article.title || 'Untitled story'}`);

        const image = makeElement('figure', undefined, 'spotlight-image');
        appendCardImage(image, article, '', 'eager');
        const copy = makeElement('div', undefined, 'spotlight-copy');
        copy.append(makeElement('span', article.category || 'News', 'spotlight-category'));
        copy.append(makeElement('h3', article.title || 'Untitled story'));
        const timestamp = makeElement('time', formatTimestamp(article.created_at), 'spotlight-meta');
        if (article.created_at) timestamp.dateTime = article.created_at;
        copy.append(timestamp);
        copy.append(makeElement('span', 'Read Story →', 'spotlight-read'));
        link.append(image, copy);
        return link;
    };

    const renderSpotlightDots = () => {
        showcaseDots.replaceChildren();
        spotlightStories.forEach((article, index) => {
            const dot = document.createElement('button');
            dot.className = 'showcase-dot';
            dot.type = 'button';
            dot.setAttribute('role', 'tab');
            dot.setAttribute('aria-selected', String(index === spotlightIndex));
            dot.setAttribute('aria-label', `Show story ${index + 1}: ${article.title || 'Untitled story'}`);
            dot.addEventListener('click', () => showSpotlight(index));
            showcaseDots.append(dot);
        });
        const disableControls = spotlightStories.length < 2;
        $('#spotlightPrevious').disabled = disableControls;
        $('#spotlightNext').disabled = disableControls;
    };

    const showSpotlight = (nextIndex, animate = true) => {
        if (!spotlightStories.length) return;
        const index = (nextIndex + spotlightStories.length) % spotlightStories.length;
        if (spotlightTransitionTimer !== null) {
            window.clearTimeout(spotlightTransitionTimer);
            spotlightTransitionTimer = null;
        }
        spotlightIndex = index;
        renderSpotlightDots();

        const transitionId = ++spotlightTransitionId;
        const paint = () => {
            if (transitionId !== spotlightTransitionId) return;
            showcaseSlide.replaceChildren(createSpotlightStory(spotlightStories[spotlightIndex]));
            showcaseSlide.className = animate ? 'spotlight-slide is-entering' : 'spotlight-slide';
            if (animate) {
                window.requestAnimationFrame(() => {
                    window.requestAnimationFrame(() => {
                        if (transitionId === spotlightTransitionId) showcaseSlide.classList.remove('is-entering');
                    });
                });
            }
        };

        if (animate && showcaseSlide.firstElementChild) {
            showcaseSlide.classList.remove('is-entering');
            showcaseSlide.classList.add('is-exiting');
            spotlightTransitionTimer = window.setTimeout(() => {
                spotlightTransitionTimer = null;
                paint();
            }, 300);
        } else {
            paint();
        }
    };

    const createHighlightCard = (article) => {
        const card = document.createElement('a');
        card.className = 'highlight-card';
        card.href = articleUrl(article);
        card.setAttribute('aria-label', `Read story: ${article.title || 'Untitled story'}`);
        const image = makeElement('div', undefined, 'highlight-image');
        appendCardImage(image, article, '');
        card.append(image);
        const copy = makeElement('div', undefined, 'highlight-copy');
        copy.append(makeElement('span', article.category || 'News', 'highlight-category'));
        copy.append(makeElement('h3', article.title || 'Untitled story'));
        card.append(copy);
        return card;
    };

    const createArchiveCard = (article) => {
        const card = document.createElement('a');
        card.className = 'archive-card';
        card.href = articleUrl(article);
        const image = makeElement('div', undefined, 'archive-image');
        appendCardImage(image, article, '');
        const copy = document.createElement('div');
        copy.append(makeElement('span', article.category || 'News'));
        copy.append(makeElement('h3', article.title || 'Untitled story'));
        card.append(image, copy);
        return card;
    };

    const categoryLabels = {
        news: 'Latest News',
        politics: 'Politics',
        business: 'Business',
        sports: 'Sports',
        opinion: 'Opinion',
        videos: 'Videos',
        breaking: 'Live & Breaking Stories'
    };

    const getCategoryArticles = () => {
        if (activeCategory === 'breaking') return articles.filter((article) => article.is_breaking);
        if (activeCategory === 'videos') return articles.filter((article) => String(article.content_type || '').toLowerCase() === 'video');
        if (activeCategory === 'news') return articles.filter((article) => String(article.content_type || '').toLowerCase() !== 'video');
        return articles.filter((article) => String(article.category || '').toLowerCase() === activeCategory);
    };

    const renderArchive = (items) => {
        archiveContainer.replaceChildren();
        if (!items.length) {
            archiveContainer.append(makeElement('p', 'No published stories in this category yet.', 'data-status'));
            return;
        }
        items.forEach((article) => archiveContainer.append(createArchiveCard(article)));
    };

    const renderPortal = () => {
        const sortedItems = newestFirst(getCategoryArticles());
        const previousStoryId = spotlightStories[spotlightIndex] && spotlightStories[spotlightIndex].id;
        spotlightStories = sortedItems.slice(0, 5);
        const preservedIndex = spotlightStories.findIndex((article) => String(article.id) === String(previousStoryId));
        spotlightIndex = preservedIndex >= 0 ? preservedIndex : 0;

        if (spotlightStories.length) {
            showSpotlight(spotlightIndex, false);
        } else {
            if (spotlightTransitionTimer !== null) {
                window.clearTimeout(spotlightTransitionTimer);
                spotlightTransitionTimer = null;
            }
            spotlightTransitionId += 1;
            spotlightStories = [];
            showcaseSlide.className = 'spotlight-slide';
            showcaseSlide.replaceChildren(makeElement(
                'p',
                activeCategory === 'breaking' ? 'No breaking stories are available right now.' : 'No published stories in this category yet.',
                'data-status'
            ));
            showcaseDots.replaceChildren();
            $('#spotlightPrevious').disabled = true;
            $('#spotlightNext').disabled = true;
        }

        const highlights = sortedItems.slice(5, 9);
        highlightsContainer.replaceChildren(...highlights.map(createHighlightCard));
        highlightsSection.hidden = highlights.length === 0;
        currentCategory.textContent = categoryLabels[activeCategory] || 'Latest News';
        $$('.nav-link').forEach((link) => {
            const selected = link.dataset.category === activeCategory;
            link.classList.toggle('active', selected);
            if (selected) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        });
        if (archiveExpanded) {
            archiveSection.hidden = false;
            $('#newsArchiveTitle').textContent = `All ${categoryLabels[activeCategory] || 'News'}`;
            renderArchive(sortedItems);
        } else {
            archiveSection.hidden = true;
            archiveContainer.replaceChildren();
        }
    };

    const setupSpotlight = () => {
        const pauseReasons = new Set();
        const updatePauseState = (reason, shouldPause) => {
            if (shouldPause) pauseReasons.add(reason);
            else pauseReasons.delete(reason);
            spotlightPaused = pauseReasons.size > 0;
        };
        $('#spotlightPrevious').addEventListener('click', () => showSpotlight(spotlightIndex - 1));
        $('#spotlightNext').addEventListener('click', () => showSpotlight(spotlightIndex + 1));
        latestShowcase.addEventListener('mouseenter', () => updatePauseState('hover', true));
        latestShowcase.addEventListener('mouseleave', () => updatePauseState('hover', false));
        latestShowcase.addEventListener('focusin', () => updatePauseState('focus', true));
        latestShowcase.addEventListener('focusout', (event) => {
            if (!latestShowcase.contains(event.relatedTarget)) updatePauseState('focus', false);
        });
        showcaseViewport.addEventListener('touchstart', (event) => {
            updatePauseState('touch', true);
            spotlightTouchStartX = event.changedTouches[0] ? event.changedTouches[0].clientX : null;
        }, { passive: true });
        showcaseViewport.addEventListener('touchend', (event) => {
            const endX = event.changedTouches[0] ? event.changedTouches[0].clientX : null;
            if (spotlightTouchStartX !== null && endX !== null && Math.abs(endX - spotlightTouchStartX) > 45) {
                showSpotlight(spotlightIndex + (endX < spotlightTouchStartX ? 1 : -1));
            }
            spotlightTouchStartX = null;
            updatePauseState('touch', false);
        }, { passive: true });
        showcaseViewport.addEventListener('touchcancel', () => {
            spotlightTouchStartX = null;
            updatePauseState('touch', false);
        }, { passive: true });
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            window.setInterval(() => {
                if (!spotlightPaused && !document.hidden && spotlightStories.length > 1) {
                    showSpotlight(spotlightIndex + 1);
                }
            }, 2800);
        }
    };

    const renderBreakingNews = () => {
        const breakingArticles = newestFirst(articles.filter((article) => article.is_breaking));
        if (breakingArticles.length) {
            const track = $('#breakingNewsTrack');
            track.style.animationDuration = `${Math.max(90, breakingArticles.length * 12)}s`;
            track.replaceChildren();
            for (let copyIndex = 0; copyIndex < 2; copyIndex += 1) {
                breakingArticles.forEach((article) => {
                    const group = document.createElement('div');
                    group.className = 'breaking-news-group';
                    if (copyIndex === 1) group.setAttribute('aria-hidden', 'true');

                    const item = copyIndex === 0
                        ? makeElement('a', article.title || 'Breaking update')
                        : makeElement('span', article.title || 'Breaking update');
                    if (copyIndex === 0) item.href = articleUrl(article);
                    group.append(item);
                    track.append(group);

                    const separator = makeElement('span', '•', 'breaking-news-separator');
                    separator.setAttribute('aria-hidden', 'true');
                    track.append(separator);
                });
            }
            breakingNews.hidden = false;
        } else {
            breakingNews.hidden = true;
        }
    };

    const loadArticles = async (silent = false) => {
        if (!silent) showStatus(homepageStatus, 'Loading the latest articles…', false);
        await requireClient();
        const { data, error } = await client.rpc('get_public_article_previews');
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        articles = data.map((article) => ({
            id: article.id,
            slug: article.slug || articleSlug(article),
            title: article.title,
            category: article.category,
            summary: article.summary || article.preview || '',
            preview: article.preview || article.summary || '',
            author_name: article.author_name || article.author || 'News Team',
            author: article.author || article.author_name || 'News Team',
            published_at: article.published_at || article.created_at || '',
            image_url: article.image_url,
            video_url: article.video_url,
            is_premium: Boolean(article.is_premium),
            is_breaking: article.is_breaking,
            created_at: article.created_at,
            content_type: article.content_type
        }));
        cacheHomepageArticles(articles);
        renderPortal();
        renderBreakingNews();
        clearStatus(homepageStatus);
    };

    const refreshPublishedStories = async () => {
        if (!navigator.onLine || storyRefreshInProgress || document.hidden || !client) return;
        storyRefreshInProgress = true;
        try {
            const results = await Promise.allSettled([loadArticles(true)]);
            if (results[0].status === 'rejected') {
                showStatus(homepageStatus, `Automatic story refresh failed: ${errorMessage(results[0].reason)}`, true);
                console.error('Automatically refreshing stories failed:', results[0].reason);
            }
        } finally {
            storyRefreshInProgress = false;
        }
    };

    const initializeSupabase = async (hasCachedArticles, articleReturnUrl) => {
        await requireClient();
        loadArticles(hasCachedArticles).catch((error) => {
            if (hasCachedArticles) {
                console.error('Refreshing cached homepage articles failed:', error);
                return;
            }
            renderPortal();
            showStatus(homepageStatus, `Article service error: ${errorMessage(error)}`, true);
            console.error('Loading articles failed:', error);
        });
        window.setInterval(refreshPublishedStories, 30000);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) refreshPublishedStories();
        });
        getCurrentUser().then((user) => {
            activeUser = user;
            setLoginButton(activeUser);
            if (!articleReturnUrl) ensurePaidAccountAccess(activeUser);
        }).catch((error) => {
            showInlineMessage(loginMessage, `Could not restore your session: ${errorMessage(error)}`, true);
        });
        client.auth.onAuthStateChange((_event, session) => {
            const user = session && session.user ? session.user : null;
            activeUser = user;
            setLoginButton(user);
            if (!articleReturnUrl) window.setTimeout(() => ensurePaidAccountAccess(user), 0);
        });
    };

    const setAuthMode = (mode) => {
        authMode = mode;
        const title = $('#loginModal .form-title');
        const submit = $('#loginForm button[type="submit"]');
        const isSignup = mode === 'signup';
        const firstName = $('#signupFirstName');
        const otherNames = $('#signupOtherNames');
        const confirmPassword = $('#signupConfirmPassword');
        $('#signupFirstNameGroup').hidden = !isSignup;
        $('#signupOtherNamesGroup').hidden = !isSignup;
        $('#signupConfirmPasswordGroup').hidden = !isSignup;
        firstName.required = isSignup;
        otherNames.required = isSignup;
        confirmPassword.required = isSignup;
        $('#loginPassword').autocomplete = isSignup ? 'new-password' : 'current-password';
        $('#passwordHelp').hidden = !isSignup;
        $('#signupConfirmation').hidden = true;
        $('#loginForm').hidden = false;
        $('#resendConfirmationMessage').textContent = '';
        const accountSwitch = $('#switchToSubscribe');
        if (accountSwitch) {
            accountSwitch.textContent = mode === 'signup'
                ? 'Already have an account? Log in'
                : "Don't have an account? Create an account";
        }
        if (title) title.textContent = isSignup ? 'Create a Reader Account' : 'Login to Your Account';
        if (submit) submit.textContent = isSignup ? 'Create Account' : 'Login';
        showInlineMessage(loginMessage, '', false);
    };

    const requireClient = async () => {
        if (!client) {
            await (window.skyNationSupabaseReady || Promise.resolve());
            client = window.skyNationSupabase || null;
        }
        if (!client) throw new Error(networkErrorMessage);
    };

    const errorMessage = (error) => {
        if (isNetworkFailure(error)) return networkErrorMessage;
        const rawMessage = error && error.message ? error.message : String(error);
        return rawMessage.replace(/\bpaystack\b/gi, 'M-Pesa payment service');
    };

    const getCurrentUser = async () => {
        await requireClient();
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session) return null;

        const { data, error } = await client.auth.getUser();
        if (error) throw error;
        if (data.user && !data.user.email_confirmed_at) {
            throw new Error('Confirm your email address before using your account.');
        }
        return data.user || null;
    };

    const hasActiveSubscription = async (userId) => {
        await requireClient();
        const { data, error } = await client
            .from('subscriptions')
            .select('id')
            .eq('user_id', userId)
            .eq('status', 'active')
            .lte('starts_at', new Date().toISOString())
            .gt('ends_at', new Date().toISOString())
            .limit(1);
        if (error) throw error;
        return Array.isArray(data) && data.length > 0;
    };

    const openStorySubmission = async (user) => {
        await requireClient();
        activeUser = user;
        setLoginButton(user);
        updateAccountStatusBadge(user);
        if (!await hasActiveSubscription(user.id)) {
            pendingStory = true;
            closeAllModals();
            showInlineMessage(
                subscriptionMessage,
                'An active subscription is required before submitting a story. Subscription requests remain pending until payment is verified.',
                true
            );
            openModal(modals.subscribe);
            return;
        }

        const { data, error } = await client
            .from('story_submissions')
            .select('registration_fee_paid,registration_payment_reference')
            .eq('user_id', user.id)
            .limit(100);
        if (error) throw error;
        const previousRegistration = Array.isArray(data) && data.some((submission) =>
            submission.registration_fee_paid || String(submission.registration_payment_reference || '').trim()
        );
        registrationFeeDue = !previousRegistration;
        $('#registrationReferenceGroup').hidden = !registrationFeeDue;
        $('#registrationPaymentReference').required = registrationFeeDue;
        $('#registrationPaymentReference').value = '';
        const registrationNote = $('#registrationFeeNote');
        registrationNote.textContent = registrationFeeDue
            ? 'First-time writer registration fee. Provide the M-Pesa reference for newsroom verification.'
            : 'Writer registration has already been submitted or verified; this one-time fee will not be requested again.';
        $('#storyFullName').value = user.user_metadata && user.user_metadata.full_name
            ? user.user_metadata.full_name
            : '';
        $('#storyEmail').value = user.email || '';
        showInlineMessage(storySubmissionMessage, '', false);
        pendingStory = false;
        openModal(modals.storySubmission);
    };

    const initializePage = () => {
        const pageQuery = new URLSearchParams(window.location.search);
        const articleReturnUrl = resolveArticleReturnUrl(pageQuery.get('returnTo'));
        const getConfirmationRedirectUrl = () => {
            const redirectUrl = new URL('/', window.location.origin);
            redirectUrl.searchParams.set('login', '1');
            if (articleReturnUrl) redirectUrl.searchParams.set('returnTo', articleReturnUrl);
            return redirectUrl.href;
        };
        const showSignupConfirmation = (email) => {
            $('#signupConfirmationEmail').textContent = email;
            $('#loginForm').hidden = true;
            $('#signupConfirmation').hidden = false;
            $('#resendConfirmationMessage').textContent = '';
            $('#resendConfirmationButton').focus();
        };
        $('#year').textContent = String(new Date().getFullYear());
        Object.values(modals).forEach((modal) => {
            if (modal) modal.setAttribute('aria-hidden', 'true');
        });
        const requestedCategory = new URLSearchParams(window.location.search).get('category');
        if (requestedCategory && Object.prototype.hasOwnProperty.call(categoryLabels, requestedCategory.toLowerCase())) {
            activeCategory = requestedCategory.toLowerCase();
        }
        currentCategory.textContent = categoryLabels[activeCategory] || 'Latest News';
        setupSpotlight();
        const hasCachedArticles = cachedHomepageArticles !== null;
        if (hasCachedArticles) {
            articles = cachedHomepageArticles;
            renderPortal();
            renderBreakingNews();
            clearStatus(homepageStatus);
        } else {
            showStatus(homepageStatus, 'Loading the latest articles…', false);
        }
        initializeSupabase(hasCachedArticles, articleReturnUrl).catch((error) => {
            if (hasCachedArticles) {
                console.error('Could not initialize the homepage article refresh:', error);
                return;
            }
            renderPortal();
            showStatus(homepageStatus, `Article service error: ${errorMessage(error)}`, true);
            console.error('Initializing homepage data failed:', error);
        });
        archiveButton.addEventListener('click', () => {
            archiveExpanded = !archiveExpanded;
            archiveButton.setAttribute('aria-expanded', String(archiveExpanded));
            archiveButton.textContent = archiveExpanded ? 'Hide News Archive ↑' : 'Browse All News →';
            archiveSection.hidden = !archiveExpanded;
            if (archiveExpanded) renderArchive(newestFirst(getCategoryArticles()));
            else archiveContainer.replaceChildren();
        });
        $('#portalSubscribeBtn').addEventListener('click', (event) => {
            event.preventDefault();
            subscribeButton.click();
        });

        $('#subscribeBtn').addEventListener('click', (event) => {
            event.preventDefault();
            closeAllModals();
            openModal(modals.subscribe);
        });

        $('#loginBtn').addEventListener('click', async (event) => {
            event.preventDefault();
            if (!activeUser) {
                setAuthMode('login');
                openModal(modals.login);
                return;
            }
            try {
                await requireClient();
                const { error } = await client.auth.signOut();
                if (error) throw error;
                activeUser = null;
                setLoginButton(null);
                updateAccountStatusBadge(null);
                showInlineMessage(loginMessage, 'You have been signed out.', false);
            } catch (error) {
                showInlineMessage(loginMessage, `Sign out failed: ${errorMessage(error)}`, true);
                openModal(modals.login);
            }
        });

        $('#signUpBtn').addEventListener('click', (event) => {
            event.preventDefault();
            if (activeUser) return;
            pendingSubscribe = true;
            setAuthMode('signup');
            openModal(modals.login);
        });

        $('#loginForm').addEventListener('submit', async (event) => {
            event.preventDefault();
            if (!event.currentTarget.reportValidity()) return;
            const email = $('#loginEmail').value.trim().toLowerCase();
            const password = $('#loginPassword').value;
            const firstName = $('#signupFirstName').value.trim();
            const otherNames = $('#signupOtherNames').value.trim();
            const legalName = `${firstName} ${otherNames}`.trim();
            if (authMode === 'signup') {
                if (!firstName || !otherNames) {
                    showInlineMessage(loginMessage, 'Enter both your first name and other names as they appear on your ID.', true);
                    (!firstName ? $('#signupFirstName') : $('#signupOtherNames')).focus();
                    return;
                }
                if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(password)) {
                    showInlineMessage(loginMessage, 'Choose a strong password with at least 8 characters, including uppercase, lowercase, and a number.', true);
                    $('#loginPassword').focus();
                    return;
                }
                if ($('#signupConfirmPassword').value !== password) {
                    showInlineMessage(loginMessage, 'Password and confirmation password do not match.', true);
                    $('#signupConfirmPassword').focus();
                    return;
                }
            }
            try {
                await requireClient();
                const emailRedirectTo = getConfirmationRedirectUrl();
                const result = authMode === 'signup'
                    ? await client.auth.signUp({
                        email,
                        password,
                        options: {
                            data: { full_name: legalName },
                            emailRedirectTo
                        }
                    })
                    : await client.auth.signInWithPassword({ email, password });
                if (result.error) throw result.error;
                if (!result.data.user) throw new Error(networkErrorMessage);
                if (!result.data.user.email_confirmed_at) {
                    if (result.data.session) {
                        const { error: signOutError } = await client.auth.signOut();
                        if (signOutError) throw signOutError;
                    }
                    if (authMode === 'signup') pendingSubscribe = !articleReturnUrl;
                    if (authMode === 'signup') {
                        pendingConfirmationRedirect = emailRedirectTo;
                        showSignupConfirmation(email);
                    } else {
                        showInlineMessage(loginMessage, 'Confirm your email address before signing in to read the full news.', false);
                    }
                    return;
                }
                activeUser = result.data.user;
                setLoginButton(activeUser);
                showInlineMessage(loginMessage, '', false);
                $('#loginForm').reset();
                $('#signupConfirmation').hidden = true;
                pendingConfirmationRedirect = null;
                if (articleReturnUrl) {
                    closeAllModals();
                    window.location.replace(articleReturnUrl);
                    return;
                }
                if (!await ensurePaidAccountAccess(activeUser)) return;
                closeAllModals();
                if (pendingTopic && activeUser) {
                    pendingTopic = false;
                    openModal(modals.postTopic);
                } else if (pendingSubscribe && activeUser) {
                    pendingSubscribe = false;
                    openModal(modals.subscribe);
                } else if (pendingStory && activeUser) {
                    await openStorySubmission(activeUser);
                }
            } catch (error) {
                showInlineMessage(loginMessage, `Account request failed: ${errorMessage(error)}`, true);
            }
        });

        $('#switchToSubscribe').addEventListener('click', (event) => {
            event.preventDefault();
            setAuthMode(authMode === 'signup' ? 'login' : 'signup');
        });
        $('#resendConfirmationButton').addEventListener('click', async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            showInlineMessage($('#resendConfirmationMessage'), 'Sending confirmation email…', false);
            try {
                await requireClient();
                const { error } = await client.auth.resend({
                    type: 'signup',
                    email: $('#signupConfirmationEmail').textContent.trim(),
                    options: { emailRedirectTo: pendingConfirmationRedirect || getConfirmationRedirectUrl() }
                });
                if (error) throw error;
                showInlineMessage($('#resendConfirmationMessage'), 'A new confirmation email has been sent. Check your inbox and spam folder.', false);
            } catch (error) {
                showInlineMessage($('#resendConfirmationMessage'), `Could not resend confirmation email: ${errorMessage(error)}`, true);
            } finally {
                button.disabled = false;
            }
        });
        $('#backToLoginFromConfirmation').addEventListener('click', () => {
            setAuthMode('login');
            $('#loginEmail').focus();
        });
        $$('.password-toggle').forEach((button) => {
            button.addEventListener('click', () => {
                const input = button.closest('.password-input').querySelector('input');
                const showPassword = input.type === 'password';
                input.type = showPassword ? 'text' : 'password';
                button.textContent = showPassword ? 'Hide' : 'Show';
                button.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
                button.setAttribute('aria-pressed', String(showPassword));
                input.focus();
            });
        });

        $('#switchToLogin').addEventListener('click', (event) => {
            event.preventDefault();
            pendingSubscribe = true;
            closeAllModals();
            setAuthMode('login');
            openModal(modals.login);
        });

        $('#backToLogin').addEventListener('click', (event) => {
            event.preventDefault();
            closeAllModals();
            setAuthMode('login');
            openModal(modals.login);
        });

        $$('.forgot-password-link').forEach((link) => {
            link.addEventListener('click', (event) => {
                event.preventDefault();
                closeAllModals();
                openModal(modals.forgotPassword);
            });
        });

        $('#forgotPasswordForm').addEventListener('submit', async function (event) {
            event.preventDefault();
            if (!this.reportValidity()) return;
            const email = $('#resetEmail').value.trim().toLowerCase();
            const message = $('#resetSuccessMessage');
            const submitButton = $('#resetSubmitButton');
            const originalButtonText = submitButton.textContent;
            message.textContent = '';
            message.hidden = true;
            delete message.dataset.state;
            submitButton.disabled = true;
            submitButton.textContent = 'Sending...';
            try {
                await requireClient();
                const { error } = await client.auth.resetPasswordForEmail(email, {
                    redirectTo: `${window.location.origin}${window.location.pathname}`
                });
                if (error) throw error;
                message.textContent = 'Password reset email sent. Check your inbox and spam folder. You can request another link if needed.';
                message.hidden = false;
                this.reset();
            } catch (error) {
                const detail = errorMessage(error);
                const deliveryHint = /sending recovery email/i.test(detail)
                    ? ` ${networkErrorMessage}`
                    : '';
                message.textContent = normalizeUserMessage(`Password reset failed: ${detail}.${deliveryHint}`);
                message.hidden = false;
                message.dataset.state = 'error';
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = originalButtonText;
            }
        });

        const mpesaForm = $('#mpesaSubscribeForm');
        if (mpesaForm) {
            mpesaForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const message = form.querySelector('#mpesaSubscriptionMessage');
                const submitButton = form.querySelector('#mpesaPayButton');
                if (!form.reportValidity()) return;
                const planId = form.querySelector('#mpesaPlan')?.value || '';
                const phoneInput = form.querySelector('#mpesaPhone');
                const plan = subscriptionPlans[planId];
                if (!plan || !phoneInput || !submitButton) {
                    showInlineMessage(message, 'Choose a valid M-Pesa plan and enter your phone number.', true);
                    return;
                }
                const normalizedPhone = normalizeKenyanMobile(phoneInput?.value || '');
                if (!normalizedPhone) {
                    showInlineMessage(message, 'Enter a valid Kenyan mobile number, such as 0712345678, 0112345678, or 254712345678.', true);
                    phoneInput.focus();
                    return;
                }

                const originalButtonText = submitButton.textContent;
                submitButton.disabled = true;
                submitButton.textContent = 'Processing…';
                try {
                    await requireClient();
                    const user = await getCurrentUser();
                    if (!user) {
                        pendingSubscribe = true;
                        closeAllModals();
                        setAuthMode('signup');
                        showInlineMessage(loginMessage, 'Create an account or sign in before requesting an M-Pesa subscription.', false);
                        openModal(modals.login);
                        return;
                    }
                    activeUser = user;
                    setLoginButton(user);
                    updateAccountStatusBadge(user);
                    if (await hasActiveSubscription(user.id)) {
                        showInlineMessage(message, 'Your account already has an active subscription.', false);
                        return;
                    }
                    const fullName = String(
                        user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)
                        || accountDisplayName(user)
                    ).trim();
                    const email = String(user.email || '').trim().toLowerCase();
                    if (!email) {
                        throw new Error('Your account does not have a verified email address. Sign in with an email-confirmed account before subscribing.');
                    }
                    const { data: payment, error: paymentError } = await client.functions.invoke(mpesaPaymentFunction, {
                        body: {
                            full_name: fullName,
                            email,
                            phone: normalizedPhone.replace(/^\+/, ''),
                            plan: planId,
                            amount_kes: plan.amount
                        }
                    });
                    if (paymentError) {
                        let detail = paymentError.message;
                        if (paymentError.context && typeof paymentError.context.json === 'function') {
                            const responseBody = await paymentError.context.json();
                            if (responseBody && responseBody.error) detail = responseBody.error;
                        }
                        throw new Error(detail);
                    }
                    if (!payment || !payment.reference) {
                        throw new Error('The payment service did not return a payment request.');
                    }

                    showInlineMessage(
                        message,
                        payment.reused
                            ? 'A payment is already awaiting confirmation. Check your phone; do not pay twice.'
                            : 'Confirm your M-Pesa',
                        false
                    );
                    submitButton.textContent = 'Waiting for payment…';

                    let paymentAttempts = 0;
                    while (paymentAttempts < 40) {
                        paymentAttempts += 1;
                        await new Promise((resolve) => window.setTimeout(resolve, 3000));
                        const { data: verification, error: verificationError } = await client.functions.invoke(mpesaPaymentFunction, {
                            body: { action: 'verify', reference: payment.reference }
                        });
                        if (verificationError) {
                            let detail = verificationError.message;
                            if (verificationError.context && typeof verificationError.context.json === 'function') {
                                const responseBody = await verificationError.context.json();
                                if (responseBody && responseBody.error) detail = responseBody.error;
                            }
                            throw new Error(detail);
                        }
                        if (!verification || !verification.status) {
                            throw new Error('The M-Pesa payment status could not be verified.');
                        }
                        if (verification.status === 'success') {
                            const access = await getAccountAccessStatus(user.id);
                            await updateAccountStatusBadge(user, access);
                            if (!access.subscription && !access.isAdmin) {
                                throw new Error('Payment was confirmed, but the subscription is not active yet. Please try verifying again.');
                            }
                            promptedSubscriptionUserId = null;
                            showStatus(homepageStatus, 'M-Pesa payment confirmed. Your subscription and article access are now active.', false);
                            closeAllModals();
                            return;
                        }
                        if (verification.status === 'failed' || verification.status === 'abandoned') {
                            showInlineMessage(message, 'The payment was not completed. You can try again.', true);
                            return;
                        }
                    }
                    showInlineMessage(
                        message,
                        'Payment confirmation is still pending. Keep this page open and try verifying again shortly.',
                        true
                    );
                } catch (error) {
                    showInlineMessage(message, `M-Pesa subscription request failed: ${errorMessage(error)}`, true);
                } finally {
                    submitButton.disabled = false;
                    submitButton.textContent = originalButtonText;
                }
            });
        }

        const paypalForm = $('#paypalSubscribeForm');
        if (paypalForm) {
            paypalForm.addEventListener('submit', (event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const message = form.querySelector('#paypalCheckoutMessage');
                const submitButton = form.querySelector('#paypalPayButton');
                if (!form.reportValidity()) return;
                const firstName = form.querySelector('#paypalFirstName')?.value?.trim() || '';
                const otherNames = form.querySelector('#paypalOtherNames')?.value?.trim() || '';
                const email = form.querySelector('#paypalEmail')?.value?.trim().toLowerCase() || '';
                const planId = form.querySelector('#paypalPlan')?.value || '';
                const plan = subscriptionPlans[planId];
                if (!firstName || !otherNames || !email || !plan || !submitButton) {
                    showInlineMessage(message, 'Enter your name and email, then choose a valid USD plan.', true);
                    return;
                }
                const fullName = `${firstName} ${otherNames}`;
                const originalButtonText = submitButton.textContent;
                submitButton.disabled = true;
                submitButton.textContent = 'Redirecting…';
                try {
                    submitPayPalCheckout({
                        amount: plan.usdAmount,
                        itemName: `${plan.label} subscription — ${fullName}`,
                        email
                    });
                    showInlineMessage(message, 'Continue your payment in the PayPal checkout tab.', false);
                } catch (error) {
                    showInlineMessage(message, `PayPal checkout could not be started: ${errorMessage(error)}`, true);
                } finally {
                    submitButton.disabled = false;
                    submitButton.textContent = originalButtonText;
                }
            });
        }

        const updatePaymentUI = (method = activePaymentMethod) => {
            activePaymentMethod = method;
            const isMpesa = method === 'mpesa';
            $$('.payment-tab').forEach((tab) => {
                const selected = tab.dataset.paymentMethod === method;
                tab.setAttribute('aria-selected', String(selected));
                tab.tabIndex = selected ? 0 : -1;
            });
            $('#mpesaPaymentPanel').hidden = !isMpesa;
            $('#paypalPaymentPanel').hidden = isMpesa;
        };
        $$('.payment-tab').forEach((tab, index, tabs) => {
            tab.addEventListener('click', () => updatePaymentUI(tab.dataset.paymentMethod));
            tab.addEventListener('keydown', (event) => {
                const nextIndex = event.key === 'ArrowRight' || event.key === 'ArrowDown'
                    ? (index + 1) % tabs.length
                    : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                        ? (index - 1 + tabs.length) % tabs.length
                        : event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                                ? tabs.length - 1
                                : -1;
                if (nextIndex < 0) return;
                event.preventDefault();
                tabs[nextIndex].focus();
                updatePaymentUI(tabs[nextIndex].dataset.paymentMethod);
            });
        });
        updatePaymentUI();

        $('#postTopicForm').addEventListener('submit', async function (event) {
            event.preventDefault();
            if (!this.reportValidity()) return;

            const title = $('#topicTitle').value.trim();
            const body = $('#topicContent').value.trim();
            if (!title || !body) {
                showInlineMessage(topicMessage, 'Enter a title and topic details before submitting.', true);
                return;
            }

            submitTopicButton.disabled = true;
            showInlineMessage(topicMessage, 'Submitting your topic…', false);
            try {
                const user = await getCurrentUser();
                if (!user) {
                    pendingTopic = true;
                    closeAllModals();
                    setAuthMode('login');
                    showInlineMessage(loginMessage, 'Log in or create an account to post a topic.', false);
                    openModal(modals.login);
                    return;
                }
                const { error } = await client.from('topics').insert({
                    title,
                    body,
                    submitted_by: user.id
                });
                if (error) throw error;
                this.reset();
                showInlineMessage(topicMessage, 'Your topic has been submitted.', false);
            } catch (error) {
                showInlineMessage(topicMessage, `Topic submission failed: ${errorMessage(error)}`, true);
            } finally {
                submitTopicButton.disabled = false;
            }
        });

        submitStoryForm.addEventListener('submit', async function (event) {
            event.preventDefault();
            if (!this.reportValidity()) return;

            let uploadedPath = null;
            submitStorySaveButton.disabled = true;
            showInlineMessage(storySubmissionMessage, 'Submitting your story…', false);
            try {
                const user = await getCurrentUser();
                if (!user) {
                    pendingStory = true;
                    closeAllModals();
                    setAuthMode('login');
                    showInlineMessage(loginMessage, 'Sign in or create an account to submit a story.', false);
                    openModal(modals.login);
                    return;
                }
                if (!await hasActiveSubscription(user.id)) {
                    pendingStory = true;
                    closeAllModals();
                    showInlineMessage(subscriptionMessage, 'An active subscription is required before submitting a story.', true);
                    openModal(modals.subscribe);
                    return;
                }

                const documentFile = $('#verificationDocument').files[0] || null;
                const allowedDocumentTypes = ['application/pdf', 'image/jpeg', 'image/png'];
                if (!documentFile || !allowedDocumentTypes.includes(documentFile.type)) {
                    throw new Error('Choose a PDF, JPG, or PNG verification document.');
                }
                if (documentFile.size > 8 * 1024 * 1024) {
                    throw new Error('The verification document must be 8 MB or smaller.');
                }

                const { data: previousSubmissions, error: previousError } = await client
                    .from('story_submissions')
                    .select('registration_fee_paid,registration_payment_reference')
                    .eq('user_id', user.id)
                    .limit(100);
                if (previousError) throw previousError;
                const registrationAlreadyPaid = Array.isArray(previousSubmissions) && previousSubmissions.some((submission) =>
                    submission.registration_fee_paid
                );
                const hasRegistrationRequest = registrationAlreadyPaid || (Array.isArray(previousSubmissions) && previousSubmissions.some((submission) =>
                    submission.registration_fee_paid || String(submission.registration_payment_reference || '').trim()
                ));
                const registrationReference = hasRegistrationRequest
                    ? null
                    : $('#registrationPaymentReference').value.trim();
                if (!hasRegistrationRequest && !registrationReference) {
                    throw new Error('Enter the one-time KES 2,000 registration payment reference.');
                }

                const extension = documentFile.name.includes('.')
                    ? documentFile.name.split('.').pop().toLowerCase()
                    : '';
                const safeExtension = extension === 'pdf' ? 'pdf' : extension === 'jpg' || extension === 'jpeg' ? 'jpg' : 'png';
                uploadedPath = `${user.id}/${crypto.randomUUID()}.${safeExtension}`;
                const { error: uploadError } = await client.storage
                    .from('contributor-docs')
                    .upload(uploadedPath, documentFile, {
                        cacheControl: '3600',
                        contentType: documentFile.type,
                        upsert: false
                    });
                if (uploadError) throw uploadError;

                const { error } = await client.from('story_submissions').insert({
                    user_id: user.id,
                    full_name: $('#storyFullName').value.trim(),
                    email: user.email || $('#storyEmail').value.trim(),
                    phone: $('#storyPhone').value.trim(),
                    headline: $('#storyHeadline').value.trim(),
                    story_body: $('#storyBody').value.trim(),
                    document_url: uploadedPath,
                    registration_fee_paid: registrationAlreadyPaid,
                    registration_payment_reference: registrationReference,
                    story_payment_reference: $('#storyPaymentReference').value.trim()
                });
                if (error) throw error;
                uploadedPath = null;
                this.reset();
                $('#storyFullName').value = user.user_metadata && user.user_metadata.full_name
                    ? user.user_metadata.full_name
                    : '';
                $('#storyEmail').value = user.email || '';
                showInlineMessage(
                    storySubmissionMessage,
                    'Story submitted for review. Both fees remain unverified until the newsroom confirms the payment references.',
                    false
                );
                await openStorySubmission(user);
                showInlineMessage(
                    storySubmissionMessage,
                    'Story submitted for review. Both fees remain unverified until the newsroom confirms the payment references.',
                    false
                );
            } catch (error) {
                let message = `Story submission failed: ${errorMessage(error)}`;
                if (uploadedPath) {
                    try {
                        const { error: cleanupError } = await client.storage
                            .from('contributor-docs')
                            .remove([uploadedPath]);
                        if (cleanupError) message += ` Document cleanup also failed: ${cleanupError.message}`;
                    } catch (cleanupError) {
                        message += ` Document cleanup also failed: ${cleanupError.message}`;
                    }
                }
                showInlineMessage(storySubmissionMessage, message, true);
            } finally {
                submitStorySaveButton.disabled = false;
            }
        });

        $$('.nav-link').forEach((link) => {
            link.addEventListener('click', (event) => {
                event.preventDefault();
                activeCategory = link.dataset.category;
                renderPortal();
                if (!articles.length) showStatus(homepageStatus, 'Loading the latest articles…', false);
            });
        });

        $('#liveUpdatesBtn').addEventListener('click', (event) => {
            event.preventDefault();
            activeCategory = 'breaking';
            renderPortal();
            $('#latestArticles').scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        $('#postTopicBtn').addEventListener('click', async (event) => {
            event.preventDefault();
            try {
                const user = await getCurrentUser();
                if (!user) {
                    pendingTopic = true;
                    closeAllModals();
                    setAuthMode('login');
                    showInlineMessage(loginMessage, 'Log in or create an account to post a topic.', false);
                    openModal(modals.login);
                    return;
                }
                activeUser = user;
                setLoginButton(user);
                closeAllModals();
                openModal(modals.postTopic);
            } catch (error) {
                showInlineMessage(loginMessage, `Could not open topic submission: ${errorMessage(error)}`, true);
                setAuthMode('login');
                openModal(modals.login);
            }
        });

        $('#submitStoryBtn').addEventListener('click', async (event) => {
            event.preventDefault();
            try {
                const user = await getCurrentUser();
                if (!user) {
                    pendingStory = true;
                    closeAllModals();
                    setAuthMode('login');
                    showInlineMessage(loginMessage, 'Sign in or create an account to submit a story.', false);
                    openModal(modals.login);
                    return;
                }
                await openStorySubmission(user);
            } catch (error) {
                showInlineMessage(loginMessage, `Could not open story submission: ${errorMessage(error)}`, true);
                setAuthMode('login');
                openModal(modals.login);
            }
        });

        $('#aboutLink').addEventListener('click', (event) => { event.preventDefault(); openModal(modals.about); });
        $('#editorialLink').addEventListener('click', (event) => { event.preventDefault(); openModal(modals.editorial); });
        $('#contactLink').addEventListener('click', (event) => { event.preventDefault(); openModal(modals.contact); });
        $('#privacyLink').addEventListener('click', (event) => { event.preventDefault(); openModal(modals.privacy); });
        $('#cookiesLink').addEventListener('click', (event) => { event.preventDefault(); openModal(modals.cookies); });
        $('#termsLink').addEventListener('click', (event) => { event.preventDefault(); openModal(modals.terms); });

        $$('.close-btn, .policy-close').forEach((button) => button.addEventListener('click', closeAllModals));
        Object.values(modals).forEach((modal) => {
            if (modal) modal.addEventListener('click', (event) => {
                if (event.target === modal) closeAllModals();
            });
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeAllModals();
        });

        const requestedPaymentMethod = pageQuery.get('method');
        const requestedPlan = pageQuery.get('plan');
        if (requestedPlan && subscriptionPlans[requestedPlan]) {
            const planSelect = requestedPaymentMethod === 'paypal' ? $('#paypalPlan') : $('#mpesaPlan');
            if (planSelect) planSelect.value = requestedPlan;
        }
        if (requestedPaymentMethod === 'mpesa' || requestedPaymentMethod === 'paypal') {
            updatePaymentUI(requestedPaymentMethod);
        }
        if (pageQuery.get('signup') === '1') {
            pendingSubscribe = !articleReturnUrl;
            setAuthMode('signup');
            openModal(modals.login);
        } else if (pageQuery.get('login') === '1') {
            pendingSubscribe = !articleReturnUrl;
            getCurrentUser().then(async (user) => {
                if (user) {
                    activeUser = user;
                    setLoginButton(user);
                    if (articleReturnUrl) {
                        window.location.replace(articleReturnUrl);
                        return;
                    }
                    pendingSubscribe = false;
                    if (!await ensurePaidAccountAccess(user)) return;
                    openModal(modals.subscribe);
                } else {
                    setAuthMode('login');
                    openModal(modals.login);
                }
            }).catch((error) => {
                showInlineMessage(loginMessage, `Could not verify your account: ${errorMessage(error)}`, true);
                setAuthMode('login');
                openModal(modals.login);
            });
        } else if (pageQuery.get('subscribe') === '1') {
            openModal(modals.subscribe);
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializePage, { once: true });
    } else {
        initializePage();
    }
})().catch(() => {
    const status = document.querySelector('#homepageStatus');
    if (status) {
        status.textContent = 'Network error, please refresh.';
        status.hidden = false;
        status.dataset.state = 'error';
    }
});
