(() => {
    const root = document.documentElement;
    const themeButton = document.querySelector('#landing-theme');
    const updateTheme = () => {
        const dark = root.dataset.theme === 'dark';
        themeButton.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} theme`);
        themeButton.querySelector('.m3e-icon').textContent = dark ? 'light_mode' : 'dark_mode';
    };
    themeButton.addEventListener('click', () => {
        window.CentroMailAppearance.set('theme', root.dataset.theme === 'dark' ? 'light' : 'dark');
    });
    updateTheme();

    const mobileLinks = document.querySelectorAll('.landing-mobile-nav a');
    function updateMobileNav() {
        const current = location.hash || '#home';
        for (const link of mobileLinks) {
            if (link.hash === current) link.setAttribute('aria-current', 'location');
            else link.removeAttribute('aria-current');
        }
    }
    window.addEventListener('hashchange', updateMobileNav);
    updateMobileNav();

    const hero = document.querySelector('.landing-hero');
    const wave = hero.querySelector('#landing-liquid animate');
    const ticker = document.querySelector('#landing-ticker');
    const tickerToggle = document.querySelector('[data-ticker-toggle]');
    let heroInView = !('IntersectionObserver' in window);
    let pageActive = true;
    function updateHeroMotion() {
        const waveEnabled = pageActive && heroInView && !document.hidden &&
            root.dataset.cmLandingDecoration !== 'false' && Boolean(wave?.beginElement);
        if (hero.classList.contains('is-liquid') !== waveEnabled) {
            if (waveEnabled) wave.beginElement();
            else wave.endElement();
            hero.classList.toggle('is-liquid', waveEnabled);
        }
    }

    ticker.setAttribute('data-running', '');
    tickerToggle.hidden = false;

    tickerToggle.addEventListener('click', () => {
        const paused = ticker.toggleAttribute('data-paused');
        const label = paused ? 'Resume integrations ticker' : 'Pause integrations ticker';
        tickerToggle.setAttribute('aria-label', label);
        tickerToggle.title = label;
        tickerToggle.querySelector('.m3e-icon').textContent = paused ? 'play_arrow' : 'pause';
    });

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.target === hero) {
                    heroInView = entry.isIntersecting;
                    updateHeroMotion();
                } else {
                    ticker.toggleAttribute('data-offscreen', !entry.isIntersecting);
                }
            }
        });
        observer.observe(hero);
        observer.observe(ticker);
    }

    document.addEventListener('centromail-appearance-change', () => {
        updateTheme();
        updateHeroMotion();
    });
    document.addEventListener('visibilitychange', updateHeroMotion);
    window.addEventListener('pagehide', () => {
        pageActive = false;
        updateHeroMotion();
    });
    window.addEventListener('pageshow', () => {
        pageActive = true;
        updateHeroMotion();
    });
    updateHeroMotion();
})();
