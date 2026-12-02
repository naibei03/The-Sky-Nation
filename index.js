(async () => {
    'use strict';

    await (window.skyNationSupabaseReady || Promise.resolve());
    const client = window.skyNationSupabase;
    const $ = (selector, context = document) => context.querySelector(selector);
    const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));
    const articleContainer = $('#articleContainer');
    const homepageStatus = $('#homepageStatus');
    const trendingList = $('#trendingList');
    const topicItems = $('#topicItems');
    const adsList = $('#adsList');
    const breakingNews = $('#breakingNews');
    const breakingNewsLink = $('#breakingNewsLink');
    const breakingNewsCopy = $('#breakingNewsCopy');
    const currentCategory = $('#currentCategory');
    const loginButton = $('#loginBtn');
    const signUpButton = $('#signUpBtn');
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

    let articles = [];
    let activeCategory = 'all';
    let activeUser = null;
    let authMode = 'login';
    let pendingTopic = false;
    let pendingSubscribe = false;
    let pendingStory = false;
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
        daily: { amount: 19, durationDays: 1, label: '1 Day' },
        weekly: { amount: 99, durationDays: 7, label: 'Weekly' },
        monthly: { amount: 299, durationDays: 30, label: 'Monthly' },
        quarterly: { amount: 199, durationDays: 90, label: '3 Months' },
        yearly: { amount: 299, durationDays: 365, label: 'Yearly' },
        premium: { amount: 499, durationDays: 365, label: 'Premium Articles' }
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

            setSubscriptionIdentity(user);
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

    const articleUrl = (article) => {
        const path = `/article/${encodeURIComponent(articleSlug(article))}`;
        return article && article.id
            ? `${path}?id=${encodeURIComponent(String(article.id))}`
            : path;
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

    const safeWebUrl = (value) => {
        try {
            const url = new URL(String(value));
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
        } catch (error) {
            return null;
        }
    };

    const normalizeAuthor = (value) => String(value || '').replace(/^(?:by(?:\s*:\s*|\s+))+/i, '').trim() || 'News Team';

    const normalizeKenyanMobile = (value) => {
        const digits = String(value || '').replace(/\D/g, '');
        if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
        if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
        return null;
    };

    const appendImage = (container, imageUrl, title, className) => {
        const url = safeImageUrl(imageUrl);
        if (!url) {
            container.append(makeElement('span', 'Image unavailable', 'image-placeholder'));
            return;
        }
        const image = document.createElement('img');
        image.src = url;
        image.alt = `Illustrative image for ${title}`;
        image.loading = 'lazy';
        image.className = className || '';
        container.append(image);
    };

    const formatDate = (value) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? 'Date unavailable'
            : date.toLocaleDateString('en-KE', { year: 'numeric', month: 'long', day: 'numeric' });
    };

    const newestFirst = (items) => [...items].sort((a, b) => {
        const aTime = new Date(a.created_at).getTime();
        const bTime = new Date(b.created_at).getTime();
        return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
    });

    const makeArticleCard = (article, featured, latest) => {
        const card = document.createElement('article');
        card.className = featured ? 'article featured-article' : 'article news-card';
        if (article.is_breaking) card.classList.add('breaking-article');

        const cardLink = document.createElement('a');
        cardLink.className = 'article-card-link';
        cardLink.href = articleUrl(article);
        cardLink.setAttribute('aria-label', `Read article: ${article.title || 'Untitled story'}`);
        card.append(cardLink);

        const image = document.createElement(featured ? 'figure' : 'div');
        image.className = featured ? 'featured-thumbnail' : 'news-card-image';
        appendImage(image, article.image_url, article.title || 'news story', featured ? '' : '');
        cardLink.append(image);

        const body = featured ? document.createElement('div') : cardLink;
        if (featured) {
            body.className = 'article-copy';
            cardLink.append(body);
        }

        const statusRow = document.createElement('div');
        statusRow.className = 'article-status-row';
        statusRow.append(makeElement('span', article.category || 'News', 'article-kicker'));
        if (article.is_premium) statusRow.append(makeElement('span', 'Premium', 'premium-tag'));
        if (article.is_breaking) {
            statusRow.append(makeElement('span', 'Breaking', 'breaking-status'));
        }
        if (latest) {
            statusRow.append(makeElement('span', 'Latest', 'latest-status'));
        }
        body.append(statusRow);
        const title = makeElement('h3', article.title || 'Untitled story');
        body.append(title);
        body.append(makeElement(
            'div',
            `Published: ${formatDate(article.created_at)} | By: ${normalizeAuthor(article.author)}`,
            'article-meta'
        ));

        body.append(makeElement('p', article.preview || 'Read the full story for more details.'));

        const readMore = makeElement('span', 'Read more', 'read-more');
        body.append(readMore);
        return card;
    };

    const renderArticles = (items) => {
        articleContainer.replaceChildren();
        if (!items.length) {
            const message = activeCategory === 'breaking'
                ? 'No live or breaking stories right now.'
                : 'No published articles in this section yet.';
            articleContainer.append(makeElement('p', message, 'data-status'));
            return;
        }

        const sortedItems = newestFirst(items);
        articleContainer.append(makeArticleCard(sortedItems[0], true, true));
        if (sortedItems.length > 1) {
            articleContainer.append(makeElement('h2', 'More News', 'more-news-title'));
            sortedItems.slice(1).forEach((article) => {
                articleContainer.append(makeArticleCard(article, false, false));
            });
        }
    };

    const renderTrending = (items) => {
        trendingList.replaceChildren();
        if (!items.length) {
            trendingList.append(makeElement('li', 'No trending stories yet.', 'data-status'));
            return;
        }
        items.forEach((article) => {
            const item = document.createElement('li');
            const link = makeElement('a', article.title || 'Untitled story');
            link.href = articleUrl(article);
            item.append(link);
            trendingList.append(item);
        });
    };

    const renderTopics = (items) => {
        topicItems.replaceChildren();
        if (!items.length) {
            topicItems.append(makeElement('li', 'No reader topics have been submitted yet.', 'data-status'));
            return;
        }
        items.forEach((topic) => {
            const item = document.createElement('li');
            item.append(makeElement('strong', topic.title || 'Untitled topic'));
            const body = String(topic.body || '').trim();
            if (body) {
                const excerpt = body.length > 180 ? `${body.slice(0, 177)}…` : body;
                item.append(makeElement('p', excerpt));
            }
            item.append(makeElement('p', `Submitted ${formatDate(topic.created_at)}`));
            topicItems.append(item);
        });
    };

    const renderAds = (items) => {
        adsList.replaceChildren();
        if (!items.length) {
            adsList.append(makeElement('p', 'No active advertisements at this time.', 'data-status'));
            return;
        }

        items.forEach((ad) => {
            const targetUrl = safeWebUrl(ad.target_url);
            const card = document.createElement(targetUrl ? 'a' : 'article');
            card.className = 'live-ad-card';
            if (targetUrl) {
                card.href = targetUrl;
                card.target = '_blank';
                card.rel = 'noopener noreferrer sponsored';
                card.setAttribute('aria-label', `${ad.title || 'Advertisement'} (opens in a new tab)`);
            }

            const label = makeElement('p', 'ADVERTISEMENT', 'live-ad-label');
            card.append(label);
            const imageUrl = safeImageUrl(ad.image_url);
            if (imageUrl) {
                const image = document.createElement('img');
                image.className = 'live-ad-image';
                image.src = imageUrl;
                image.alt = ad.title ? `Advertisement: ${ad.title}` : 'Advertisement';
                image.loading = 'lazy';
                card.append(image);
            }

            const copy = document.createElement('div');
            copy.className = 'live-ad-copy';
            copy.append(makeElement('p', ad.title || 'Sponsored content', 'live-ad-title'));
            const text = String(ad.body || '').trim();
            if (text) copy.append(makeElement('p', text, 'live-ad-text'));
            if (!targetUrl) copy.append(makeElement('p', 'This advertisement has an invalid destination link.', 'ad-link-warning'));
            card.append(copy);
            adsList.append(card);
        });
    };

    const loadArticles = async (silent = false) => {
        if (!client) throw new Error(networkErrorMessage);
        if (!silent) showStatus(homepageStatus, 'Loading the latest articles…', false);
        const { data, error } = await client.rpc('get_public_article_previews');
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        articles = data;
        const filteredArticles = activeCategory === 'all'
            ? articles
            : activeCategory === 'breaking'
                ? articles.filter((article) => article.is_breaking)
                : articles.filter((article) => String(article.category || '').toLowerCase() === activeCategory.toLowerCase());
        renderArticles(filteredArticles);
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
        clearStatus(homepageStatus);
    };

    const refreshPublishedStories = async () => {
        if (!navigator.onLine || storyRefreshInProgress || document.hidden || !client) return;
        storyRefreshInProgress = true;
        try {
            const results = await Promise.allSettled([loadArticles(true), loadTrending()]);
            if (results[0].status === 'rejected') {
                showStatus(homepageStatus, `Automatic story refresh failed: ${errorMessage(results[0].reason)}`, true);
                console.error('Automatically refreshing stories failed:', results[0].reason);
            }
            if (results[1].status === 'rejected') {
                console.error('Automatically refreshing trending stories failed:', results[1].reason);
            }
        } finally {
            storyRefreshInProgress = false;
        }
    };

    const loadTrending = async () => {
        if (!client) throw new Error(networkErrorMessage);
        const { data, error } = await client
            .from('articles')
            .select('id,title,views,created_at')
            .order('views', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false })
            .limit(5);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderTrending(data);
    };

    const loadTopics = async () => {
        if (!client) throw new Error(networkErrorMessage);
        const { data, error } = await client
            .from('topics')
            .select('id,title,body,created_at')
            .order('created_at', { ascending: false })
            .limit(5);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderTopics(data);
    };

    const loadAds = async () => {
        if (!client) throw new Error(networkErrorMessage);
        const { data, error } = await client
            .from('ads')
            .select('id,title,target_url,image_url,body,is_active,created_at')
            .eq('is_active', true)
            .order('created_at', { ascending: false })
            .limit(5);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderAds(data);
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
        if (isSignup) {
            if (!firstName.value.trim() && $('#subscribeFirstName').value.trim()) firstName.value = $('#subscribeFirstName').value.trim();
            if (!otherNames.value.trim() && $('#subscribeOtherNames').value.trim()) otherNames.value = $('#subscribeOtherNames').value.trim();
        }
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

    const setSubscriptionIdentity = (user) => {
        const firstNameInput = $('#subscribeFirstName');
        const otherNamesInput = $('#subscribeOtherNames');
        const emailInput = $('#subscribeEmail');
        firstNameInput.readOnly = false;
        otherNamesInput.readOnly = false;
        emailInput.readOnly = false;
        if (!user) {
            firstNameInput.value = '';
            otherNamesInput.value = '';
            emailInput.value = '';
            return;
        }

        const legalName = String(user.user_metadata && user.user_metadata.full_name || '').trim();
        if (legalName) {
            const nameParts = legalName.split(/\s+/);
            firstNameInput.value = nameParts.shift() || '';
            otherNamesInput.value = nameParts.join(' ');
            firstNameInput.readOnly = true;
            otherNamesInput.readOnly = true;
        }
        if (user.email) {
            emailInput.value = user.email;
            emailInput.readOnly = true;
        }
    };

    const requireClient = () => {
        if (!client) throw new Error(networkErrorMessage);
    };

    const errorMessage = (error) => {
        if (isNetworkFailure(error)) return networkErrorMessage;
        const rawMessage = error && error.message ? error.message : String(error);
        return rawMessage.replace(/\bpaystack\b/gi, 'M-Pesa payment service');
    };

    const getCurrentUser = async () => {
        requireClient();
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
        $('#year').textContent = String(new Date().getFullYear());
        Object.values(modals).forEach((modal) => {
            if (modal) modal.setAttribute('aria-hidden', 'true');
        });
        articleContainer.replaceChildren(makeElement('p', 'Loading the latest articles…', 'data-status'));

        if (!client) {
            showStatus(homepageStatus, networkErrorMessage, true);
            renderArticles([]);
            renderTrending([]);
            renderTopics([]);
            renderAds([]);
        } else {
            loadArticles().catch((error) => {
                articleContainer.replaceChildren(makeElement('p', normalizeUserMessage(`Could not load articles: ${errorMessage(error)}`), 'data-status'));
                showStatus(homepageStatus, `Article service error: ${errorMessage(error)}`, true);
                console.error('Loading articles failed:', error);
            });
            loadTrending().catch((error) => {
                renderTrending([]);
                const message = makeElement('li', normalizeUserMessage(`Could not load trending stories: ${errorMessage(error)}`), 'data-status');
                trendingList.replaceChildren(message);
                console.error('Loading trending stories failed:', error);
            });
            loadTopics().catch((error) => {
                topicItems.replaceChildren(makeElement('li', normalizeUserMessage(`Could not load reader topics: ${errorMessage(error)}`), 'data-status'));
                console.error('Loading reader topics failed:', error);
            });
            loadAds().catch((error) => {
                adsList.replaceChildren(makeElement('p', normalizeUserMessage(`Could not load advertisements: ${errorMessage(error)}`), 'data-status'));
                console.error('Loading advertisements failed:', error);
            });
            window.setInterval(refreshPublishedStories, 30000);
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) refreshPublishedStories();
            });
        }

        $('#subscribeBtn').addEventListener('click', (event) => {
            event.preventDefault();
            setSubscriptionIdentity(activeUser);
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
                requireClient();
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
                requireClient();
                const emailRedirectUrl = new URL(window.location.href);
                emailRedirectUrl.search = '';
                emailRedirectUrl.hash = '';
                emailRedirectUrl.searchParams.set('login', '1');
                const result = authMode === 'signup'
                    ? await client.auth.signUp({
                        email,
                        password,
                        options: {
                            data: { full_name: legalName },
                            emailRedirectTo: emailRedirectUrl.href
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
                    if (authMode === 'signup') pendingSubscribe = true;
                    showInlineMessage(
                        loginMessage,
                        authMode === 'signup'
                            ? 'Check your email and confirm your address. Then log in to choose a plan and read the full news.'
                            : 'Confirm your email address before signing in to read the full news.',
                        false
                    );
                    return;
                }
                activeUser = result.data.user;
                setLoginButton(activeUser);
                setSubscriptionIdentity(activeUser);
                showInlineMessage(loginMessage, '', false);
                $('#loginForm').reset();
                if (!await ensurePaidAccountAccess(activeUser)) return;
                closeAllModals();
                if (pendingTopic && activeUser) {
                    pendingTopic = false;
                    openModal(modals.postTopic);
                } else if (pendingSubscribe && activeUser) {
                    pendingSubscribe = false;
                    const fullName = activeUser.user_metadata && activeUser.user_metadata.full_name
                        ? String(activeUser.user_metadata.full_name).trim()
                        : '';
                    if (fullName) {
                        const nameParts = fullName.split(/\s+/);
                        $('#subscribeFirstName').value = nameParts.shift() || '';
                        $('#subscribeOtherNames').value = nameParts.join(' ');
                        $('#subscribeName').value = fullName;
                    }
                    if (!$('#subscribeEmail').value.trim()) $('#subscribeEmail').value = activeUser.email || '';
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
                requireClient();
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

        $('#subscribeForm').addEventListener('submit', async function (event) {
            event.preventDefault();
            if (!this.reportValidity()) return;
            const submitButton = $('button[type="submit"]', this);
            const originalButtonText = submitButton.textContent;
            submitButton.disabled = true;
            submitButton.textContent = 'Processing…';
            const planId = $('#subscribePlan').value;
            const plan = subscriptionPlans[planId];
            if (!plan) {
                showInlineMessage(subscriptionMessage, 'Choose a valid subscription plan.', true);
                submitButton.disabled = false;
                submitButton.textContent = originalButtonText;
                return;
            }
            try {
                const user = await getCurrentUser();
                if (!user) {
                    pendingSubscribe = true;
                    closeAllModals();
                    setAuthMode('signup');
                    if (!$('#loginEmail').value.trim()) {
                        $('#loginEmail').value = $('#subscribeEmail').value.trim();
                    }
                    showInlineMessage(loginMessage, 'Create an account or sign in before requesting a subscription.', false);
                    openModal(modals.login);
                    return;
                }
                activeUser = user;
                setLoginButton(user);
                updateAccountStatusBadge(user);
                if (await hasActiveSubscription(user.id)) {
                    showInlineMessage(subscriptionMessage, 'Your account already has an active subscription.', false);
                    return;
                }
                setSubscriptionIdentity(user);
                const firstName = $('#subscribeFirstName').value.trim();
                const otherNames = $('#subscribeOtherNames').value.trim();
                if (!firstName || !otherNames) {
                    showInlineMessage(subscriptionMessage, 'Enter both your first name and other names as they appear on your ID.', true);
                    (!firstName ? $('#subscribeFirstName') : $('#subscribeOtherNames')).focus();
                    return;
                }
                const fullName = `${firstName} ${otherNames}`.trim();
                $('#subscribeName').value = fullName;
                const email = String(user.email || '').trim().toLowerCase();
                if (!email) throw new Error('Your account does not have a verified email address. Sign in with an email-confirmed account before subscribing.');
                const paymentMethod = $('input[name="paymentMethod"]:checked').value;
                if (!['mpesa', 'paypal'].includes(paymentMethod)) {
                    throw new Error('Choose M-Pesa or PayPal as your payment method.');
                }
                const normalizedPhone = normalizeKenyanMobile($('#subscribePhone').value);
                if (paymentMethod === 'mpesa' && !normalizedPhone) {
                    showInlineMessage(subscriptionMessage, 'Enter a valid Kenyan mobile number, such as 0712345678, 0112345678, or +254712345678.', true);
                    $('#subscribePhone').focus();
                    return;
                }
                const phone = paymentMethod === 'mpesa' ? normalizedPhone : '';
                if (paymentMethod === 'mpesa') {
                    const { data: payment, error: paymentError } = await client.functions.invoke('hyper-api', {
                        body: {
                            full_name: fullName,
                            email,
                            phone: phone.replace(/^\+/, ''),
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
                        subscriptionMessage,
                        payment.reused
                            ? 'A payment is already awaiting confirmation. Check your phone; do not pay twice.'
                            : 'Check your phone for the M-Pesa PIN prompt.',
                        false
                    );
                    submitButton.textContent = 'Waiting for payment…';

                    let paymentAttempts = 0;
                    while (paymentAttempts < 40) {
                        paymentAttempts += 1;
                        await new Promise((resolve) => window.setTimeout(resolve, 3000));
                        const { data: verification, error: verificationError } = await client.functions.invoke('hyper-api', {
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
                            showInlineMessage(subscriptionMessage, 'The payment was not completed. You can try again.', true);
                            return;
                        }
                    }
                    showInlineMessage(
                        subscriptionMessage,
                        'Payment confirmation is still pending. Keep this page open and try verifying again shortly.',
                        true
                    );
                    return;
                }

                const { data: pendingRows, error: pendingError } = await client
                    .from('subscriptions')
                    .select('id')
                    .eq('user_id', user.id)
                    .eq('status', 'pending')
                    .limit(1);
                if (pendingError) throw pendingError;
                if (Array.isArray(pendingRows) && pendingRows.length) {
                    showInlineMessage(subscriptionMessage, 'You already have a pending subscription request. The newsroom will verify its payment reference.', false);
                    return;
                }
                const paymentReference = $('#paymentReference').value.trim();
                if (!paymentReference) throw new Error('Enter the payment reference so the newsroom can verify your request.');
                const { error } = await client.from('subscriptions').insert({
                    user_id: user.id,
                    full_name: fullName,
                    email,
                    phone,
                    plan: planId,
                    amount_kes: plan.amount,
                    payment_method: paymentMethod,
                    payment_reference: paymentReference
                });
                if (error) throw error;
                this.reset();
                $('input[name="paymentMethod"][value="mpesa"]').checked = true;
                updatePaymentUI();
                showInlineMessage(
                    subscriptionMessage,
                    `${plan.label} request recorded as pending. The newsroom must verify the Ksh ${plan.amount.toLocaleString('en-KE')} payment before your subscription becomes active.`,
                    false
                );
            } catch (error) {
                showInlineMessage(subscriptionMessage, `Subscription request failed: ${errorMessage(error)}`, true);
            } finally {
                submitButton.disabled = false;
                submitButton.textContent = originalButtonText;
            }
        });

        const updatePaymentUI = () => {
            $$('.payment-method').forEach((label) => label.classList.remove('selected'));
            const checked = $('input[name="paymentMethod"]:checked');
            if (!checked) return;
            checked.closest('.payment-method').classList.add('selected');
            const referencePlaceholders = {
                paypal: 'Enter PayPal transaction ID'
            };
            const referenceInput = $('#paymentReference');
            const isMpesa = checked.value === 'mpesa';
            const phoneInput = $('#subscribePhone');
            $('#subscribePhoneGroup').hidden = !isMpesa;
            phoneInput.required = isMpesa;
            $('#paymentReferenceGroup').hidden = isMpesa;
            referenceInput.required = !isMpesa;
            referenceInput.placeholder = referencePlaceholders[checked.value];
            $('#subscriptionCheckoutNote').textContent = isMpesa
                ? 'M-Pesa sends an automatic STK Push through hyper-api.'
                : 'Send payment to theskynationmedia@gmail.com and enter your PayPal transaction ID. Requests stay pending until verified.';
            $('#paymentReferenceHelp').textContent = 'Enter your PayPal transaction ID; the newsroom will verify it before activating your subscription.';
        };
        $$('input[name="paymentMethod"]').forEach((radio) => radio.addEventListener('change', updatePaymentUI));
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
                try {
                    await loadTopics();
                } catch (error) {
                    showInlineMessage(
                        topicMessage,
                        `Your topic was submitted, but the topic list could not be refreshed: ${errorMessage(error)}`,
                        true
                    );
                    console.error('Refreshing topics after submission failed:', error);
                }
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
                $$('.nav-link').forEach((item) => item.classList.remove('active'));
                link.classList.add('active');
                activeCategory = link.dataset.category === 'home' || link.dataset.category === 'news'
                    ? 'all'
                    : link.textContent.trim();
                currentCategory.textContent = activeCategory === 'all' ? 'Latest Articles' : activeCategory;
                const filtered = activeCategory === 'all'
                    ? articles
                    : articles.filter((article) => String(article.category || '').toLowerCase() === activeCategory.toLowerCase());
                renderArticles(filtered);
                if (!articles.length) showStatus(homepageStatus, 'Loading the latest articles…', false);
            });
        });

        $('#liveUpdatesBtn').addEventListener('click', (event) => {
            event.preventDefault();
            activeCategory = 'breaking';
            $$('.nav-link').forEach((item) => item.classList.remove('active'));
            currentCategory.textContent = 'Live & Breaking Stories';
            renderArticles(articles.filter((article) => article.is_breaking));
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

        if (client) {
            getCurrentUser().then((user) => {
                activeUser = user;
                setLoginButton(activeUser);
                ensurePaidAccountAccess(activeUser);
            }).catch((error) => {
                showInlineMessage(loginMessage, `Could not restore your session: ${errorMessage(error)}`, true);
            });
            client.auth.onAuthStateChange((_event, session) => {
                const user = session && session.user ? session.user : null;
                activeUser = user;
                setLoginButton(user);
                setSubscriptionIdentity(user);
                window.setTimeout(() => ensurePaidAccountAccess(user), 0);
            });
        }

        const pageQuery = new URLSearchParams(window.location.search);
        const requestedPlan = pageQuery.get('plan');
        if (requestedPlan && subscriptionPlans[requestedPlan]) {
            $('#subscribePlan').value = requestedPlan;
        }
        if (pageQuery.get('signup') === '1') {
            pendingSubscribe = true;
            setAuthMode('signup');
            openModal(modals.login);
        } else if (pageQuery.get('login') === '1') {
            pendingSubscribe = true;
            getCurrentUser().then(async (user) => {
                if (user) {
                    activeUser = user;
                    setLoginButton(user);
                    setSubscriptionIdentity(user);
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
