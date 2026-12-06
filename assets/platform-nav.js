const links = [['Chat', './index.html'], ['Lab', './research.html'], ['Models', './models.html']];
const page = location.pathname.split('/').pop() || 'index.html';
const topbar = document.querySelector('.topbar');
const nav = topbar ? document.createElement('nav') :
  document.querySelector('.research-nav, .platform-header .platform-nav');

if (nav) {
  nav.classList.add('platform-nav');
  nav.setAttribute('aria-label', 'Điều hướng chính');
  nav.replaceChildren();
  for (const [label, href] of links) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    if (page === href.slice(2)) link.setAttribute('aria-current', 'page');
    nav.append(link);
  }
  const adminLink = document.createElement('a');
  adminLink.href = './admin.html';
  adminLink.textContent = 'Admin';
  adminLink.hidden = true;
  if (page === 'admin.html') adminLink.setAttribute('aria-current', 'page');
  nav.append(adminLink);
  if (topbar) topbar.querySelector('.topbar-model')?.after(nav);

  let checkId = 0;
  async function updateAdminAccess() {
    const current = ++checkId;
    adminLink.hidden = true;
    try {
      const {getSession} = await import('./supabase-auth.js');
      const session = await getSession();
      const api = window.VINFQA_PUBLIC_CONFIG?.API_BASE_URL;
      if (!session?.access_token || !api || current !== checkId) return;
      const response = await fetch(`${api.replace(/\/$/, '')}/admin/overview`, {
        headers: {Authorization: `Bearer ${session.access_token}`},
        cache: 'no-store', signal: AbortSignal.timeout(15000),
      });
      if (current === checkId && response.ok) adminLink.hidden = false;
    } catch { /* Admin remains hidden if access cannot be verified. */ }
  }
  window.addEventListener('vinfqa:auth-changed', updateAdminAccess);
  updateAdminAccess();
}
