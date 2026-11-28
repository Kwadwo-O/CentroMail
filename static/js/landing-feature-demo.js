(() => {
    const demo = document.querySelector('[data-landing-demo]');
    if (!demo) return;

    const tabList = demo.querySelector('[data-demo-tabs]');
    const tabs = [...tabList.querySelectorAll('[data-demo-tab]')];
    const panels = [...demo.querySelectorAll('[data-demo-panel]')];

    function selectTab(index, focus = false) {
        tabs.forEach((tab, position) => {
            const active = position === index;
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
            tab.classList.toggle('m3e-button--tonal', active);
            tab.classList.toggle('m3e-button--text', !active);
            panels[position].hidden = !active;
        });
        if (focus) tabs[index].focus();
    }

    tabList.setAttribute('role', 'tablist');
    tabs.forEach((tab, index) => {
        tab.setAttribute('role', 'tab');
        panels[index].setAttribute('role', 'tabpanel');
        panels[index].setAttribute('aria-labelledby', tab.id);
        panels[index].tabIndex = 0;
        tab.addEventListener('click', () => selectTab(index));
        tab.addEventListener('keydown', event => {
            const direction = getComputedStyle(tabList).direction === 'rtl' ? -1 : 1;
            const last = tabs.length - 1;
            const positions = {
                ArrowLeft: (index - direction + tabs.length) % tabs.length,
                ArrowRight: (index + direction + tabs.length) % tabs.length,
                Home: 0,
                End: last,
            };
            if (!Object.hasOwn(positions, event.key)) return;
            event.preventDefault();
            selectTab(positions[event.key], true);
        });
    });
    selectTab(0);

    const search = demo.querySelector('[data-demo-search]');
    const source = demo.querySelector('[data-demo-source]');
    const starFilter = demo.querySelector('[data-demo-star-filter]');
    const messages = [...demo.querySelectorAll('[data-demo-message]')];
    const empty = demo.querySelector('[data-demo-empty]');
    const inboxStatus = demo.querySelector('[data-demo-inbox-status]');

    function filterMessages() {
        const query = search.value.trim().toLowerCase();
        const starredOnly = starFilter.getAttribute('aria-pressed') === 'true';
        let count = 0;
        for (const message of messages) {
            const star = message.querySelector('[data-demo-star]');
            const accountMatches = source.value === 'all' || source.value === message.dataset.demoAccount;
            const starMatches = !starredOnly || star.getAttribute('aria-pressed') === 'true';
            const matches = accountMatches && starMatches && message.dataset.sampleText.toLowerCase().includes(query);
            if (!matches && message.contains(document.activeElement)) starFilter.focus();
            message.hidden = !matches;
            if (matches) count++;
        }
        empty.hidden = count > 0;
        inboxStatus.textContent = `${count} sample message${count === 1 ? '' : 's'} shown.`;
    }

    search.addEventListener('input', filterMessages);
    source.addEventListener('change', filterMessages);
    starFilter.addEventListener('click', () => {
        starFilter.setAttribute('aria-pressed', String(starFilter.getAttribute('aria-pressed') !== 'true'));
        filterMessages();
    });
    for (const star of demo.querySelectorAll('[data-demo-star]')) {
        star.addEventListener('click', () => {
            star.setAttribute('aria-pressed', String(star.getAttribute('aria-pressed') !== 'true'));
            filterMessages();
        });
    }

    const reply = demo.querySelector('[data-demo-reply]');
    const replyInput = reply.querySelector('input');
    const replyPreview = demo.querySelector('[data-demo-reply-preview]');
    const replyText = demo.querySelector('[data-demo-reply-text]');
    const replyStatus = demo.querySelector('[data-demo-reply-status]');
    reply.addEventListener('submit', event => {
        event.preventDefault();
        const message = replyInput.value.trim();
        if (!message) {
            replyStatus.textContent = 'Write a sample reply first.';
            replyInput.focus();
            return;
        }
        replyText.textContent = message;
        replyPreview.hidden = false;
        reply.reset();
        replyStatus.textContent = 'Sample reply added to this preview.';
        replyInput.focus();
    });

    const appSelect = demo.querySelector('[data-demo-app-select]');
    const appPreviews = demo.querySelectorAll('[data-demo-app]');
    function selectApp() {
        appPreviews.forEach(app => { app.hidden = app.dataset.demoApp !== appSelect.value; });
    }
    appSelect.addEventListener('change', selectApp);
    selectApp();

    const scan = demo.querySelector('[data-demo-scan]');
    const scanResults = demo.querySelector('[data-demo-cleanup-results]');
    scanResults.hidden = true;
    scan.addEventListener('click', () => {
        scanResults.hidden = !scanResults.hidden;
        scan.setAttribute('aria-expanded', String(!scanResults.hidden));
    });

    const swatches = demo.querySelectorAll('[data-demo-swatch]');
    const appearanceSample = demo.querySelector('[data-demo-palette]');
    for (const swatch of swatches) {
        swatch.addEventListener('click', () => {
            appearanceSample.dataset.demoPalette = swatch.dataset.demoSwatch;
            swatches.forEach(button => { button.setAttribute('aria-pressed', String(button === swatch)); });
        });
    }

    demo.querySelectorAll('[data-demo-controls], [data-demo-star]').forEach(control => { control.hidden = false; });
    demo.classList.add('is-interactive');
    tabList.hidden = false;
    filterMessages();
})();
