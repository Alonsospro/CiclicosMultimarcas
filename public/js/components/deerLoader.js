// The loading screen for long waits: the John Deere deer from public/logos, leaping in the center of the blurred content, under the tabs.
// Button spinners stay as they are; this is for lists, screens and operations that take a while.
(function () {
  const mark = '<span class="deer-loader" aria-hidden="true"><span class="deer-loader-ground"></span><img class="deer-loader-deer" src="/logos/john-deere-venado.svg" alt=""></span>';
  const running = [];
  let screen = null;
  let placedIn = null;
  let dismissed = false;

  // Below the tabs, so another section can be chosen during a wait. A modal already covers
  // the whole page, so a wait started from one stays on top of everything.
  function place() {
    if (!screen) return;
    const modal = document.querySelector?.('.modal-overlay.active');
    const host = (!modal && document.getElementById('app')) || document.body;
    if (placedIn !== host) {
      host.appendChild(screen);
      placedIn = host;
    }
    screen.className = modal ? 'deer-loading-screen over-modal' : 'deer-loading-screen';
    const bar = modal ? null : document.getElementById('main-navbar');
    if (screen.style) screen.style.top = `${Math.max(0, bar?.getBoundingClientRect().bottom || 0)}px`;
  }

  function refresh() {
    if (!running.length) dismissed = false;
    // A wait is only shown on the view that started it.
    const here = running.filter(entry => entry.view === window.Router?.currentView);
    if (!here.length || dismissed) {
      screen?.remove();
      screen = null;
      placedIn = null;
      return;
    }
    if (!screen) {
      screen = document.createElement('div');
      screen.setAttribute('role', 'status');
      screen.innerHTML = `${mark}<span class="deer-loading-text"></span><button type="button" class="deer-loading-hide">Seguir trabajando mientras termina</button>`;
      // The page stays locked during a wait, so a request that never answers must not trap the user.
      screen.querySelector('.deer-loading-hide').addEventListener('click', () => {
        dismissed = true;
        refresh();
      });
    }
    place();
    screen.querySelector('.deer-loading-text').textContent = here[here.length - 1].text;
  }

  function show(text) {
    const entry = { text, view: window.Router?.currentView };
    running.push(entry);
    refresh();
    // Ends this wait; calling it twice is safe.
    return () => {
      const index = running.indexOf(entry);
      if (index >= 0) running.splice(index, 1);
      refresh();
    };
  }

  // The tabs change height with the window, and move while the page scrolls.
  window.addEventListener?.('resize', place);
  window.addEventListener?.('scroll', place, { passive: true });

  window.DeerLoader = {
    mark,
    show,
    refresh,
    // Shows the screen for as long as a view's load runs, only if that view is on screen.
    track(owner, method, text, targetId) {
      const load = owner[method];
      owner[method] = async function (...args) {
        const end = document.getElementById(targetId)?.offsetParent ? show(text) : null;
        try {
          return await load.apply(this, args);
        } finally {
          end?.();
        }
      };
    }
  };
})();
