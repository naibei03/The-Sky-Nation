(async () => {
    'use strict';

    await (window.skyNationSupabaseReady || Promise.resolve());
    const client = window.skyNationSupabase;
    const $ = (selector) => document.querySelector(selector);
    const $$ = (selector) => Array.from(document.querySelectorAll(selector));
    const on = (selector, eventName, handler) => {
        const element = $(selector);
        if (element) element.addEventListener(eventName, handler);
    };
    const setValue = (selector, value) => {
        const element = $(selector);
        if (element) element.value = value;
    };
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
    const overviewStatus = $('#overviewStatus');
    const publishStatus = $('#publishStatus');
    const adFormStatus = $('#adFormStatus');
    const publishButton = $('#publishButton');
    const downloadSitemapButton = document.createElement('button');
    downloadSitemapButton.type = 'button';
    downloadSitemapButton.className = 'secondary';
    downloadSitemapButton.id = 'downloadSitemapButton';
    downloadSitemapButton.textContent = 'Download updated sitemap.xml';
    if (publishButton) publishButton.insertAdjacentElement('afterend', downloadSitemapButton);
    const saveAdButton = $('#saveAdButton');
    let adminUser = null;
    let mfaFactorId = null;
    let inactivityTimerId = null;
    let pendingSignOutMessage = null;
    let lastActivityResetAt = 0;
    let articlesById = new Map();
    let editingArticle = null;
    const inactivityMessage = 'Signed out due to 50 minutes of inactivity. Please log in again.';
    const inactivityTimeoutMs = 50 * 60 * 1000;
    const networkErrorMessage = 'Network error, please refresh.';
    const networkFailurePattern = /failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|database (?:is )?(?:unreachable|connection|request|fetch)|functionsfetcherror|err_network|err_connection|internetdisconnected|econn(?:reset|refused|aborted)|etimedout|enotfound|eai_again|connection (?:refused|reset|timed out|failed|lost)|offline/i;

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
        if (!element) return;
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
        if (!client) throw new Error('Supabase client is not initialized. Reload the page and try again.');
    };

    const requireAdmin = () => {
        if (!adminUser) throw new Error('Sign in with an authorized admin account first.');
    };

    const stopInactivityTimer = () => {
        if (inactivityTimerId !== null) window.clearTimeout(inactivityTimerId);
        inactivityTimerId = null;
    };
    const pendingInlineImageUploads = new Map();

    const cleanupPendingInlineImages = async (keepUrls = []) => {
        const keep = new Set(keepUrls);
        const unusedEntries = [...pendingInlineImageUploads.entries()]
            .filter(([url]) => !keep.has(url));
        if (!unusedEntries.length) return;
        const paths = unusedEntries.map(([, path]) => path);
        const { error } = await client.storage.from('article-images').remove(paths);
        if (error) throw error;
        unusedEntries.forEach(([url]) => pendingInlineImageUploads.delete(url));
    };

    const finalizePendingInlineImages = async (content) => {
        const retainedUrls = [...pendingInlineImageUploads.keys()]
            .filter((url) => content.includes(url));
        let warning = null;
        try {
            await cleanupPendingInlineImages(retainedUrls);
        } catch (error) {
            warning = `Unused inline image cleanup failed: ${errorMessage(error)}`;
            console.error('Cleaning up unused inline article images failed:', error);
        }
        pendingInlineImageUploads.clear();
        return warning;
    };

    const signOutForInactivity = async () => {
        if (!adminUser) return;
        stopInactivityTimer();
        adminUser = null;
        mfaFactorId = null;
        pendingSignOutMessage = inactivityMessage;
        showLoginPanel();
        setStatus(loginStatus, inactivityMessage, 'error');
        try {
            const { error } = await client.auth.signOut();
            if (error) throw error;
        } catch (error) {
            pendingSignOutMessage = null;
            setStatus(loginStatus, `${inactivityMessage} Sign-out could not be confirmed: ${errorMessage(error)}`, 'error');
            console.error('Signing out inactive admin failed:', error);
        }
    };

    const resetInactivityTimer = () => {
        if (!adminUser || !adminPanel || adminPanel.hidden) return;
        const now = Date.now();
        if (lastActivityResetAt && now - lastActivityResetAt >= inactivityTimeoutMs) {
            signOutForInactivity();
            return;
        }
        if (now - lastActivityResetAt < 1000 && inactivityTimerId !== null) return;
        lastActivityResetAt = now;
        stopInactivityTimer();
        inactivityTimerId = window.setTimeout(signOutForInactivity, inactivityTimeoutMs);
    };

    const showLoginPanel = () => {
        stopInactivityTimer();
        if (loginPanel) loginPanel.hidden = false;
        if (mfaPanel) mfaPanel.hidden = true;
        if (adminPanel) adminPanel.hidden = true;
    };

    const showMfaPanel = (mode, message) => {
        stopInactivityTimer();
        if (loginPanel) loginPanel.hidden = true;
        if (mfaPanel) mfaPanel.hidden = false;
        if (adminPanel) adminPanel.hidden = true;
        if (mfaEnrollment) mfaEnrollment.hidden = mode !== 'enroll';
        if (mfaChallenge) mfaChallenge.hidden = mode !== 'challenge';
        const title = $('#mfaTitle');
        if (title) {
            title.textContent = mode === 'enroll'
                ? 'Set up admin two-factor authentication'
                : 'Verify admin sign-in';
        }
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
        const qrCode = $('#mfaQrCode');
        if (qrCode) qrCode.src = data.totp.qr_code;
        setValue('#mfaEnrollmentCode', '');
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

    const articleEditor = $('#articleContent');
    let savedArticleEditorRange = null;
    let activeInlineImageUploads = 0;
    const unsafeArticleTags = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'SVG', 'MATH']);
    const articleBlockTags = new Set(['P', 'DIV', 'H2', 'H3', 'BLOCKQUOTE', 'UL', 'OL', 'LI']);
    const articleInlineTags = new Set(['STRONG', 'B', 'EM', 'I', 'U', 'S', 'SUB', 'SUP', 'A', 'BR']);

    const safeArticleImageUrl = (value) => {
        if (!value) return null;
        try {
            const url = new URL(value, window.location.href);
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
        } catch (error) {
            return null;
        }
    };

    const cleanInlineNode = (node) => {
        if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || '');
        if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
        const tag = node.tagName;
        if (unsafeArticleTags.has(tag)) return document.createDocumentFragment();
        if (tag === 'IMG') {
            const src = safeArticleImageUrl(node.getAttribute('src'));
            if (!src) return document.createDocumentFragment();
            const image = document.createElement('img');
            image.src = src;
            image.alt = (node.getAttribute('alt') || 'Article image').slice(0, 300);
            image.className = 'editor-inline-image';
            return image;
        }
        if (tag === 'FIGURE') {
            const imageNode = node.querySelector('img');
            return imageNode ? cleanInlineNode(imageNode) : document.createDocumentFragment();
        }
        if (articleInlineTags.has(tag)) {
            const element = document.createElement(tag.toLowerCase());
            if (tag === 'A') {
                const href = safeHttpUrl(node.getAttribute('href'));
                if (!href) {
                    const fragment = document.createDocumentFragment();
                    Array.from(node.childNodes).forEach((child) => fragment.append(cleanInlineNode(child)));
                    return fragment;
                }
                element.href = href;
            }
            Array.from(node.childNodes).forEach((child) => element.append(cleanInlineNode(child)));
            return element;
        }
        const fragment = document.createDocumentFragment();
        Array.from(node.childNodes).forEach((child) => fragment.append(cleanInlineNode(child)));
        return fragment;
    };

    const serializeArticleEditor = (root = articleEditor) => {
        const parsed = new DOMParser().parseFromString(root.innerHTML, 'text/html');
        const output = document.createElement('div');
        let paragraph = document.createElement('p');
        const flushParagraph = () => {
            if (paragraph.hasChildNodes()) output.append(paragraph);
            paragraph = document.createElement('p');
        };
        const appendNode = (node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                if (node.textContent.trim()) paragraph.append(document.createTextNode(node.textContent));
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;
            const tag = node.tagName;
            if (tag === 'IMG' || tag === 'FIGURE') {
                const cleanImage = cleanInlineNode(node);
                if (cleanImage.nodeName === 'IMG') {
                    flushParagraph();
                    const figure = document.createElement('figure');
                    figure.append(cleanImage);
                    output.append(figure);
                }
                return;
            }
            if (articleBlockTags.has(tag)) {
                flushParagraph();
                if (tag === 'P' || tag === 'DIV' || tag === 'LI') {
                    Array.from(node.childNodes).forEach(appendNode);
                    flushParagraph();
                    return;
                }
                const element = document.createElement(tag.toLowerCase());
                if (tag === 'UL' || tag === 'OL') {
                    Array.from(node.children).filter((child) => child.tagName === 'LI').forEach((item) => {
                        const listItem = document.createElement('li');
                        Array.from(item.childNodes).forEach((child) => listItem.append(cleanInlineNode(child)));
                        if (listItem.hasChildNodes()) element.append(listItem);
                    });
                } else {
                    Array.from(node.childNodes).forEach((child) => element.append(cleanInlineNode(child)));
                }
                if (element.hasChildNodes()) output.append(element);
                return;
            }
            paragraph.append(cleanInlineNode(node));
        };
        Array.from(parsed.body.childNodes).forEach(appendNode);
        flushParagraph();
        return output.innerHTML;
    };

    const setArticleEditorContent = (value) => {
        const content = String(value || '');
        articleEditor.replaceChildren();
        savedArticleEditorRange = null;
        if (/<(?:p|div|h[1-6]|figure|img|ul|ol|blockquote|br)\b/i.test(content)) {
            const parsed = new DOMParser().parseFromString(content, 'text/html');
            parsed.body.childNodes.forEach((node) => {
                if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) return;
                const wrapper = document.createElement('div');
                wrapper.append(node.cloneNode(true));
                const cleanHtml = serializeArticleEditor(wrapper);
                const cleaned = new DOMParser().parseFromString(cleanHtml, 'text/html');
                articleEditor.append(...Array.from(cleaned.body.childNodes));
            });
        } else {
            content.split(/\r?\n\s*\r?\n/).map((part) => part.trim()).filter(Boolean).forEach((part) => {
                const imageMatch = part.match(/^!\[([^\]\r\n]*)\]\(([^)\s]+)\)$/);
                if (imageMatch && safeArticleImageUrl(imageMatch[2])) {
                    const figure = document.createElement('figure');
                    const image = document.createElement('img');
                    image.src = safeArticleImageUrl(imageMatch[2]);
                    image.alt = imageMatch[1] || 'Article image';
                    image.className = 'editor-inline-image';
                    figure.append(image);
                    articleEditor.append(figure);
                    return;
                }
                const paragraph = document.createElement('p');
                paragraph.textContent = part;
                articleEditor.append(paragraph);
            });
        }
        if (!articleEditor.hasChildNodes()) articleEditor.append(document.createElement('p'));
    };

    const getArticleEditorRange = () => {
        const selection = window.getSelection();
        if (selection && selection.rangeCount && articleEditor.contains(selection.anchorNode)) {
            savedArticleEditorRange = selection.getRangeAt(0).cloneRange();
            return selection.getRangeAt(0).cloneRange();
        }
        if (savedArticleEditorRange && articleEditor.contains(savedArticleEditorRange.startContainer)) {
            return savedArticleEditorRange.cloneRange();
        }
        const range = document.createRange();
        range.selectNodeContents(articleEditor);
        range.collapse(false);
        return range;
    };

    const placeArticleEditorCursorAfter = (node) => {
        const selection = window.getSelection();
        const range = document.createRange();
        range.setStartAfter(node);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        savedArticleEditorRange = range.cloneRange();
    };

    const insertImagePlaceholder = (range, placeholder) => {
        range.deleteContents();
        const startElement = range.startContainer.nodeType === Node.ELEMENT_NODE
            ? range.startContainer
            : range.startContainer.parentElement;
        const block = startElement && startElement.closest('p, div');
        if (block && block !== articleEditor && articleEditor.contains(block)) {
            const trailingRange = range.cloneRange();
            if (block.lastChild) trailingRange.setEndAfter(block.lastChild);
            else trailingRange.collapse(false);
            const trailingParagraph = document.createElement('p');
            trailingParagraph.append(trailingRange.extractContents());
            block.after(placeholder, trailingParagraph);
        } else {
            range.insertNode(placeholder);
            placeholder.after(document.createElement('p'));
        }
    };

    const placeArticleEditorCursorAt = (paragraph) => {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(paragraph);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        savedArticleEditorRange = range.cloneRange();
    };

    const validateInlineImage = (file) => {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
            throw new Error('Choose a JPEG, PNG, WebP, or AVIF image.');
        }
        if (file.size > 8 * 1024 * 1024) throw new Error('The image must be 8 MB or smaller.');
    };

    const uploadInlineImage = async (file, insertionRange) => {
        let uploadedPath = null;
        let uploadCounted = false;
        const placeholder = document.createElement('span');
        placeholder.className = 'editor-image-uploading';
        placeholder.contentEditable = 'false';
        placeholder.setAttribute('role', 'status');
        placeholder.textContent = 'Uploading image…';
        try {
            requireClient();
            requireAdmin();
            validateInlineImage(file);
            const range = insertionRange || getArticleEditorRange();
            insertImagePlaceholder(range, placeholder);
            articleEditor.focus();
            placeArticleEditorCursorAfter(placeholder);
            activeInlineImageUploads += 1;
            uploadCounted = true;
            const extensionByType = {
                'image/jpeg': 'jpg',
                'image/png': 'png',
                'image/webp': 'webp',
                'image/avif': 'avif'
            };
            const extension = file.name && file.name.includes('.')
                ? file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '')
                : extensionByType[file.type];
            uploadedPath = `${adminUser.id}/${crypto.randomUUID()}.${extension || 'img'}`;
            const { error: uploadError } = await client.storage
                .from('article-images')
                .upload(uploadedPath, file, {
                    cacheControl: '3600',
                    contentType: file.type,
                    upsert: false
                });
            if (uploadError) throw uploadError;
            const imageUrl = client.storage.from('article-images').getPublicUrl(uploadedPath).data.publicUrl;
            if (!safeHttpUrl(imageUrl)) throw new Error('The uploaded image URL is invalid.');
            const image = document.createElement('img');
            image.src = imageUrl;
            image.alt = (file.name || 'Article image').replace(/\.[^.]+$/, '').replace(/\s+/g, ' ').trim() || 'Article image';
            image.className = 'editor-inline-image';
            const figure = document.createElement('figure');
            figure.append(image);
            if (!placeholder.isConnected) throw new Error('The image insertion point was removed before the upload finished.');
            placeholder.replaceWith(figure);
            pendingInlineImageUploads.set(imageUrl, uploadedPath);
            uploadedPath = null;
            const trailingParagraph = figure.nextElementSibling;
            if (trailingParagraph && trailingParagraph.tagName === 'P') placeArticleEditorCursorAt(trailingParagraph);
            else placeArticleEditorCursorAfter(figure);
            setStatus(publishStatus, 'Image uploaded and inserted into the article.', 'success');
        } catch (error) {
            placeholder.remove();
            let message = `Inline image could not be added: ${errorMessage(error)}`;
            if (uploadedPath) {
                try {
                    const { error: cleanupError } = await client.storage.from('article-images').remove([uploadedPath]);
                    if (cleanupError) message += ` Cleanup failed: ${errorMessage(cleanupError)}`;
                } catch (cleanupError) {
                    message += ` Cleanup failed: ${errorMessage(cleanupError)}`;
                }
            }
            setStatus(publishStatus, message, 'error');
            console.error('Inserting an inline article image failed:', error);
        } finally {
            if (uploadCounted) activeInlineImageUploads = Math.max(0, activeInlineImageUploads - 1);
        }
    };

    const webhookStorageKey = 'skyNationAutoShareWebhookUrl';
    const defaultWebhookUrl = 'https://hook.eu1.make.com/io1znhfhx8gjkes9khg14tv3k4c3pahm';
    const webhookInput = $('#webhook-url');
    let pendingVideoCaption = '';

    try {
        const savedWebhook = window.localStorage.getItem(webhookStorageKey);
        const safeSavedWebhook = savedWebhook ? safeHttpUrl(savedWebhook.trim()) : null;
        const initialWebhook = safeSavedWebhook && new URL(safeSavedWebhook).protocol === 'https:'
            ? safeSavedWebhook
            : defaultWebhookUrl;
        if (savedWebhook && initialWebhook === defaultWebhookUrl && savedWebhook !== defaultWebhookUrl) {
            console.warn('Ignoring an invalid saved social webhook URL and using the configured fallback.');
        }
        if (webhookInput) webhookInput.value = initialWebhook;
    } catch (error) {
        if (webhookInput) webhookInput.value = defaultWebhookUrl;
        setStatus(publishStatus, 'Webhook settings could not be restored from this browser.', 'error');
    }

    const getWebhookUrl = () => {
        const inputValue = webhookInput ? webhookInput.value.trim() : '';
        let storedValue = '';
        try {
            storedValue = window.localStorage.getItem(webhookStorageKey) || '';
        } catch (error) {
            console.warn('Could not read the saved social webhook URL:', error);
        }

        const candidates = inputValue
            ? [inputValue]
            : [storedValue.trim(), defaultWebhookUrl];
        for (const value of candidates) {
            if (!value) continue;
            const safeUrl = safeHttpUrl(value);
            if (safeUrl && new URL(safeUrl).protocol === 'https:') return safeUrl;
            if (inputValue) break;
            console.warn('Ignoring an invalid saved social webhook URL and trying the configured fallback.');
        }
        if (inputValue) {
            throw new Error('Use a valid HTTPS webhook URL.');
        }
        return null;
    };

    const getShareTargets = (type) => {
        const fields = type === 'video'
            ? [
                ['shareVideoTikTok', 'tiktok'],
                ['shareVideoWhatsApp', 'whatsapp_channel'],
                ['shareVideoFacebook', 'facebook_page'],
                ['shareVideoYouTube', 'youtube'],
                ['shareVideoX', 'x']
            ]
            : [
                ['shareArticleWhatsApp', 'whatsapp_channel'],
                ['shareArticleFacebook', 'facebook_page'],
                ['shareArticleX', 'x']
            ];
        return fields
            .filter(([id]) => {
                const checkbox = $(`#${id}`);
                return checkbox && checkbox.checked;
            })
            .map(([, target]) => target);
    };

    const updatePublicationType = () => {
        const publicationType = $('#publicationType');
        if (!publicationType) return;
        const isVideo = publicationType.value === 'video';
        const videoUrlField = $('#videoUrlField');
        const videoUrl = $('#video-url');
        const inlineArticleImage = $('#inlineArticleImage');
        const articleImageLabel = $('#articleImageLabel');
        if (videoUrlField) videoUrlField.hidden = !isVideo;
        if (videoUrl) videoUrl.required = isVideo;
        if (inlineArticleImage) {
            const imageField = inlineArticleImage.closest('.field');
            if (imageField) imageField.hidden = isVideo;
        }
        if (articleImageLabel) articleImageLabel.textContent = isVideo ? 'Video thumbnail' : 'Article image';
        if (publishButton) {
            publishButton.textContent = editingArticle
                ? 'Save changes'
                : isVideo ? 'Publish video' : 'Publish article';
        }
    };

    const slugifyTitle = (title, id) => {
        const slug = String(title || '')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return slug || `article-${String(id || '')}`;
    };

    const createPostUrl = (article) => {
        const slug = slugifyTitle(article && article.title, article && article.id);
        const url = new URL(`/article/${encodeURIComponent(slug)}`, window.location.origin);
        if (article && article.id) url.searchParams.set('id', String(article.id));
        return url.href;
    };

    const downloadUpdatedSitemap = async () => {
        downloadSitemapButton.disabled = true;
        setStatus(publishStatus, 'Loading all published articles for the sitemap…', '');
        try {
            const publishedArticles = [];
            const pageSize = 1000;
            for (let offset = 0; ; offset += pageSize) {
                const { data, error } = await client
                    .from('articles')
                    .select('id,title')
                    .eq('publication_status', 'published')
                    .order('id', { ascending: true })
                    .range(offset, offset + pageSize - 1);
                if (error) throw error;
                const page = Array.isArray(data) ? data : [];
                publishedArticles.push(...page);
                if (page.length < pageSize) break;
            }

            const escapeXml = (value) => String(value)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&apos;');
            const urls = [
                'https://skynation.co.ke/',
                ...publishedArticles.map((article) =>
                    `https://skynation.co.ke/article/${encodeURIComponent(slugifyTitle(article.title, article.id))}`
                )
            ];
            const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
                .map((url) => `  <url><loc>${escapeXml(url)}</loc></url>`)
                .join('\n')}\n</urlset>\n`;
            const sitemapUrl = URL.createObjectURL(new Blob([xml], { type: 'application/xml;charset=utf-8' }));
            const downloadLink = document.createElement('a');
            downloadLink.href = sitemapUrl;
            downloadLink.download = 'sitemap.xml';
            downloadLink.click();
            window.setTimeout(() => URL.revokeObjectURL(sitemapUrl), 1000);
            setStatus(publishStatus, `Downloaded sitemap.xml with ${urls.length} URLs, including all published articles and videos.`, 'success');
        } catch (error) {
            setStatus(publishStatus, `Could not generate the sitemap: ${errorMessage(error)}`, 'error');
            console.error('Generating the updated sitemap failed:', error);
        } finally {
            downloadSitemapButton.disabled = false;
        }
    };

    const openShareActions = (article, type, summary, reason) => {
        const panel = $('#postPublishShareActions');
        const status = $('#postPublishShareStatus');
        const links = $('#postPublishShareLinks');
        const url = createPostUrl(article);
        const title = String(article.title || '').trim();
        const caption = [title, String(summary || '').trim(), url].filter(Boolean).join('\n\n');
        pendingVideoCaption = caption;
        links.replaceChildren();
        status.textContent = reason;

        const actions = [
            ['Share on X', `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`],
            ['Share on Facebook', `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`],
            ['Share on WhatsApp', `https://wa.me/254707668915?text=${encodeURIComponent(caption)}`]
        ];
        actions.forEach(([label, href]) => {
            const link = makeElement('a', label, 'button secondary');
            link.href = href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            links.append(link);
        });

        if (type === 'video') {
            const copyButton = makeElement('button', 'Copy video caption + link');
            copyButton.type = 'button';
            copyButton.dataset.action = 'copy-video-caption';
            links.append(copyButton);
            [
                ['Open YouTube Studio', 'https://studio.youtube.com/'],
                ['Upload to TikTok', 'https://www.tiktok.com/upload']
            ].forEach(([label, href]) => {
                const link = makeElement('a', label, 'button secondary');
                link.href = href;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                links.append(link);
            });
        }
        panel.hidden = false;
        panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    const postToSocialWebhook = async (webhookUrl, payload) => {
        if (!webhookUrl) {
            const { data, error } = await client.functions.invoke('social-publish', { body: payload });
            if (error) throw error;
            if (!data || data.delivered !== true) {
                throw new Error(data && data.error ? data.error : 'The server-side webhook did not confirm delivery.');
            }
            return;
        }
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 8000);
        try {
            const response = await window.fetch(webhookUrl, {
                method: 'POST',
                mode: 'cors',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: controller.signal
            });
            if (!response.ok) throw new Error(`Webhook returned HTTP ${response.status}.`);
        } finally {
            window.clearTimeout(timeoutId);
        }
    };

    const renderArticles = (items) => {
        const list = $('#adminArticles');
        list.replaceChildren();
        const navCount = $('#navArticleCount');
        if (navCount) navCount.textContent = String(items.length);
        if (!items.length) {
            list.append(makeElement('li', 'No articles have been published yet.', 'status'));
            return;
        }

        items.forEach((article) => {
            const item = document.createElement('li');
            const editorLink = document.createElement('a');
            editorLink.className = 'story-editor-link';
            editorLink.href = '#publish';
            editorLink.dataset.action = 'edit-article';
            editorLink.dataset.id = String(article.id);
            editorLink.setAttribute('aria-label', `Edit ${article.title || 'untitled story'}`);
            const imageUrl = safeHttpUrl(article.image_url);
            if (imageUrl) {
                const image = document.createElement('img');
                image.className = 'story-editor-image';
                image.src = imageUrl;
                image.alt = '';
                image.loading = 'lazy';
                editorLink.append(image);
            }
            editorLink.append(makeElement('h3', article.title || 'Untitled article'));
            editorLink.append(makeElement(
                'p',
                `${article.category || 'News'} · ${article.content_type === 'video' ? 'Video' : 'Article'} · ${article.publication_status === 'draft' ? 'Draft' : 'Published'} · ${formatDate(article.created_at)} · ${Number(article.views) || 0} views`
            ));
            const excerpt = String(article.preview || '').trim();
            if (excerpt) {
                editorLink.append(makeElement(
                    'p',
                    excerpt.length > 220 ? `${excerpt.slice(0, 217)}…` : excerpt,
                    'story-editor-excerpt'
                ));
            }

            const actions = document.createElement('div');
            actions.className = 'item-actions';
            const editButton = makeElement('button', 'Edit details', 'secondary');
            editButton.type = 'button';
            editButton.dataset.action = 'edit-article';
            editButton.dataset.id = String(article.id);
            actions.append(editButton);
            if (article.publication_status === 'published') {
                const viewLiveLink = makeElement('a', 'View Live', 'button secondary');
                viewLiveLink.href = createPostUrl(article);
                viewLiveLink.target = '_blank';
                viewLiveLink.rel = 'noopener noreferrer';
                actions.append(viewLiveLink);
            } else {
                actions.append(makeElement('span', 'Draft · not public', 'help'));
            }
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
            item.append(editorLink, actions);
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
        const pageSize = 500;
        const articles = [];
        for (let offset = 0; ; offset += pageSize) {
            const { data, error } = await client
                .rpc('get_admin_articles')
                .range(offset, offset + pageSize - 1);
            if (error) throw error;
            if (!Array.isArray(data)) throw new Error(networkErrorMessage);
            if (data.length) {
                const ids = data.map((article) => String(article.id));
                const { data: premiumRows, error: premiumError } = await client
                    .from('premium_articles')
                    .select('article_id')
                    .in('article_id', ids);
                if (premiumError) throw premiumError;
                const premiumIds = new Set((premiumRows || []).map((row) => String(row.article_id)));
                articles.push(...data.map((article) => ({
                    ...article,
                    is_premium: premiumIds.has(String(article.id))
                })));
            }
            if (data.length < pageSize) break;
        }
        articlesById = new Map(articles.map((article) => [String(article.id), article]));
        renderArticles(articles);
        setStatus(articleStatus, '', '');
    };

    const formatMetric = (value) => {
        const number = Number(value);
        return Number.isFinite(number)
            ? new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 }).format(number)
            : '—';
    };

    const loadAdminOverview = async () => {
        const { data, error } = await client.rpc('get_sky_nation_admin_overview');
        if (error) throw error;
        if (!data || typeof data !== 'object') throw new Error('Portal metrics were not returned.');
        const articleCount = Number(data.published_articles) || 0;
        const videoCount = Number(data.published_videos) || 0;
        const metrics = [
            ['#overviewPublishedCount', formatMetric(articleCount + videoCount)],
            ['#overviewContentBreakdown', `${formatMetric(articleCount)} articles · ${formatMetric(videoCount)} videos`],
            ['#overviewViews', formatMetric(data.total_views)],
            ['#overviewReaders', formatMetric(data.registered_readers)],
            ['#overviewSubscribers', formatMetric(data.active_subscribers)],
            ['#overviewRevenue', formatMetric(data.total_revenue_kes)]
        ];
        metrics.forEach(([selector, value]) => {
            const element = $(selector);
            if (element) element.textContent = value;
        });
        setStatus(overviewStatus, `Updated ${new Date().toLocaleTimeString('en-KE')}.`, 'success');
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

    const renderStorySubmissions = (items) => {
        const list = $('#adminStorySubmissions');
        list.replaceChildren();
        const count = $('#storyCount');
        if (count) count.textContent = String(items.length);
        if (!items.length) {
            list.append(makeElement('li', 'No contributor stories have been submitted.', 'status'));
            return;
        }

        const renderedItems = items.map((submission) => {
            const item = document.createElement('li');
            const details = document.createElement('div');
            details.append(makeElement('h3', submission.headline || 'Untitled story'));
            details.append(makeElement('p', `${submission.full_name} · ${submission.email}${submission.phone ? ` · ${submission.phone}` : ''}`));
            details.append(makeElement('p', `Category: ${submission.category || 'Uncategorized'}`));
            details.append(makeElement('p', `Status: ${submission.status} · Submitted ${formatDate(submission.created_at)}`));
            if (submission.writing_experience) {
                details.append(makeElement('p', `Writing experience / background: ${submission.writing_experience}`));
            }
            const excerpt = String(submission.story_body || '');
            details.append(makeElement('p', excerpt.length > 420 ? `${excerpt.slice(0, 417)}…` : excerpt));

            const actions = document.createElement('div');
            actions.className = 'item-actions';
            if (submission.status === 'pending_review') {
                const approveButton = makeElement('button', 'Approve story');
                approveButton.type = 'button';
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
        });
        renderedItems.forEach((item) => list.append(item));
    };

    const loadStorySubmissions = async () => {
        const { data, error } = await client
            .from('story_submissions')
            .select('id,user_id,full_name,email,phone,writing_experience,headline,category,story_body,status,created_at')
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error(networkErrorMessage);
        renderStorySubmissions(data);
        setStatus(storySubmissionsStatus, '', '');
    };

    const refreshAdminData = async () => {
        const results = await Promise.allSettled([
            loadAdminOverview(),
            loadArticles(),
            loadTopics(),
            loadAds(),
            loadSubscriptions(),
            loadStorySubmissions()
        ]);
        results.forEach((result, index) => {
            if (result.status === 'rejected') {
                const name = ['portal overview', 'articles', 'topics', 'advertisements', 'subscriptions', 'story submissions'][index];
                const element = [overviewStatus, articleStatus, topicsStatus, adsStatus, subscriptionsStatus, storySubmissionsStatus][index];
                setStatus(element, `Could not load ${name}: ${errorMessage(result.reason)}`, 'error');
                console.error(`Loading ${name} failed:`, result.reason);
            }
        });
    };

    const setDashboardView = (view) => {
        const content = $('#dashboardContent');
        if (!content) return;
        const navButtons = document.querySelectorAll('.dashboard-nav button[data-view]');
        content.dataset.view = view;
        navButtons.forEach((button) => {
            const active = button.dataset.view === view;
            button.classList.toggle('active', active);
            if (active) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
        document.querySelectorAll('.dashboard-content [data-panel]').forEach((panel) => {
            panel.classList.toggle('active', panel.dataset.panel === view);
        });
    };

    const verifyAdminSession = async () => {
        stopInactivityTimer();
        adminUser = null;
        mfaFactorId = null;
        if (adminPanel) adminPanel.hidden = true;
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

        if (String(data.user.email || '').trim().toLowerCase() !== 'naibeisamwel19@gmail.com') {
            showLoginPanel();
            setStatus(loginStatus, 'This confirmed email is not authorized for the admin portal.', 'error');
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
                setValue('#mfaChallengeCode', '');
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
        if (loginPanel) loginPanel.hidden = true;
        if (mfaPanel) mfaPanel.hidden = true;
        if (adminPanel) adminPanel.hidden = false;
        lastActivityResetAt = 0;
        resetInactivityTimer();
        const adminIdentity = $('#adminIdentity');
        if (adminIdentity) adminIdentity.textContent = `Signed in as ${adminUser.email || 'editor'}`;
        const articleAuthor = $('#articleAuthor');
        if (articleAuthor && !articleAuthor.value.trim()) articleAuthor.value = adminUser.email || 'News Team';
        setStatus(loginStatus, '', '');
        await refreshAdminData();
    };

    const handleLogin = async (event) => {
        event.preventDefault();
        adminUser = null;
        stopInactivityTimer();
        if (adminPanel) adminPanel.hidden = true;
        const form = $('#adminLoginForm');
        const button = $('#adminLoginButton');
        const emailInput = $('#adminEmail');
        const passwordInput = $('#adminPassword');
        if (!form || !button || !emailInput || !passwordInput) {
            setStatus(loginStatus, 'The admin sign-in form is incomplete. Reload the page and try again.', 'error');
            return;
        }
        button.disabled = true;
        setStatus(loginStatus, 'Signing in…', '');
        try {
            requireClient();
            const { error } = await client.auth.signInWithPassword({
                email: emailInput.value.trim(),
                password: passwordInput.value
            });
            if (error) throw error;
            form.reset();
            await verifyAdminSession();
        } catch (error) {
            const target = mfaPanel && !mfaPanel.hidden ? mfaStatus : loginStatus;
            setStatus(target, `Sign-in failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const verifyMfaCode = async (event, formId, codeId, buttonId) => {
        event.preventDefault();
        const form = $(formId);
        const button = $(buttonId);
        const codeInput = $(codeId);
        if (!form || !button || !codeInput) {
            setStatus(mfaStatus, 'The authenticator form is incomplete. Reload the page and try again.', 'error');
            return;
        }
        if (!form.reportValidity()) return;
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
                code: codeInput.value.trim()
            });
            if (verifyError) throw verifyError;
            if (formId === '#mfaEnrollmentForm') {
                const qrCode = $('#mfaQrCode');
                const enrollmentForm = $('#mfaEnrollmentForm');
                if (qrCode) qrCode.removeAttribute('src');
                if (enrollmentForm) enrollmentForm.reset();
            } else {
                const challengeForm = $('#mfaChallengeForm');
                if (challengeForm) challengeForm.reset();
            }
            mfaFactorId = null;
            await verifyAdminSession();
        } catch (error) {
            setStatus(mfaStatus, `Authenticator verification failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const beginArticleEdit = async (id) => {
        requireAdmin();
        if (!articleEditor) throw new Error('The article editor is unavailable. Reload the page and try again.');
        const { data: article, error } = await client.rpc('get_admin_article', {
            p_article_id: String(id)
        });
        if (error) throw error;
        if (!article) throw new Error('The selected story could not be loaded for editing.');
        const { data: premiumRow, error: premiumError } = await client
            .from('premium_articles')
            .select('article_id')
            .eq('article_id', String(id))
            .maybeSingle();
        if (premiumError) throw premiumError;
        article.is_premium = Boolean(premiumRow);
        editingArticle = article;

        setValue('#editingArticleId', String(article.id));
        setValue('#articleTitle', article.title || '');
        setValue('#articleCategory', article.category || '');
        setValue('#articleAuthor', article.author || '');
        setArticleEditorContent(article.content || '');
        setValue('#publicationType', article.content_type === 'video' ? 'video' : 'article');
        setValue('#publicationStatus', article.publication_status === 'draft' ? 'draft' : 'published');
        setValue('#video-url', article.video_url || '');
        const articleBreaking = $('#articleBreaking');
        const articlePremium = $('#articlePremium');
        if (articleBreaking) articleBreaking.checked = Boolean(article.is_breaking);
        if (articlePremium) articlePremium.checked = article.is_premium;
        setValue('#articleImage', '');

        const imagePreview = $('#editArticleImagePreview');
        if (imagePreview) imagePreview.replaceChildren();
        const imageUrl = safeHttpUrl(article.image_url);
        if (imageUrl && imagePreview) {
            const image = document.createElement('img');
            image.className = 'story-editor-image';
            image.src = imageUrl;
            image.alt = `Current image for ${article.title || 'story'}`;
            imagePreview.append(image);
            imagePreview.hidden = false;
        } else if (imagePreview) {
            imagePreview.hidden = true;
        }
        const publishHeading = $('#publishHeading');
        const cancelArticleEditButton = $('#cancelArticleEditButton');
        if (publishHeading) publishHeading.textContent = `Edit: ${article.title || 'Untitled story'}`;
        if (cancelArticleEditButton) cancelArticleEditButton.hidden = false;
        updatePublicationType();
        setDashboardView('publish');
        setStatus(publishStatus, 'Editing this story. Choose a replacement image only if you want to change it.', '');
        const articleTitle = $('#articleTitle');
        const articleForm = $('#articleForm');
        if (articleTitle) articleTitle.focus();
        if (articleForm) articleForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const cancelArticleEdit = async () => {
        if (!articleEditor) {
            setStatus(publishStatus, 'The article editor is unavailable. Reload the page and try again.', 'error');
            return;
        }
        let cleanupWarning = null;
        try {
            await cleanupPendingInlineImages();
        } catch (error) {
            cleanupWarning = `Edit cancelled, but an unused inline image could not be removed: ${errorMessage(error)}`;
            console.error('Cleaning up an unused inline article image failed:', error);
        }
        const savedWebhook = webhookInput ? webhookInput.value : '';
        const articleForm = $('#articleForm');
        if (articleForm) articleForm.reset();
        articleEditor.replaceChildren(document.createElement('p'));
        savedArticleEditorRange = null;
        if (webhookInput) webhookInput.value = savedWebhook;
        editingArticle = null;
        setValue('#editingArticleId', '');
        const imagePreview = $('#editArticleImagePreview');
        if (imagePreview) {
            imagePreview.replaceChildren();
            imagePreview.hidden = true;
        }
        const publishHeading = $('#publishHeading');
        const cancelArticleEditButton = $('#cancelArticleEditButton');
        const postPublishShareActions = $('#postPublishShareActions');
        if (publishHeading) publishHeading.textContent = 'Publish an article';
        if (cancelArticleEditButton) cancelArticleEditButton.hidden = true;
        if (postPublishShareActions) postPublishShareActions.hidden = true;
        updatePublicationType();
        if (adminUser && adminUser.email) setValue('#articleAuthor', adminUser.email);
        setStatus(publishStatus, cleanupWarning || 'Edit cancelled.', cleanupWarning ? 'error' : '');
    };

    const insertInlineArticleImage = async (event) => {
        const input = event.currentTarget;
        if (!input) return;
        const file = input.files[0] || null;
        if (!file) return;
        await uploadInlineImage(file, getArticleEditorRange());
        if (input) input.value = '';
    };

    const uploadVideoFile = async (event) => {
        const input = event.currentTarget;
        const status = $('#video-upload-status');
        const file = input && input.files ? input.files[0] : null;
        if (!input || !file) return;
        input.disabled = true;
        try {
            requireClient();
            requireAdmin();
            if (!/\.mp4$/i.test(file.name)) {
                throw new Error('Choose an MP4 file so social channels receive a downloadable .mp4 video.');
            }
            if (file.size > 100 * 1024 * 1024) {
                throw new Error('The video must be 100 MB or smaller.');
            }
            if (file.type && file.type !== 'video/mp4' && file.type !== 'application/octet-stream') {
                throw new Error('The selected file is not an MP4 video.');
            }

            const safeFilename = file.name.normalize('NFKD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[^a-zA-Z0-9._-]+/g, '-')
                .replace(/^-+|-+$/g, '') || 'video.mp4';
            const path = `uploads/${Date.now()}-${safeFilename}`;
            setStatus(status, 'Uploading video...', '');
            const { error } = await client.storage.from('videos').upload(path, file, {
                cacheControl: '3600',
                contentType: 'video/mp4',
                upsert: false
            });
            if (error) throw error;

            const { data } = client.storage.from('videos').getPublicUrl(path);
            const publicUrl = data && safeHttpUrl(data.publicUrl);
            if (!publicUrl || !/\.mp4(?:$|[?#])/i.test(publicUrl)) {
                throw new Error('Supabase did not return a valid public MP4 URL.');
            }
            setValue('#video-url', publicUrl);
            setStatus(status, 'Video uploaded', 'success');
        } catch (error) {
            setStatus(status, `Video upload failed: ${errorMessage(error)}`, 'error');
            console.error('Uploading an admin video failed:', error);
        } finally {
            input.value = '';
            input.disabled = false;
        }
    };

    const clipboardImageFiles = async (clipboardData) => {
        const files = Array.from(clipboardData.items || [])
            .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
            .map((item) => item.getAsFile())
            .filter(Boolean);
        if (files.length) return files;
        const imageFile = Array.from(clipboardData.files || []).find((file) => file.type.startsWith('image/'));
        if (imageFile) return [imageFile];

        const html = clipboardData.getData('text/html');
        const imageSource = html && /<img\b/i.test(html)
            ? new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src')
            : String(clipboardData.getData('text/uri-list') || '').split(/\r?\n/).find((line) => line && !line.startsWith('#'));
        if (!imageSource) return [];
        if (imageSource.startsWith('data:image/')) {
            const response = await fetch(imageSource);
            const blob = await response.blob();
            return [new File([blob], 'pasted-image', { type: blob.type })];
        }
        const response = await fetch(imageSource, { mode: 'cors' });
        if (!response.ok) throw new Error('The copied web image could not be downloaded. Try copying the image itself or save it and drop the file here.');
        const blob = await response.blob();
        if (!blob.type.startsWith('image/')) throw new Error('The copied item is not an image.');
        return [new File([blob], 'pasted-image', { type: blob.type })];
    };

    const handleArticleImagePaste = (event) => {
        const clipboardData = event.clipboardData;
        if (!clipboardData) return;
        const containsImageFile = Array.from(clipboardData.items || [])
            .some((item) => item.kind === 'file' && item.type.startsWith('image/'))
            || Array.from(clipboardData.files || []).some((file) => file.type.startsWith('image/'));
        const containsHtmlImage = /<img\b/i.test(clipboardData.getData('text/html'));
        if (!containsImageFile && !containsHtmlImage) return;
        event.preventDefault();
        let range = getArticleEditorRange();
        clipboardImageFiles(clipboardData).then(async (files) => {
            if (!files.length) throw new Error('No image data was found in the clipboard.');
            for (const file of files) {
                await uploadInlineImage(file, range);
                range = getArticleEditorRange();
            }
        }).catch((error) => {
            setStatus(publishStatus, `Pasted image could not be read: ${errorMessage(error)}`, 'error');
            console.error('Reading a pasted article image failed:', error);
        });
    };

    const handleArticleImageDrop = async (event) => {
        const dataTransfer = event.dataTransfer;
        const files = Array.from(dataTransfer.files || []).filter((file) => file.type.startsWith('image/'));
        const containsHtmlImage = /<img\b/i.test(dataTransfer.getData('text/html'));
        const containsImageUrl = Boolean(dataTransfer.getData('text/uri-list'));
        if (!files.length && !containsHtmlImage && !containsImageUrl) return;
        event.preventDefault();
        let range = null;
        if (document.caretRangeFromPoint) {
            range = document.caretRangeFromPoint(event.clientX, event.clientY);
        } else if (document.caretPositionFromPoint) {
            const position = document.caretPositionFromPoint(event.clientX, event.clientY);
            if (position) {
                range = document.createRange();
                range.setStart(position.offsetNode, position.offset);
                range.collapse(true);
            }
        }
        if (!range || !articleEditor.contains(range.startContainer)) range = getArticleEditorRange();
        let insertionRange = range;
        const images = files.length ? files : await clipboardImageFiles(dataTransfer).catch((error) => {
            setStatus(publishStatus, `Dropped image could not be read: ${errorMessage(error)}`, 'error');
            console.error('Reading a dropped article image failed:', error);
            return [];
        });
        for (const file of images) {
            await uploadInlineImage(file, insertionRange);
            insertionRange = getArticleEditorRange();
        }
    };

    const handlePublish = async (event) => {
        event.preventDefault();
        const articleForm = $('#articleForm');
        const editingArticleId = $('#editingArticleId');
        const publicationType = $('#publicationType');
        const publicationStatusField = $('#publicationStatus');
        const videoUrlField = $('#video-url');
        const articleImage = $('#articleImage');
        const articleTitleField = $('#articleTitle');
        const articleCategory = $('#articleCategory');
        const articlePremium = $('#articlePremium');
        const postPublishShareActions = $('#postPublishShareActions');
        const articleAuthor = $('#articleAuthor');
        const articleBreaking = $('#articleBreaking');
        if (
            !articleForm || !editingArticleId || !publicationType || !publicationStatusField
            || !videoUrlField || !articleImage || !articleTitleField || !articleCategory
            || !articlePremium || !postPublishShareActions || !articleAuthor || !articleBreaking
            || !articleEditor || !publishButton
        ) {
            setStatus(publishStatus, 'The article editor is incomplete. Reload the page and try again.', 'error');
            return;
        }
        if (!articleForm.reportValidity()) return;
        if (activeInlineImageUploads) {
            setStatus(publishStatus, 'Wait for inline image uploads to finish before saving.', 'error');
            return;
        }
        const editingId = editingArticleId.value;
        const isEditing = Boolean(editingId && editingArticle && String(editingArticle.id) === editingId);
        if (editingId && !isEditing) {
            setStatus(publishStatus, 'Reload the selected story before saving changes.', 'error');
            return;
        }
        const type = publicationType.value;
        const publicationStatus = publicationStatusField.value;
        const statusChanged = isEditing && publicationStatus !== editingArticle.publication_status;
        const shouldDistribute = publicationStatus === 'published';
        const videoUrl = videoUrlField.value.trim();
        const safeVideoUrl = videoUrl ? safeHttpUrl(videoUrl) : null;
        if (type === 'video' && !safeVideoUrl) {
            setStatus(publishStatus, 'Enter a valid HTTP or HTTPS video URL.', 'error');
            return;
        }
        let webhookUrl = null;
        if (shouldDistribute) {
            try {
                webhookUrl = getWebhookUrl();
            } catch (error) {
                setStatus(publishStatus, errorMessage(error), 'error');
                if (webhookInput) webhookInput.focus();
                return;
            }
        }
        const file = articleImage.files[0] || null;
        if (file && !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
            setStatus(publishStatus, 'Choose a JPEG, PNG, WebP, or AVIF image.', 'error');
            return;
        }
        if (file && file.size > 8 * 1024 * 1024) {
            setStatus(publishStatus, 'The image must be 8 MB or smaller.', 'error');
            return;
        }
        if (
            publicationStatus === 'published'
            && type === 'article'
            && !file
            && !(isEditing && safeHttpUrl(editingArticle.image_url))
        ) {
            setStatus(publishStatus, 'Add a featured image before publishing this article.', 'error');
            articleImage.focus();
            return;
        }

        const articleTitle = articleTitleField.value.trim();
        const articleSummary = serializeArticleEditor().trim();
        if (!articleEditor.textContent.trim() && !articleEditor.querySelector('img')) {
            setStatus(publishStatus, 'Enter the article text or video summary.', 'error');
            articleEditor.focus();
            return;
        }
        if (articleEditor.textContent.length > 50000) {
            setStatus(publishStatus, 'Article text must be 50,000 characters or fewer.', 'error');
            articleEditor.focus();
            return;
        }
        publishButton.disabled = true;
        let uploadedPath = null;
        let createdArticleId = null;
        let articleSaved = false;
        let publishedArticle = null;
        const category = articleCategory.value.trim();
        const targets = shouldDistribute ? getShareTargets(type) : [];
        const isPremium = articlePremium.checked;
        let inlineImageCleanupWarning = null;
        postPublishShareActions.hidden = true;
        setStatus(publishStatus, isEditing ? 'Saving story changes…' : `Publishing ${type}…`, '');
        try {
            requireClient();
            requireAdmin();
            let imageUrl = isEditing ? editingArticle.image_url : null;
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

            const articleValues = {
                title: articleTitle,
                category,
                content: articleSummary,
                image_url: imageUrl,
                author: articleAuthor.value.trim(),
                is_breaking: articleBreaking.checked,
                content_type: type,
                video_url: type === 'video' ? safeVideoUrl : null,
                publication_status: publicationStatus
            };
            if (isEditing) {
                const { data: article, error } = await client
                    .from('articles')
                    .update(articleValues)
                    .eq('id', editingId)
                    .select('id,title,category,content_type,video_url,image_url,publication_status')
                    .single();
                if (error) throw error;
                if (!article) throw new Error('The updated story could not be confirmed.');
                articleSaved = true;
                publishedArticle = article;
                inlineImageCleanupWarning = await finalizePendingInlineImages(articleSummary);
                editingArticle = {
                    ...editingArticle,
                    ...articleValues,
                    ...article
                };
                if (uploadedPath) {
                    uploadedPath = null;
                    setValue('#articleImage', '');
                }
                if (isPremium !== editingArticle.is_premium) {
                    const premiumResult = isPremium
                        ? await client.from('premium_articles').insert({
                            article_id: editingId,
                            marked_by: adminUser.id
                        })
                        : await client.from('premium_articles').delete().eq('article_id', editingId);
                    if (premiumResult.error) throw premiumResult.error;
                }
                editingArticle.is_premium = isPremium;
            } else {
                const { data: article, error } = await client.from('articles').insert(articleValues)
                    .select('id,title,category,content_type,video_url,image_url,publication_status').single();
                if (error) throw error;
                if (!article) throw new Error('The published item could not be confirmed.');
                createdArticleId = String(article.id);
                publishedArticle = article;
                if (isPremium) {
                    const { error: premiumError } = await client.from('premium_articles').insert({
                        article_id: createdArticleId,
                        marked_by: adminUser.id
                    });
                    if (premiumError) throw premiumError;
                }
                inlineImageCleanupWarning = await finalizePendingInlineImages(articleSummary);
            }
            uploadedPath = null;
        } catch (error) {
            if (articleSaved) {
                const cleanupNote = inlineImageCleanupWarning ? ` ${inlineImageCleanupWarning}` : '';
                setStatus(publishStatus, `Story was updated, but premium access could not be synchronized: ${errorMessage(error)}.${cleanupNote}`, 'error');
                try {
                    await loadArticles();
                    if (statusChanged) await loadAdminOverview();
                } catch (refreshError) {
                    setStatus(articleStatus, `Story was updated, but the list could not be refreshed: ${errorMessage(refreshError)}`, 'error');
                }
                publishButton.disabled = false;
                return;
            }
            let message = `${isEditing ? 'Updating story' : 'Publishing'} failed: ${errorMessage(error)}`;
            let articleRemoved = !createdArticleId;
            if (createdArticleId) {
                try {
                    const { error: deleteError } = await client
                        .from('articles')
                        .delete()
                        .eq('id', createdArticleId);
                    if (deleteError) throw deleteError;
                    articleRemoved = true;
                } catch (cleanupError) {
                    message += ` The article may already be visible; cleanup failed: ${errorMessage(cleanupError)}`;
                }
            }
            if (uploadedPath && articleRemoved) {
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

        if (isEditing) {
            await cancelArticleEdit();
        } else {
            const savedWebhook = webhookInput ? webhookInput.value : '';
            articleForm.reset();
            articleEditor.replaceChildren(document.createElement('p'));
            savedArticleEditorRange = null;
            if (webhookInput) webhookInput.value = savedWebhook;
            updatePublicationType();
            if (adminUser.email) setValue('#articleAuthor', adminUser.email);
        }

        if (publicationStatus === 'draft') {
            setStatus(publishStatus, isEditing ? 'Draft updated successfully.' : 'Draft saved successfully.', 'success');
        } else {
            setStatus(
                publishStatus,
                shouldDistribute
                    ? `${type === 'video' ? 'Video' : 'Article'} published successfully.`
                    : 'Story updated successfully.',
                'success'
            );
        }
        if (inlineImageCleanupWarning) {
            setStatus(publishStatus, `Story saved. ${inlineImageCleanupWarning}`, 'error');
        }

        if (shouldDistribute) {
            const summary = new DOMParser()
                .parseFromString(articleSummary, 'text/html')
                .body.textContent
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 1000);
            const payload = {
                content_type: type === 'video' ? 'video' : 'article',
                title: articleTitle,
                summary,
                image_url: publishedArticle.image_url || null,
                url: createPostUrl(publishedArticle),
                targets,
                category,
                type
            };
            if (type === 'video') payload.video_url = publishedArticle.video_url || null;
            try {
                await postToSocialWebhook(webhookUrl, payload);
                setStatus(publishStatus, `${type === 'video' ? 'Video' : 'Article'} published and sent to the social webhook.`, 'success');
                openShareActions(
                    publishedArticle,
                    type,
                    articleSummary,
                    'The webhook accepted the distribution request. Manual share shortcuts are also available.'
                );
            } catch (error) {
                const detail = error && error.name === 'AbortError'
                    ? 'The webhook timed out after 8 seconds.'
                    : `The webhook could not confirm delivery: ${errorMessage(error)}`;
                console.error('Publishing succeeded but social webhook delivery failed:', error);
                setStatus(publishStatus, `${type === 'video' ? 'Video' : 'Article'} published. ${detail} Use the manual share links below.`, 'error');
                openShareActions(publishedArticle, type, articleSummary, detail);
            }
        } else {
            postPublishShareActions.hidden = true;
        }
        try {
            await loadArticles();
            if (!isEditing || statusChanged) await loadAdminOverview();
        } catch (error) {
            setStatus(articleStatus, `${isEditing ? 'Story was updated' : 'Article was published'}, but the list could not be refreshed: ${errorMessage(error)}`, 'error');
            console.error('Refreshing articles after publishing failed:', error);
        } finally {
            publishButton.disabled = false;
        }
    };

    const handleAdPublish = async (event) => {
        event.preventDefault();
        const adForm = $('#adForm');
        const targetUrlField = $('#adTargetUrl');
        const adImage = $('#adImage');
        const adTitle = $('#adTitle');
        const adBody = $('#adBody');
        const adActive = $('#adActive');
        if (!adForm || !targetUrlField || !adImage || !adTitle || !adBody || !adActive || !saveAdButton) {
            setStatus(adFormStatus, 'The advertisement form is incomplete. Reload the page and try again.', 'error');
            return;
        }
        if (!adForm.reportValidity()) return;

        const targetUrl = safeHttpUrl(targetUrlField.value.trim());
        if (!targetUrl) {
            setStatus(adFormStatus, 'Enter a valid HTTP or HTTPS destination URL.', 'error');
            return;
        }
        const file = adImage.files[0] || null;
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
                title: adTitle.value.trim(),
                target_url: targetUrl,
                body: adBody.value.trim() || null,
                image_url: imageUrl,
                is_active: adActive.checked,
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

        adForm.reset();
        adActive.checked = true;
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
        const actionElement = event.target.closest('[data-action]');
        if (!actionElement) return;
        if (actionElement.dataset.action === 'edit-article') {
            event.preventDefault();
            actionElement.setAttribute('aria-busy', 'true');
            try {
                await beginArticleEdit(actionElement.dataset.id);
            } catch (error) {
                setStatus(articleStatus, `Story editor could not open: ${errorMessage(error)}`, 'error');
                console.error('Loading selected story for editing failed:', error);
            } finally {
                actionElement.removeAttribute('aria-busy');
            }
            return;
        }
        const button = actionElement;
        if (button.tagName !== 'BUTTON') return;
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
            try {
                await loadAdminOverview();
            } catch (overviewError) {
                setStatus(overviewStatus, `Subscription updated, but portal metrics could not be refreshed: ${errorMessage(overviewError)}`, 'error');
            }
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
            await loadStorySubmissions();
            setStatus(storySubmissionsStatus, 'Story review updated.', 'success');
        } catch (error) {
            setStatus(storySubmissionsStatus, `Story review failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    };

    const year = $('#year');
    if (year) year.textContent = String(new Date().getFullYear());
    on('#adminLoginForm', 'submit', handleLogin);
    on('#articleForm', 'submit', handlePublish);
    downloadSitemapButton.addEventListener('click', downloadUpdatedSitemap);
    $$('.password-toggle').forEach((button) => {
        button.addEventListener('click', () => {
            const passwordContainer = button.closest('.password-input');
            const input = passwordContainer ? passwordContainer.querySelector('input') : null;
            if (!input) return;
            const showPassword = input.type === 'password';
            input.type = showPassword ? 'text' : 'password';
            button.textContent = showPassword ? 'Hide' : 'Show';
            button.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
            button.setAttribute('aria-pressed', String(showPassword));
            input.focus();
        });
    });
    $$('.editor-toolbar button[data-editor-command]').forEach((button) => {
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => {
            if (!articleEditor) return;
            articleEditor.focus();
            const command = button.dataset.editorCommand;
            document.execCommand(command, false, button.dataset.editorValue || null);
            savedArticleEditorRange = getArticleEditorRange();
        });
    });
    if (articleEditor) {
        articleEditor.addEventListener('focus', () => {
            savedArticleEditorRange = getArticleEditorRange();
        });
        articleEditor.addEventListener('keyup', () => {
            savedArticleEditorRange = getArticleEditorRange();
        });
        articleEditor.addEventListener('mouseup', () => {
            savedArticleEditorRange = getArticleEditorRange();
        });
        articleEditor.addEventListener('paste', handleArticleImagePaste);
        articleEditor.addEventListener('dragover', (event) => {
            if (Array.from(event.dataTransfer.types || []).includes('Files')) event.preventDefault();
        });
        articleEditor.addEventListener('drop', handleArticleImageDrop);
    }
    on('#cancelArticleEditButton', 'click', () => {
        cancelArticleEdit();
    });
    on('#inlineArticleImage', 'change', insertInlineArticleImage);
    on('#video-file-input', 'change', uploadVideoFile);
    on('#publicationType', 'change', updatePublicationType);
    if (webhookInput) webhookInput.addEventListener('change', () => {
        try {
            if (!webhookInput.value.trim()) {
                window.localStorage.removeItem(webhookStorageKey);
                webhookInput.value = defaultWebhookUrl;
                setStatus(publishStatus, 'Using the built-in webhook URL.', 'success');
                return;
            }
            const webhookUrl = getWebhookUrl();
            if (!webhookUrl) throw new Error('No valid social webhook URL is configured.');
            window.localStorage.setItem(webhookStorageKey, webhookUrl);
            setStatus(publishStatus, 'Webhook setting saved in this browser.', 'success');
        } catch (error) {
            setStatus(publishStatus, errorMessage(error), 'error');
        }
    });
    on('#postPublishShareLinks', 'click', async (event) => {
        const button = event.target && event.target.closest('button[data-action="copy-video-caption"]');
        if (!button) return;
        button.disabled = true;
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(pendingVideoCaption);
            } else {
                const input = document.createElement('textarea');
                if (input) input.value = pendingVideoCaption;
                input.setAttribute('readonly', '');
                input.style.position = 'fixed';
                input.style.opacity = '0';
                document.body.append(input);
                input.select();
                const copied = document.execCommand('copy');
                input.remove();
                if (!copied) throw new Error('Clipboard access is unavailable in this browser.');
            }
            setStatus($('#postPublishShareStatus'), 'Video caption and article link copied.', 'success');
        } catch (error) {
            setStatus($('#postPublishShareStatus'), `Caption could not be copied: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    });
    on('#adForm', 'submit', handleAdPublish);
    on('#adminArticles', 'click', handleArticleAction);
    on('#adminTopics', 'click', handleTopicAction);
    on('#adminAds', 'click', handleAdAction);
    on('#adminSubscriptions', 'click', handleSubscriptionAction);
    on('#adminStorySubmissions', 'click', handleStorySubmissionAction);
    on('#refreshAdminDataButton', 'click', async () => {
        const button = $('#refreshAdminDataButton');
        if (!button) return;
        button.disabled = true;
        try {
            requireAdmin();
            await refreshAdminData();
        } catch (error) {
            setStatus(overviewStatus, `Dashboard refresh failed: ${errorMessage(error)}`, 'error');
        } finally {
            button.disabled = false;
        }
    });
    updatePublicationType();
    on('#mfaEnrollmentForm', 'submit', (event) => {
        verifyMfaCode(event, '#mfaEnrollmentForm', '#mfaEnrollmentCode', '#mfaEnrollmentButton');
    });
    on('#mfaChallengeForm', 'submit', (event) => {
        verifyMfaCode(event, '#mfaChallengeForm', '#mfaChallengeCode', '#mfaChallengeButton');
    });
    document.querySelectorAll('.dashboard-nav button[data-view]').forEach((button) => {
        button.addEventListener('click', () => {
            setDashboardView(button.dataset.view);
        });
    });
    document.querySelectorAll('[data-quick-view]').forEach((button) => {
        button.addEventListener('click', () => {
            setDashboardView(button.dataset.quickView);
            const focusTarget = button.dataset.focusTarget;
            if (focusTarget) {
                window.setTimeout(() => {
                    const target = document.getElementById(focusTarget);
                    if (target) target.focus();
                }, 0);
            }
        });
    });
    ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'].forEach((eventName) => {
        window.addEventListener(eventName, resetInactivityTimer, { passive: true });
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) resetInactivityTimer();
    });
    on('#mfaSignOut', 'click', async () => {
        try {
            requireClient();
            stopInactivityTimer();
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
    on('#adminSignOut', 'click', async () => {
        try {
            requireClient();
            stopInactivityTimer();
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
                if (event === 'SIGNED_OUT') {
                    const message = pendingSignOutMessage || 'Signed out.';
                    setStatus(loginStatus, message, pendingSignOutMessage ? 'error' : 'success');
                    pendingSignOutMessage = null;
                }
            }
        });
    }

    if (!client) {
        setStatus(loginStatus, 'Supabase client is unavailable. Check connectivity and reload the page.', 'error');
    } else {
        verifyAdminSession().catch((error) => {
            adminUser = null;
            showLoginPanel();
            setStatus(loginStatus, `Admin verification failed: ${errorMessage(error)}`, 'error');
            console.error('Admin verification failed:', error);
        });
    }
})().catch((error) => {
    const status = document.querySelector('#adminLoginStatus');
    if (status) {
        status.textContent = error && error.message
            ? `Admin page initialization failed: ${error.message}`
            : 'Admin page initialization failed. Reload the page and try again.';
        status.dataset.state = 'error';
    }
});
