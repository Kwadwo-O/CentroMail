(() => {
    const stepper = document.querySelector('[data-landing-stepper]');
    if (!stepper) return;

    const root = document.documentElement;
    const viewport = stepper.querySelector('[data-stepper-viewport]');
    const panels = [...viewport.querySelectorAll('[data-stepper-panel]')];
    const indicators = [...stepper.querySelectorAll('[data-stepper-indicator]')];
    const back = stepper.querySelector('[data-stepper-back]');
    const next = stepper.querySelector('[data-stepper-next]');
    const restart = stepper.querySelector('[data-stepper-restart]');
    const cta = stepper.querySelector('[data-stepper-cta]');
    const completedHeading = stepper.querySelector('[data-stepper-complete]');
    const status = stepper.querySelector('[data-stepper-status]');
    let current = 0;
    let leaving;
    let animations = [];

    const motionAllowed = () => viewport.animate && !document.hidden && root.dataset.cmNavigationMotion !== 'false';

    const stopTransition = () => {
        if (leaving) {
            leaving.hidden = true;
            leaving.classList.remove('is-leaving');
            leaving.removeAttribute('aria-hidden');
            leaving = null;
        }
        animations.forEach(animation => animation.cancel());
        animations = [];
    };

    const syncControls = () => {
        const completed = current === indicators.length;
        indicators.forEach((button, index) => {
            if (index === current) button.setAttribute('aria-current', 'step');
            else button.removeAttribute('aria-current');
            button.parentElement.classList.toggle('is-complete', index < current);
        });
        back.disabled = current === 0;
        back.hidden = next.hidden = completed;
        restart.hidden = cta.hidden = !completed;
        next.textContent = current === indicators.length - 1 ? 'Finish walkthrough' : 'Continue';
    };

    const moveTo = index => {
        if (index === current || index < 0 || index >= panels.length) return;
        const direction = index > current ? 1 : -1;
        const outgoing = panels[current];
        const incoming = panels[index];
        const animate = motionAllowed();
        const previousHeight = animate ? viewport.getBoundingClientRect().height : 0;
        stopTransition();

        current = index;
        outgoing.hidden = true;
        incoming.hidden = false;
        syncControls();

        if (current === indicators.length) {
            status.textContent = 'Walkthrough complete';
            completedHeading.focus({preventScroll: true});
        } else {
            status.textContent = `Step ${current + 1} of ${indicators.length}. ${incoming.querySelector('h3').textContent}`;
        }

        if (!animate) return;
        const nextHeight = viewport.getBoundingClientRect().height;
        leaving = outgoing;
        leaving.classList.add('is-leaving');
        leaving.setAttribute('aria-hidden', 'true');
        leaving.hidden = false;
        const distance = 24 * direction * (root.dir === 'rtl' ? -1 : 1) * Number(root.dataset.cmMotionIntensity || 1);
        const timing = {
            duration: 360 * Number(root.dataset.cmMotionSpeed || 1),
            easing: 'cubic-bezier(.215, .61, .355, 1)',
        };

        const transition = incoming.animate([
            {opacity: 0, transform: `translateX(${distance}px)`},
            {opacity: 1, transform: 'translateX(0)'},
        ], timing);
        animations = [
            transition,
            outgoing.animate([
                {opacity: 1, transform: 'translateX(0)'},
                {opacity: 0, transform: `translateX(${-distance}px)`},
            ], {...timing, duration: timing.duration * .75, fill: 'forwards'}),
        ];
        if (previousHeight !== nextHeight) {
            animations.push(viewport.animate({height: [`${previousHeight}px`, `${nextHeight}px`]}, timing));
        }
        transition.onfinish = () => {
            if (animations.includes(transition)) stopTransition();
        };
    };

    panels.forEach((panel, index) => { panel.hidden = index !== current; });
    stepper.querySelector('[data-stepper-fallback]').hidden = true;
    stepper.querySelectorAll('[data-stepper-controls]').forEach(control => { control.hidden = false; });
    syncControls();

    indicators.forEach((button, index) => {
        button.addEventListener('click', () => moveTo(index));
        button.addEventListener('keydown', event => {
            const direction = root.dir === 'rtl' ? -1 : 1;
            const destinations = {
                ArrowLeft: (index - direction + indicators.length) % indicators.length,
                ArrowRight: (index + direction + indicators.length) % indicators.length,
                Home: 0,
                End: indicators.length - 1,
            };
            if (!Object.hasOwn(destinations, event.key)) return;
            const destination = destinations[event.key];
            event.preventDefault();
            indicators[destination].focus();
            moveTo(destination);
        });
    });
    back.addEventListener('click', () => {
        moveTo(current - 1);
        if (back.disabled) next.focus({preventScroll: true});
    });
    next.addEventListener('click', () => moveTo(current + 1));
    restart.addEventListener('click', () => {
        moveTo(0);
        indicators[0].focus({preventScroll: true});
    });
    document.addEventListener('centromail-appearance-change', stopTransition);
    document.addEventListener('visibilitychange', stopTransition);
})();
