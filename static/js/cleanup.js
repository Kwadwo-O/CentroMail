const totalCount = document.querySelector('#cleanup-total');
const selectedCount = document.querySelector('#cleanup-selected-count');
const selectAll = document.querySelector('#cleanup-select-all');
const senderGroups = new Map();
const selectedIds = new Set();

let scanComplete = false;
let cleanupBusy = false;

function parseSender(message) {
    const name = message.sender || 'Unknown sender';
    const email = String(message.email || '')
        .trim()
        .toLowerCase();
    const domain = email.includes('@')
        ? email.split('@')[1]
        : '';

    return {
        name,
        email,
        domain
    };
}

(() => {
    const button = document.querySelector('#scan-promotions');
    if (!button) return;

    const status = document.querySelector('#cleanup-status');
    const results = document.querySelector('#cleanup-results');
    const list = document.querySelector('#cleanup-message-list');
    const empty = document.querySelector('#cleanup-empty');
    const trashAll = document.querySelector('#cleanup-trash-all');
    const progress = document.querySelector('#cleanup-progress');
    const progressTrack = progress.querySelector('.cleanup-progress-track');
    const progressFill = document.querySelector('#cleanup-progress-fill');
    const progressCount = document.querySelector('#cleanup-progress-count');
    const elapsedLabel = document.querySelector('#cleanup-elapsed');
    const providerName = button.dataset.provider === 'microsoft' ? 'Outlook' : 'Gmail';
    const trashFolderName = providerName === 'Outlook' ? 'Outlook Deleted Items' : 'Gmail Trash';
    const stateKey = `centromail-cleanup:${button.dataset.account}`;
    const setStatus = message => { status.textContent = message; };
    const showReconnect = message => {
        status.replaceChildren(document.createTextNode(`${message} `));
        const reconnect = document.createElement('a');
        reconnect.href = button.dataset.reconnectUrl;
        reconnect.textContent = `Reconnect ${providerName}`;
        status.append(reconnect);
    };
    const saveState = state => sessionStorage.setItem(stateKey, JSON.stringify(state));
    const loadState = () => {
        const saved = sessionStorage.getItem(stateKey);
        if (!saved) return null;
        try {
            return JSON.parse(saved);
        } catch {
            sessionStorage.removeItem(stateKey);
            return null;
        }
    };
    const readJson = async response => {
        if (response.redirected) throw new Error('Your session expired. Sign in again to continue.');
        if (!response.headers.get('content-type')?.includes('application/json')) {
            throw new Error(`The cleanup request failed (HTTP ${response.status}). Please try again.`);
        }
        return response.json();
    };
    const fetchCleanupJson = async (url, options = {}) => {
        let response, data;
        for (let attempt = 0; ; attempt += 1) {
            response = await fetch(url, {
                ...options,
                headers: {Accept: 'application/json', ...options.headers},
                credentials: 'same-origin'
            });
            data = await readJson(response);
            if (!data.retryable || attempt >= 3) break;
            const delay = 1000 * (2 ** attempt);
            setStatus(`${providerName} is temporarily limiting requests. Retrying in ${delay / 1000} seconds…`);
            await new Promise(resolve => window.setTimeout(resolve, delay));
        }
        if (data.refresh_required) {
            setStatus(`${providerName} access expired. Reconnecting…`);
            const refreshResponse = await fetch(button.dataset.refreshUrl, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: new URLSearchParams({csrf_token: button.dataset.csrf}),
                credentials: 'same-origin'
            });
            const refreshData = await readJson(refreshResponse);
            if (!refreshResponse.ok) {
                if (refreshData.reconnect) {
                    showReconnect(refreshData.error);
                    const error = new Error(refreshData.error);
                    error.handled = true;
                    throw error;
                }
                throw new Error(refreshData.error || `Could not reconnect to ${providerName}.`);
            }
            setStatus(`${providerName} reconnected. Continuing the scan…`);
            response = await fetch(url, {
                ...options,
                headers: {Accept: 'application/json', ...options.headers},
                credentials: 'same-origin'
            });
            data = await readJson(response);
            if (data.refresh_required) throw new Error(`${providerName} access expired again. Please try the scan once more.`);
        }
        if (!response.ok) {
            if (data.retryable) throw new Error(data.error || `${providerName} is still limiting requests. Please retry the scan shortly.`);
            if (data.reconnect) {
                showReconnect(data.error);
                const error = new Error(data.error);
                error.handled = true;
                throw error;
            }
            throw new Error(data.error || `The cleanup request failed (HTTP ${response.status}).`);
        }
        return data;
    };
    const updateProgress = (checked, total) => {
        const percent = total ? Math.round(checked * 100 / total) : 100;
        progressTrack.classList.remove('is-indeterminate');
        progressTrack.removeAttribute('aria-valuetext');
        progressTrack.setAttribute('aria-valuenow', String(percent));
        progressFill.style.width = `${percent}%`;
        progressCount.textContent = total
            ? `Checked ${checked} of ${total} emails (${percent}%)`
            : 'No promotional emails to check (100%)';
    };

    function updateSelection() {
        const total = [...senderGroups.values()]
            .reduce(
                (sum, group) => sum + group.messages.length,

                0
            );

        totalCount.textContent = total;

        selectedCount.textContent = selectedIds.size;

        trashAll.hidden = !scanComplete || total === 0;

        trashAll.disabled = cleanupBusy || !scanComplete || selectedIds.size === 0;

        selectAll.disabled = cleanupBusy || !scanComplete || total === 0;

        selectAll.textContent = total > 0 && selectedIds.size === total ? 'Deselect all' : 'Select all';
    }

    function renderSenderGroups() {
        list.replaceChildren();

        const groups = [...senderGroups.values()].sort((a, b) => b.messages.length - a.messages.length);

        for (const group of groups) {
            const card = document.createElement('div');
            card.className = 'cleanup-sender-card';

            // Checkbox
            const checkbox = document.createElement('input');

            checkbox.type = 'checkbox';
            checkbox.className = 'cleanup-checkbox';
            checkbox.disabled = !scanComplete || cleanupBusy

            checkbox.setAttribute(
                'aria-label', `Select emails from ${group.name}`
            );

            checkbox.checked = group.messages.every(
                message => selectedIds.has(message.id)
            );

            checkbox.indeterminate = !checkbox.checked && group.messages.some(
                message => selectedIds.has(message.id)
            );

            // Sender Logo
            const avatar = document.createElement('div');

            avatar.className = 'cleanup-sender-avatar';

            const initial = group.name.charAt(0).toUpperCase();

            avatar.textContent = initial;

            const logoUrl = group.logo || group.fallbackLogo;

            if (logoUrl) {

                const logo = document.createElement('img');

                logo.className = 'cleanup-brand-logo';
                logo.alt = '';
                logo.loading = 'eager';

                let fallbackAttempted = false;

                logo.addEventListener('load', () => {
                    logo.style.display = 'block';
                    avatar.replaceChildren(logo);
                });

                logo.addEventListener('error', () => {

                    if (
                        !fallbackAttempted &&
                        group.fallbackLogo &&
                        group.fallbackLogo !== logoUrl
                    ) {
                        fallbackAttempted = true;
                        logo.src = group.fallbackLogo;

                    } else {
                        avatar.textContent = initial;
                    }

                });

                logo.style.display = 'none';

                avatar.appendChild(logo);

                logo.src = logoUrl;
            }

            // Sender Information
            const info = document.createElement('div');
            info.className = 'cleanup-sender-info';

            const name = document.createElement('strong');
            name.textContent = group.name;

            const email = document.createElement('span');
            email.textContent = group.email;

            const count = document.createElement('span');

            count.textContent = `${group.messages.length} promotional emails`;
            info.append(name, email, count);

            // Expandable messages preview
            const details = document.createElement('details');
            details.className = 'cleanup-sender-preview';

            const summary = document.createElement('summary');

            summary.textContent = 'Preview emails';

            details.append(summary);

            for (const message of group.messages) {
                const item = document.createElement('div');

                item.className = 'cleanup-preview-item';

                const subject = document.createElement('strong');
                subject.textContent = message.subject || '(No subject)';

                const preview = document.createElement('p');
                preview.textContent = message.preview || '';

                const date = document.createElement('small');
                date.textContent = message.date || '';

                item.append(subject, preview, date);

                details.append(item);
            }

            // Checkbox selection logic
            checkbox.addEventListener('change', () => {

                for (const message of group.messages) {
                    if (checkbox.checked) {
                        selectedIds.add(message.id);
                    } else {
                        selectedIds.delete(message.id);
                    }
                }

                updateSelection();
            });

            const header = document.createElement('div');
            header.className = 'cleanup-sender-header';

            header.append(checkbox, avatar, info);

            card.append(header, details);

            list.append(card);
        }

        updateSelection()
    }

    const addMessages = messages => {
        for (const message of messages) {
            const sender = parseSender(message);

            const key = sender.email || `unknown:${message.id}`;

            if (!senderGroups.has(key)) {
                senderGroups.set(key, {
                    name: sender.name,
                    email: sender.email,
                    domain: sender.domain,
                    logo: message.logo_url,
                    fallbackLogo: message.fallback_logo_url,
                    messages: []
                });
            }

            const group = senderGroups.get(key);

            const alreadyExists = group.messages.some(
                item => item.id === message.id
            );

            if (!alreadyExists) {
                group.messages.push(message);
            }
        }

        renderSenderGroups();
    };
    const formatElapsed = milliseconds => {
        const seconds = Math.floor(milliseconds / 1000);
        return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    };

    const scan = async resume => {
        let state = resume ? loadState() : null;
        if (!state) {
            sessionStorage.removeItem(stateKey);
            state = {messageIds: null, nextOffset: 0, checked: 0, messages: [], startedAt: Date.now()};
        }
        const startedAt = state.startedAt || Date.now();
        let completed = false;
        let reconnecting = false;
        const updateElapsed = () => { elapsedLabel.textContent = `Elapsed ${formatElapsed(Date.now() - startedAt)}`; };
        updateElapsed();
        const elapsedTimer = window.setInterval(updateElapsed, 1000);
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        setStatus(resume ? 'Resuming promotional email scan…' : `Scanning ${providerName} promotions…`);
        progress.hidden = false;
        progressTrack.classList.add('is-indeterminate');
        progressTrack.setAttribute('aria-valuetext', state.messageIds ? 'Checking promotional emails' : 'Finding promotional emails');
        progressFill.style.width = '';
        progressCount.textContent = state.messageIds ? 'Resuming scan…' : 'Finding promotional emails…';
        scanComplete = false;
        senderGroups.clear();
        selectedIds.clear();

        list.replaceChildren();

        addMessages(state.messages || []);
        if (state.messageIds) {
            updateProgress(state.checked, state.messageIds.length);
            results.hidden = false;
            empty.hidden = true;
        } else {
            results.hidden = true;
        }

        try {
            if (!state.messageIds) {
                const data = await fetchCleanupJson(button.dataset.scanUrl);
                state.messageIds = data.message_ids || [];
                saveState(state);
            }
            const total = state.messageIds.length;
            updateProgress(state.checked, total);
            setStatus(total ? `Checking ${total} promotional ${total === 1 ? 'email' : 'emails'}…` : 'No promotional emails found.');

            for (let offset = state.nextOffset; offset < total; offset += 50) {
                const batch = state.messageIds.slice(offset, offset + 50);
                const detailsUrl = new URL(button.dataset.detailsUrl, window.location.href);
                batch.forEach(id => detailsUrl.searchParams.append('message_ids', id));
                let detailData;
                try {
                    detailData = await fetchCleanupJson(detailsUrl);
                } catch (error) {
                    if (error.handled) {
                        reconnecting = true;
                        saveState(state);
                    }
                    throw error;
                }

                const batchMessages = detailData.messages || [];
                addMessages(batchMessages);
                state.messages.push(...batchMessages);
                state.checked += detailData.checked;
                state.nextOffset = offset + batch.length;
                saveState(state);
                updateProgress(state.checked, total);
                results.hidden = false;
                empty.hidden = true;
                setStatus(`Checking promotional emails: ${state.checked} of ${total} (${Math.round(state.checked * 100 / total)}%).`);
            }

            const totalMessages = [...senderGroups.values()]
                .reduce(
                    (sum, group) => sum + group.messages.length,
                    0
                );

            empty.hidden = totalMessages !== 0;

            results.hidden = false;

            setStatus(
                `Scan finished in ${formatElapsed(Date.now() - startedAt)}. ` +
                `Checked ${total} emails; found ${totalMessages} promotions ` +
                `from ${senderGroups.size} senders. Nothing has been changed.`
            );

            completed = true;
            scanComplete = true;

            renderSenderGroups();
        } catch (error) {
            console.error(error);
            if (!error.handled) {
                setStatus(`Scan stopped after ${formatElapsed(Date.now() - startedAt)}. ${error.message || 'Could not scan promotional emails.'}`);
            }
        } finally {
            window.clearInterval(elapsedTimer);
            updateElapsed();
            progressTrack.classList.remove('is-indeterminate');
            if (!completed && !reconnecting) progressCount.textContent += ' · Scan stopped';
            button.disabled = false;
            button.removeAttribute('aria-busy');
        }
    };

    button.addEventListener('click', () => scan(false));
    selectAll.addEventListener('click', () => {
        const allMessages = [...senderGroups.values()].flatMap(group => group.messages);
        const everythingSelected = allMessages.length > 0
            && allMessages.every(message => selectedIds.has(message.id));

        selectedIds.clear();
        if (!everythingSelected) {
            for (const message of allMessages) selectedIds.add(message.id);
        }
        renderSenderGroups();
    });
    if (button.dataset.resume === 'true' && loadState()) scan(true);

    trashAll.addEventListener('click', async () => {
        const messageIds = [...selectedIds];
        if (!messageIds.length || !window.confirm(`Move ${messageIds.length} promotional emails to ${trashFolderName}? They will also disappear from your CentroMail inbox.`)) return;

        cleanupBusy = true;
        renderSenderGroups();

        trashAll.disabled = true;
        button.disabled = true;
        progress.hidden = false;
        progressTrack.classList.add('is-indeterminate');
        progressTrack.setAttribute('aria-valuetext', `Moving messages to ${trashFolderName}`);
        progressFill.style.width = '';
        progressCount.textContent = `Moving ${messageIds.length} messages to ${trashFolderName}. Please wait…`;
        setStatus(`Moving ${messageIds.length} messages to ${trashFolderName}…`);
        const body = new URLSearchParams({
            account: button.dataset.account,
            action: 'trash',
            csrf_token: button.dataset.csrf
        });
        messageIds.forEach(id => body.append('message_ids', id));

        try {
            const data = await fetchCleanupJson(button.dataset.trashUrl, {
                method: 'POST',
                headers: {'Content-Type': 'application/x-www-form-urlencoded'},
                body
            });
            const moved = new Set(data.ids || []);

            for (const [key, group] of senderGroups) {
                group.messages = group.messages.filter(
                    message => !moved.has(message.id)
                );

                if (group.messages.length === 0) {
                    senderGroups.delete(key);
                }
            }
            selectedIds.clear();
            renderSenderGroups();
            trashAll.hidden = list.children.length === 0;
            empty.hidden = list.children.length !== 0;
            sessionStorage.removeItem(stateKey);
            progressTrack.classList.remove('is-indeterminate');
            progressTrack.removeAttribute('aria-valuetext');
            progressTrack.setAttribute('aria-valuenow', '100');
            progressFill.style.width = '100%';
            progressCount.textContent = `Moved ${data.trashed} of ${messageIds.length} messages to ${trashFolderName}.`;
            setStatus(`${data.trashed} message${data.trashed === 1 ? '' : 's'} moved to ${trashFolderName} and removed from your CentroMail inbox.${data.skipped ? ` ${data.skipped} message${data.skipped === 1 ? '' : 's'} were no longer eligible and were skipped.` : ''}`);
        } catch (error) {
            progressTrack.classList.remove('is-indeterminate');
            progressTrack.setAttribute('aria-valuetext', 'Trash status could not be confirmed');
            progressCount.textContent = `Could not confirm the move. Check ${trashFolderName} before trying again.`;
            if (!error.handled) setStatus(error.message || `Could not move emails to Trash. Check ${trashFolderName} before trying again.`);
        } finally {
            cleanupBusy = false;
            trashAll.disabled = false;
            button.disabled = false;
            renderSenderGroups();
        }
    });
})();
