(async () => {
    'use strict';

    await (window.skyNationSupabaseReady || Promise.resolve());
    const client = window.skyNationSupabase;
    const $ = (selector) => document.querySelector(selector);
    const loginPanel = $('#loginPanel');
    const mfaPanel = $('#mfaPanel');
    const mfaEnrollment = $('#mfaEnrollment');
    const mfaChallenge = $('#mfaChallenge');
    const mfaStatus = $('#mfaStatus');
    const adminPanel = $('#adminPanel');
    const loginStatus = $('#adminLoginStatus');
    const articleStatus = $('#articlesStatus');
    const topicsStatus = $('#topicsStatus');
    const adsStatus = $('#adsStatus');
    const subscriptionsStatus = $('#subscriptionsStatus');
    const storySubmissionsStatus = $('#storySubmissionsStatus');
    const publishStatus = $('#publishStatus');
    const adFormStatus = $('#adFormStatus');
    const publishButton = $('#publishButton');
    const saveAdButton = $('#saveAdButton');
    let adminUser = null;
    let mfaFactorId = null;
    const networkErrorMessage = 'Network error, please refresh.';
    const networkFailurePattern = /failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|could not choose the best candidate function|failed to send (?:a )?request to the edge function|supabase|sdk|edge function|database (?:is )?(?:unreachable|connection|request|fetch)|functionsfetcherror|err_network|err_connection|internetdisconnected|econn(?:reset|refused|aborted)|etimedout|enotfound|eai_again|connection (?:refused|reset|timed out|failed|lost)|(?:request )?timed out|offline/i;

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

    const setStatus = (element, message, state) => {
        element.textContent = normalizeUserMessage(message);
        if (state) element.dataset.state = state;
        else delete element.dataset.state;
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
            : date.toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: 'numeric' });
    };

    const requireClient = () => {
        if (!client) throw new Error(networkErrorMessage);
    };

    const requireAdmin = () => {
        if (!adminUser) throw new Error('Sign in with an authorized admin account first.');
    };

    const showLoginPanel = () => {
        loginPanel.hidden = false;
        mfaPanel.hidden = true;
        adminPanel.hidden = true;
    };

    const showMfaPanel = (mode, message) => {
        loginPanel.hidden = true;
        mfaPanel.hidden = false;
        adminPanel.hidden = true;
        mfaEnrollment.hidden = mode !== 'enroll';
        mfaChallenge.hidden = mode !== 'challenge';
        $('#mfaTitle').textContent = mode === 'enroll'
            ? 'Set up admin two-factor authentication'
            : 'Verify admin sign-in';
        setStatus(mfaStatus, message, '');
    };

    const startMfaEnrollment = async (unverifiedFactors) => {
        for (const factor of unverifiedFactors) {
            const { error } = await client.auth.mfa.unenroll({ factorId: factor.id });
            if (error) throw error;
        }

        const { data, error } = await client.auth.mfa.enroll({
            factorType: 'totp',
            friendlyName: 'Newsroom admin authenticator'
        });
        if (error) throw error;
        mfaFactorId = data.id;
        $('#mfaQrCode').src = data.totp.qr_code;
        $('#mfaEnrollmentCode').value = '';
        showMfaPanel('enroll', 'Scan the QR code, then enter the current six-digit code to enable MFA.');
    };

    const storagePathFromPublicUrl = (value) => {
        if (!value) return null;
        try {
            const url = new URL(value);
            const expectedUrl = client.storage.from('article-images').getPublicUrl('__origin-check__').data.publicUrl;
            if (url.origin !== new URL(expectedUrl).origin) return null;
            const prefix = '/storage/v1/object/public/article-images/';
            const index = url.pathname.indexOf(prefix);
            return index < 0 ? null : decodeURIComponent(url.pathname.slice(index + prefix.length));
        } catch (error) {
            return null;
        }
    };

    const safeHttpUrl = (value) => {
        try {
            const url = new URL(value);
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
        } catch (error) {
            return null;
        }
    };

    const renderArticles = (items) => {
        const list = $('#adminArticles');
        list.replaceChildren();
        const count = $('#articleCount');
        if (count) count.textContent = String(items.length);
        if (!items.length) {
            list.append(makeElement('li', 'No articles have been published yet.', 'status'));
            return;
        }

        items.forEach((article) => {
            const item = document.createElement('li');
            const details = document.createElement('div');
            details.append(makeElement('h3', article.title || 'Untitled article'));
            details.append(makeElement(
                'p',
                `${article.category || 'News'} · ${formatDate(article.created_at)} · ${Number(article.views) || 0} views`
            ));

            const actions = document.createElement('div');
            actions.className = 'item-actions';
            const breakingButton = makeElement('button', article.is_breaking ? 'Unmark breaking' : 'Mark breaking');
            breakingButton.type = 'button';
            breakingButton.className = 'secondary';
            breakingButton.dataset.action = 'toggle-breaking';
            breakingButton.dataset.id = String(article.id);
            breakingButton.dataset.value = String(!article.is_breaking);

            const deleteButton = makeElement('button', 'Delete');
            deleteButton.type = 'button';
            deleteButton.className = 'danger';
            deleteButton.dataset.action = 'delete-article';
            deleteButton.dataset.id = String(article.id);

            actions.append(breakingButton, deleteButton);
            item.append(details, actions);
            list.append(item);
        });
    };

    const renderTopics = (items) => {
        const list = $('#adminTopics');
        list.replaceChildren();
        const count = $('#topicCount');
        if (count) count.textContent = String(items.length);
        if (!items.length) {
            list.append(makeElement('li', 'No reader topics have been submitted.', 'status'));
            return;
        }

        items.forEach((topic) => {
            const item = document.createElement('li');
            const details = document.createElement('div');
            details.append(makeElement('h3', topic.title || 'Untitled topic'));
            details.append(makeElement('p', `${formatDate(topic.created_at)} · Submitted by an authenticated reader`));
            const body = String(topic.body || '').trim();
            if (body) details.append(makeElement('p', body.length > 300 ? `${body.slice(0, 297)}…` : body));

            const deleteButton = makeElement('button', 'Delete');
            deleteButton.type = 'button';
            deleteButton.className = 'danger';
            deleteButton.dataset.action = 'delete-topic';
            deleteButton.dataset.id = String(topic.id);
            item.append(details, deleteButton);
            list.append(item);
        });
    };

    const renderAds = (items) => {
        const list = $('#adminAds');
        list.replaceChildren();
        if (!items.length) {
            list.append(makeElement('li', 'No advertisements have been created yet.', 'status'));
            return;
        }

        items.forEach((ad) => {
            const item = document.createElement('li');
            const details = document.createElement('div');
            details.append(makeElement('h3', ad.title || 'Untitled advertisement'));
            details.append(makeElement(
                'p',
                `${ad.is_active ? 'Active' : 'Hidden'} · ${formatDate(ad.created_at)}`
            ));
            const target = safeHttpUrl(ad.target_url);
            details.append(makeElement('p', target || 'Invalid target URL'));
            if (ad.body) details.append(makeElement('p', ad.body));
            const imageUrl = storagePathFromPublicUrl(ad.image_url) !== null ? ad.image_url : null;
            if (imageUrl) {
                const image = document.createElement('img');
                image.className = 'ad-preview';
                image.src = imageUrl;
                image.alt = `Preview of ${ad.title || 'advertisement'}`;
                image.loading = 'lazy';
                details.append(image);
            }

            const actions = document.createElement('div');
            actions.className = 'item-actions';
            const toggleButton = makeElement('button', ad.is_active ? 'Hide ad' : 'Show ad');
            toggleButton.type = 'button';
            toggleButton.className = 'secondary';
            toggleButton.dataset.action = 'toggle-ad';
            toggleButton.dataset.id = String(ad.id);
            toggleButton.dataset.value = String(!ad.is_active);

            const deleteButton = makeElement('button', 'Delete');
            deleteButton.type = 'button';
            deleteButton.className = 'danger';
            deleteButton.dataset.action = 'delete-ad';
            deleteButton.dataset.id = String(ad.id);

            actions.append(toggleButton, deleteButton);
            item.append(details, actions);
            list.append(item);
        });
    };

    const loadArticles = async () => {
        const { data, error } = await client
            .from('articles')
            .select('id,title,category,author,image_url,is_breaking,views,created_at')
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderArticles(data);
        setStatus(articleStatus, '', '');
    };

    const loadTopics = async () => {
        const { data, error } = await client
            .from('topics')
            .select('id,title,body,created_at')
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderTopics(data);
        setStatus(topicsStatus, '', '');
    };

    const loadAds = async () => {
        const { data, error } = await client
            .from('ads')
            .select('id,title,target_url,image_url,body,is_active,created_at')
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderAds(data);
        setStatus(adsStatus, '', '');
    };

    const renderSubscriptions = (items) => {
        const list = $('#adminSubscriptions');
        list.replaceChildren();
        const count = $('#subscriptionCount');
        if (count) count.textContent = String(items.length);
        if (!items.length) {
            list.append(makeElement('li', 'No subscription requests are waiting.', 'status'));
            return;
        }
        items.forEach((subscription) => {
            const item = document.createElement('li');
            const details = document.createElement('div');
            const planLabels = {
                daily: '1 Day',
                weekly: 'Weekly',
                monthly: 'Monthly',
                quarterly: '3 Months',
                yearly: 'Yearly',
                premium: 'Premium Articles'
            };
            const planLabel = planLabels[subscription.plan] || subscription.plan;
            details.append(makeElement('h3', `${subscription.full_name} · ${planLabel} · Ksh ${Number(subscription.amount_kes).toLocaleString('en-KE')}`));
            details.append(makeElement('p', `${subscription.email} · ${subscription.phone} · ${subscription.status}`));
            details.append(makeElement('p', `Payment reference: ${subscription.payment_reference || 'not supplied'}`));
            details.append(makeElement('p', `Requested ${formatDate(subscription.created_at)}`));

            const actions = document.createElement('div');
            actions.className = 'item-actions';
            if (subscription.status === 'pending') {
                const activateButton = makeElement('button', 'Verify & activate');
                activateButton.type = 'button';
                activateButton.dataset.action = 'activate-subscription';
                activateButton.dataset.id = String(subscription.id);
                activateButton.dataset.plan = subscription.plan;
                const rejectButton = makeElement('button', 'Reject');
                rejectButton.type = 'button';
                rejectButton.className = 'danger';
                rejectButton.dataset.action = 'reject-subscription';
                rejectButton.dataset.id = String(subscription.id);
                actions.append(activateButton, rejectButton);
            }
            item.append(details, actions);
            list.append(item);
        });
    };

    const loadSubscriptions = async () => {
        const { data, error } = await client
            .from('subscriptions')
            .select('id,user_id,full_name,email,phone,plan,amount_kes,payment_method,payment_reference,status,starts_at,ends_at,created_at')
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderSubscriptions(data);
        setStatus(subscriptionsStatus, '', '');
    };

    const renderStorySubmissions = async (items, registeredUsers) => {
        const list = $('#adminStorySubmissions');
        list.replaceChildren();
        const count = $('#storyCount');
        if (count) count.textContent = String(items.length);
        if (!items.length) {
            list.append(makeElement('li', 'No contributor stories have been submitted.', 'status'));
            return;
        }

        const renderedItems = await Promise.all(items.map(async (submission) => {
            const item = document.createElement('li');
            const details = document.createElement('div');
            details.append(makeElement('h3', submission.headline || 'Untitled story'));
            details.append(makeElement('p', `${submission.full_name} · ${submission.email} · ${submission.phone}`));
            details.append(makeElement('p', `Status: ${submission.status} · Submitted ${formatDate(submission.created_at)}`));
            details.append(makeElement(
                'p',
                `Writer registration: ${registeredUsers.has(submission.user_id) ? 'verified' : 'awaiting verification'}`
            ));
            details.append(makeElement('p', `Registration payment reference: ${submission.registration_payment_reference || 'not supplied'}`));
            details.append(makeElement(
                'p',
                `Story fee: ${submission.story_fee_paid ? 'verified' : 'awaiting verification'} · Reference: ${submission.story_payment_reference || 'not supplied'}`
            ));
            const excerpt = String(submission.story_body || '');
            details.append(makeElement('p', excerpt.length > 420 ? `${excerpt.slice(0, 417)}…` : excerpt));

            if (submission.document_url) {
                const { data: signedData, error: signedError } = await client.storage
                    .from('contributor-docs')
                    .createSignedUrl(submission.document_url, 60);
                if (signedError) {
                    details.append(makeElement('p', normalizeUserMessage(`Verification document unavailable: ${errorMessage(signedError)}`), 'status'));
                } else {
                    const documentLink = makeElement('a', 'View verification document');
                    documentLink.href = signedData.signedUrl;
                    documentLink.target = '_blank';
                    documentLink.rel = 'noopener noreferrer';
                    details.append(documentLink);
                }
            }

            const actions = document.createElement('div');
            actions.className = 'item-actions';
            if (!registeredUsers.has(submission.user_id) && submission.registration_payment_reference) {
                const registrationButton = makeElement('button', 'Verify registration fee');
                registrationButton.type = 'button';
                registrationButton.dataset.action = 'verify-registration';
                registrationButton.dataset.id = String(submission.id);
                actions.append(registrationButton);
            }
            if (!submission.story_fee_paid && submission.story_payment_reference) {
                const storyFeeButton = makeElement('button', 'Verify story fee');
                storyFeeButton.type = 'button';
                storyFeeButton.dataset.action = 'verify-story-fee';
                storyFeeButton.dataset.id = String(submission.id);
                actions.append(storyFeeButton);
            }
            if (submission.status === 'pending_review') {
                const canApprove = registeredUsers.has(submission.user_id) && submission.story_fee_paid;
                const approveButton = makeElement('button', 'Approve story');
                approveButton.type = 'button';
                approveButton.disabled = !canApprove;
                approveButton.dataset.action = 'approve-story';
                approveButton.dataset.id = String(submission.id);
                const rejectButton = makeElement('button', 'Reject');
                rejectButton.type = 'button';
                rejectButton.className = 'danger';
                rejectButton.dataset.action = 'reject-story';
                rejectButton.dataset.id = String(submission.id);
                actions.append(approveButton, rejectButton);
            }
            item.append(details, actions);
            return item;
        }));
        renderedItems.forEach((item) => list.append(item));
    };

    const loadStorySubmissions = async () => {
        const { data, error } = await client
            .from('story_submissions')
            .select('id,user_id,full_name,email,phone,headline,story_body,document_url,registration_fee_paid,story_fee_paid,registration_payment_reference,story_payment_reference,status,created_at')
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        const { data: registrations, error: registrationError } = await client
            .from('story_submissions')
            .select('user_id')
            .eq('registration_fee_paid', true);
        if (registrationError) throw registrationError;
        const registeredUsers = new Set((registrations || []).map((item) => item.user_id));
        await renderStorySubmissions(data, registeredUsers);
        setStatus(storySubmissionsStatus, '', '');
    };

    const refreshAdminData = async () => {
        const results = await Promise.allSettled([
            loadArticles(),
            loadTopics(),
            loadAds(),
            loadSubscriptions(),
            loadStorySubmissions()
        ]);
        results.forEach((result, index) => {
            if (result.status === 'rejected') {
                const name = ['articles', 'topics', 'advertisements', 'subscriptions', 'story submissions'][index];
                const element = [articleStatus, topicsStatus, adsStatus, subscriptionsStatus, storySubmissionsStatus][index];
                setStatus(element, `Could not load ${name}: ${errorMessage(result.reason)}`, 'error');
                console.error(`Loading ${name} failed:`, result.reason);
            }
        });
    };

    const verifyAdminSession = async () => {
        requireClient();
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session) {
            adminUser = null;
            mfaFactorId = null;
            showLoginPanel();
            setStatus(loginStatus, '', '');
            return;
        }

        const { data, error } = await client.auth.getUser();
        if (error) throw error;
        if (!data.user) {
            adminUser = null;
            showLoginPanel();
            return;
        }

        if (!data.user.email_confirmed_at) {
            const { error: signOutError } = await client.auth.signOut();
            if (signOutError) throw signOutError;
            adminUser = null;
            showLoginPanel();
            setStatus(loginStatus, 'Confirm the admin email address before signing in.', 'error');
            return;
        }

        const { data: isAdminIdentity, error: identityError } = await client.rpc('is_sky_nation_admin_identity');
        if (identityError) throw identityError;
        if (isAdminIdentity !== true) {
            adminUser = null;
            showLoginPanel();
            setStatus(
                loginStatus,
                'This confirmed account is not authorized for editorial access. An existing admin must authorize it.',
                'error'
            );
            return;
        }

        const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assuranceError) throw assuranceError;
        if (assurance.currentLevel !== 'aal2' || assurance.nextLevel !== 'aal2') {
            const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
            if (factorsError) throw factorsError;
            const verifiedFactor = factors.totp.find((factor) => factor.status === 'verified');
            if (verifiedFactor) {
                mfaFactorId = verifiedFactor.id;
                $('#mfaChallengeCode').value = '';
                showMfaPanel('challenge', 'Enter the code from your authenticator app to continue.');
            } else {
                await startMfaEnrollment(factors.totp.filter((factor) => factor.status === 'unverified'));
            }
            return;
        }

        const { data: isAdmin, error: adminError } = await client.rpc('is_sky_nation_admin');
        if (adminError) throw adminError;
        if (isAdmin !== true) {
            adminUser = null;
            showLoginPanel();
            setStatus(
                loginStatus,
                'This account does not have active editorial authorization.',
                'error'
            );
            return;
        }

        adminUser = data.user;
        loginPanel.hidden = true;
        mfaPanel.hidden = true;
        adminPanel.hidden = false;
        $('#adminIdentity').textContent = `Signed in as ${adminUser.email || 'editor'}`;
        if (!$('#articleAuthor').value.trim()) $('#articleAuthor').value = adminUser.email || 'News Team';
        setStatus(loginStatus, '', '');
        await refreshAdminData();
    };

    const handleLogin = async (event) => {
        event.preventDefault();
        const button = $('#adminLoginButton');
        button.disabled = true;
        setStatus(loginStatus, 'Signing in…', '');
        try {
            requireClient();
            const { error } = await client.auth.signInWithPassword({
                email: $('#adminEmail').value.trim(),
                password: $('#adminPassword').value
            });
            if (error) throw error;
            $('#adminLoginForm').reset();
            await verifyAdminSession();
        } catch (error) {
            const target = mfaPanel.hidden ? loginStatus : mfaStatus;
            setStatus(target, `Sign-in failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const verifyMfaCode = async (event, formId, codeId, buttonId) => {
        event.preventDefault();
        const form = $(formId);
        if (!form.reportValidity()) return;
        const button = $(buttonId);
        button.disabled = true;
        setStatus(mfaStatus, 'Verifying authenticator code…', '');
        try {
            requireClient();
            if (!mfaFactorId) throw new Error('No authenticator factor is available. Sign out and try again.');
            const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({
                factorId: mfaFactorId
            });
            if (challengeError) throw challengeError;
            const { error: verifyError } = await client.auth.mfa.verify({
                factorId: mfaFactorId,
                challengeId: challenge.id,
                code: $(codeId).value.trim()
            });
            if (verifyError) throw verifyError;
            if (formId === '#mfaEnrollmentForm') {
                $('#mfaQrCode').removeAttribute('src');
                $('#mfaEnrollmentForm').reset();
            } else {
                $('#mfaChallengeForm').reset();
            }
            mfaFactorId = null;
            await verifyAdminSession();
        } catch (error) {
            setStatus(mfaStatus, `Authenticator verification failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const handlePublish = async (event) => {
        event.preventDefault();
        if (!$('#articleForm').reportValidity()) return;
        const file = $('#articleImage').files[0] || null;
        if (file && !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
            setStatus(publishStatus, 'Choose a JPEG, PNG, WebP, or AVIF image.', 'error');
            return;
        }
        if (file && file.size > 8 * 1024 * 1024) {
            setStatus(publishStatus, 'The image must be 8 MB or smaller.', 'error');
            return;
        }

        publishButton.disabled = true;
        let uploadedPath = null;
        setStatus(publishStatus, 'Publishing article…', '');
        try {
            requireClient();
            requireAdmin();
            let imageUrl = null;
            if (file) {
                const extension = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : 'img';
                uploadedPath = `${adminUser.id}/${crypto.randomUUID()}.${extension.replace(/[^a-z0-9]/g, '') || 'img'}`;
                const { error: uploadError } = await client.storage
                    .from('article-images')
                    .upload(uploadedPath, file, {
                        cacheControl: '3600',
                        contentType: file.type,
                        upsert: false
                    });
                if (uploadError) throw uploadError;
                const { data: imageData } = client.storage.from('article-images').getPublicUrl(uploadedPath);
                imageUrl = imageData.publicUrl;
            }

            const { error } = await client.from('articles').insert({
                title: $('#articleTitle').value.trim(),
                category: $('#articleCategory').value.trim(),
                content: $('#articleContent').value.trim(),
                image_url: imageUrl,
                author: $('#articleAuthor').value.trim(),
                is_breaking: $('#articleBreaking').checked
            });
            if (error) throw error;
            uploadedPath = null;
        } catch (error) {
            let message = `Publishing failed: ${errorMessage(error)}`;
            if (uploadedPath) {
                try {
                    const { error: cleanupError } = await client.storage.from('article-images').remove([uploadedPath]);
                    if (cleanupError) message += ` Image cleanup also failed: ${cleanupError.message}`;
                } catch (cleanupError) {
                    message += ` Image cleanup also failed: ${cleanupError.message}`;
                }
            }
            setStatus(publishStatus, message, 'error');
            publishButton.disabled = false;
            return;
        }

        $('#articleForm').reset();
        if (adminUser.email) $('#articleAuthor').value = adminUser.email;
        setStatus(publishStatus, 'Article published successfully.', 'success');
        try {
            await loadArticles();
        } catch (error) {
            setStatus(articleStatus, `Article was published, but the list could not be refreshed: ${errorMessage(error)}`, 'error');
            console.error('Refreshing articles after publishing failed:', error);
        } finally {
            publishButton.disabled = false;
        }
    };

    const handleAdPublish = async (event) => {
        event.preventDefault();
        if (!$('#adForm').reportValidity()) return;

        const targetUrl = safeHttpUrl($('#adTargetUrl').value.trim());
        if (!targetUrl) {
            setStatus(adFormStatus, 'Enter a valid HTTP or HTTPS destination URL.', 'error');
            return;
        }
        const file = $('#adImage').files[0] || null;
        if (file && !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
            setStatus(adFormStatus, 'Choose a JPEG, PNG, WebP, or AVIF image.', 'error');
            return;
        }
        if (file && file.size > 8 * 1024 * 1024) {
            setStatus(adFormStatus, 'The image must be 8 MB or smaller.', 'error');
            return;
        }

        saveAdButton.disabled = true;
        let uploadedPath = null;
        setStatus(adFormStatus, 'Saving advertisement…', '');
        try {
            requireClient();
            requireAdmin();
            let imageUrl = null;
            if (file) {
                const extension = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : 'img';
                uploadedPath = `ads/${adminUser.id}/${crypto.randomUUID()}.${extension.replace(/[^a-z0-9]/g, '') || 'img'}`;
                const { error: uploadError } = await client.storage
                    .from('article-images')
                    .upload(uploadedPath, file, {
                        cacheControl: '3600',
                        contentType: file.type,
                        upsert: false
                    });
                if (uploadError) throw uploadError;
                imageUrl = client.storage.from('article-images').getPublicUrl(uploadedPath).data.publicUrl;
            }

            const { error } = await client.from('ads').insert({
                title: $('#adTitle').value.trim(),
                target_url: targetUrl,
                body: $('#adBody').value.trim() || null,
                image_url: imageUrl,
                is_active: $('#adActive').checked,
                created_by: adminUser.id
            });
            if (error) throw error;
            uploadedPath = null;
        } catch (error) {
            let message = `Saving advertisement failed: ${errorMessage(error)}`;
            if (uploadedPath) {
                try {
                    const { error: cleanupError } = await client.storage.from('article-images').remove([uploadedPath]);
                    if (cleanupError) message += ` Image cleanup also failed: ${cleanupError.message}`;
                } catch (cleanupError) {
                    message += ` Image cleanup also failed: ${cleanupError.message}`;
                }
            }
            setStatus(adFormStatus, message, 'error');
            saveAdButton.disabled = false;
            return;
        }

        $('#adForm').reset();
        $('#adActive').checked = true;
        setStatus(adFormStatus, 'Advertisement saved successfully.', 'success');
        try {
            await loadAds();
        } catch (error) {
            setStatus(adsStatus, `Advertisement was saved, but the list could not be refreshed: ${errorMessage(error)}`, 'error');
            console.error('Refreshing advertisements after saving failed:', error);
        } finally {
            saveAdButton.disabled = false;
        }
    };

    const handleArticleAction = async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        button.disabled = true;
        try {
            requireAdmin();
            const id = button.dataset.id;
            let cleanupWarning = null;
            if (button.dataset.action === 'toggle-breaking') {
                const isBreaking = button.dataset.value === 'true';
                const { data, error } = await client
                    .from('articles')
                    .update({ is_breaking: isBreaking })
                    .eq('id', id)
                    .select('id')
                    .maybeSingle();
                if (error) throw error;
                if (!data) throw new Error('Article was not updated.');
            } else if (button.dataset.action === 'delete-article') {
                if (!window.confirm('Delete this article permanently?')) return;
                const { data: article, error: selectError } = await client
                    .from('articles')
                    .select('id,image_url')
                    .eq('id', id)
                    .maybeSingle();
                if (selectError) throw selectError;
                if (!article) throw new Error('Article was not found.');
                const { error: deleteError } = await client.from('articles').delete().eq('id', id);
                if (deleteError) throw deleteError;
                const path = storagePathFromPublicUrl(article.image_url);
                if (path) {
                    try {
                        const { error: storageError } = await client.storage.from('article-images').remove([path]);
                        if (storageError) cleanupWarning = `Article deleted, but its image could not be removed: ${storageError.message}`;
                    } catch (storageError) {
                        cleanupWarning = `Article deleted, but its image could not be removed: ${storageError.message}`;
                    }
                }
            }
            await loadArticles();
            if (cleanupWarning) setStatus(articleStatus, cleanupWarning, 'error');
        } catch (error) {
            setStatus(articleStatus, `Article update failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const handleTopicAction = async (event) => {
        const button = event.target.closest('button[data-action="delete-topic"]');
        if (!button) return;
        if (!window.confirm('Delete this reader topic permanently?')) return;
        button.disabled = true;
        try {
            requireAdmin();
            const { error } = await client.from('topics').delete().eq('id', button.dataset.id);
            if (error) throw error;
            await loadTopics();
        } catch (error) {
            setStatus(topicsStatus, `Topic deletion failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const handleAdAction = async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        button.disabled = true;
        try {
            requireAdmin();
            const id = button.dataset.id;
            let cleanupWarning = null;
            if (button.dataset.action === 'toggle-ad') {
                const { data, error } = await client
                    .from('ads')
                    .update({ is_active: button.dataset.value === 'true' })
                    .eq('id', id)
                    .select('id')
                    .maybeSingle();
                if (error) throw error;
                if (!data) throw new Error('Advertisement was not updated.');
            } else if (button.dataset.action === 'delete-ad') {
                if (!window.confirm('Delete this advertisement permanently?')) return;
                const { data: ad, error: selectError } = await client
                    .from('ads')
                    .select('id,image_url')
                    .eq('id', id)
                    .maybeSingle();
                if (selectError) throw selectError;
                if (!ad) throw new Error('Advertisement was not found.');
                const { error: deleteError } = await client.from('ads').delete().eq('id', id);
                if (deleteError) throw deleteError;
                const path = storagePathFromPublicUrl(ad.image_url);
                if (path) {
                    try {
                        const { error: storageError } = await client.storage.from('article-images').remove([path]);
                        if (storageError) cleanupWarning = `Advertisement deleted, but its image could not be removed: ${storageError.message}`;
                    } catch (storageError) {
                        cleanupWarning = `Advertisement deleted, but its image could not be removed: ${storageError.message}`;
                    }
                }
            }
            await loadAds();
            if (cleanupWarning) setStatus(adsStatus, cleanupWarning, 'error');
        } catch (error) {
            setStatus(adsStatus, `Advertisement update failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const subscriptionExpiry = (plan, start) => {
        const end = new Date(start);
        const durationDays = {
            daily: 1,
            weekly: 7,
            monthly: 30,
            quarterly: 90,
            yearly: 365,
            premium: 365
        }[plan];
        if (!durationDays) throw new Error('Subscription plan duration is invalid.');
        end.setUTCDate(end.getUTCDate() + durationDays);
        return end.toISOString();
    };

    const handleSubscriptionAction = async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        button.disabled = true;
        try {
            requireAdmin();
            const action = button.dataset.action;
            const update = action === 'activate-subscription'
                ? (() => {
                    const startsAt = new Date().toISOString();
                    return {
                        status: 'active',
                        starts_at: startsAt,
                        ends_at: subscriptionExpiry(button.dataset.plan, startsAt),
                        verified_at: startsAt,
                        verified_by: adminUser.id
                    };
                })()
                : { status: 'rejected' };
            const { data, error } = await client
                .from('subscriptions')
                .update(update)
                .eq('id', button.dataset.id)
                .eq('status', 'pending')
                .select('id')
                .maybeSingle();
            if (error) throw error;
            if (!data) throw new Error('Subscription request was not updated.');
            await loadSubscriptions();
            setStatus(subscriptionsStatus, 'Subscription request updated. Verify each payment reference before activation.', 'success');
        } catch (error) {
            setStatus(subscriptionsStatus, `Subscription update failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const handleStorySubmissionAction = async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        button.disabled = true;
        try {
            requireAdmin();
            const id = button.dataset.id;
            const action = button.dataset.action;
            if (action === 'verify-registration') {
                const { data: submission, error: submissionError } = await client
                    .from('story_submissions')
                    .select('user_id')
                    .eq('id', id)
                    .maybeSingle();
                if (submissionError) throw submissionError;
                if (!submission) throw new Error('Story submission was not found.');
                const { data: updatedRows, error } = await client
                    .from('story_submissions')
                    .update({ registration_fee_paid: true })
                    .eq('user_id', submission.user_id)
                    .select('id');
                if (error) throw error;
                if (!updatedRows || updatedRows.length === 0) throw new Error('Writer registration was not updated.');
            } else if (action === 'verify-story-fee') {
                const { data, error } = await client
                    .from('story_submissions')
                    .update({ story_fee_paid: true })
                    .eq('id', id)
                    .select('id')
                    .maybeSingle();
                if (error) throw error;
                if (!data) throw new Error('Story fee was not updated.');
            } else {
                const approved = action === 'approve-story';
                const { data, error } = await client
                    .from('story_submissions')
                    .update({
                        status: approved ? 'approved' : 'rejected',
                        reviewed_at: new Date().toISOString(),
                        reviewed_by: adminUser.id
                    })
                    .eq('id', id)
                    .eq('status', 'pending_review')
                    .select('id')
                    .maybeSingle();
                if (error) throw error;
                if (!data) throw new Error('Story review was not updated.');
            }
            await loadStorySubmissions();
            setStatus(storySubmissionsStatus, 'Story review updated.', 'success');
        } catch (error) {
            setStatus(storySubmissionsStatus, `Story review failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    $('#year').textContent = String(new Date().getFullYear());
    $('#adminLoginForm').addEventListener('submit', handleLogin);
    $('#articleForm').addEventListener('submit', handlePublish);
    $('#adForm').addEventListener('submit', handleAdPublish);
    $('#adminArticles').addEventListener('click', handleArticleAction);
    $('#adminTopics').addEventListener('click', handleTopicAction);
    $('#adminAds').addEventListener('click', handleAdAction);
    $('#adminSubscriptions').addEventListener('click', handleSubscriptionAction);
    $('#adminStorySubmissions').addEventListener('click', handleStorySubmissionAction);
    $('#mfaEnrollmentForm').addEventListener('submit', (event) => {
        verifyMfaCode(event, '#mfaEnrollmentForm', '#mfaEnrollmentCode', '#mfaEnrollmentButton');
    });
    $('#mfaChallengeForm').addEventListener('submit', (event) => {
        verifyMfaCode(event, '#mfaChallengeForm', '#mfaChallengeCode', '#mfaChallengeButton');
    });
    document.querySelectorAll('.dashboard-nav button[data-view]').forEach((button) => {
        button.addEventListener('click', () => {
            const view = button.dataset.view;
            const content = $('#dashboardContent');
            content.dataset.view = view;
            document.querySelectorAll('.dashboard-nav button[data-view]').forEach((navButton) => {
                navButton.classList.toggle('active', navButton === button);
            });
            document.querySelectorAll('.dashboard-content [data-panel]').forEach((panel) => {
                panel.classList.toggle('active', panel.dataset.panel === view);
            });
        });
    });
    $('#mfaSignOut').addEventListener('click', async () => {
        try {
            requireClient();
            const { error } = await client.auth.signOut();
            if (error) throw error;
            adminUser = null;
            mfaFactorId = null;
            showLoginPanel();
            setStatus(loginStatus, 'Signed out.', 'success');
        } catch (error) {
            setStatus(mfaStatus, `Sign out failed: ${errorMessage(error)}`, 'error');
        }
    });
    $('#adminSignOut').addEventListener('click', async () => {
        try {
            requireClient();
            const { error } = await client.auth.signOut();
            if (error) throw error;
            adminUser = null;
            mfaFactorId = null;
            showLoginPanel();
            setStatus(loginStatus, 'Signed out.', 'success');
        } catch (error) {
            setStatus(loginStatus, `Sign out failed: ${errorMessage(error)}`, 'error');
        }
    });

    if (client) {
        client.auth.onAuthStateChange((event, session) => {
            if (!session) {
                adminUser = null;
                mfaFactorId = null;
                showLoginPanel();
                if (event === 'SIGNED_OUT') setStatus(loginStatus, 'Signed out.', 'success');
            }
        });
    }

    if (!client) {
        setStatus(loginStatus, networkErrorMessage, 'error');
    } else {
        verifyAdminSession().catch((error) => {
            adminUser = null;
            showLoginPanel();
            setStatus(loginStatus, `Admin verification failed: ${errorMessage(error)}`, 'error');
            console.error('Admin verification failed:', error);
        });
    }
})().catch(() => {
    const status = document.querySelector('#adminLoginStatus');
    if (status) {
        status.textContent = 'Network error, please refresh.';
        status.dataset.state = 'error';
    }
});
