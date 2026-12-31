(function initializeBrowserCompat(root) {
    'use strict';

    const api = root.browser || root.chrome;

    async function activeTab() {
        const [tab] = await api.tabs.query({active: true, currentWindow: true});
        return tab;
    }

    function supportedMeetingUrl(value) {
        try {
            const url = new URL(value);
            return url.protocol === 'https:' && !url.username && !url.password && !url.port
                && (['teams.microsoft.com', 'teams.cloud.microsoft', 'meet.google.com'].includes(url.hostname)
                    || (url.hostname === 'app.zoom.us' && url.pathname.startsWith('/wc/')));
        } catch { return false; }
    }

    async function openWorkspace() {
        if (api.sidebarAction?.open) {
            await api.sidebarAction.open();
            return 'sidebar';
        }

        const tab = await activeTab();
        if (api.sidePanel?.open && api.sidePanel?.setOptions) {
            try {
                if (!tab?.windowId) throw new Error('No active browser window is available.');
                await api.sidePanel.setOptions({enabled: true, path: 'sidepanel.html'});
                await api.sidePanel.open({windowId: tab.windowId});
                return 'side-panel';
            } catch {
                // Bind a separate workspace to its source; the new active tab
                // must not become its own meeting source.
            }
        }

        if (!Number.isSafeInteger(tab?.id) || tab.id < 0 || tab.pendingUrl || !supportedMeetingUrl(tab.url)) {
            throw new Error('Open Live Workspace from a supported meeting tab to keep its source connected.');
        }
        const digest = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(tab.url));
        const sourceUrlHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
        const query = new URLSearchParams({workspace:'tab', sourceTab:String(tab.id), sourceUrlHash});
        await api.tabs.create({url: api.runtime.getURL(`sidepanel.html?${query}`)});
        return 'tab';
    }

    async function closeWorkspace() {
        const query = new URLSearchParams(root.location?.search || '');
        if (query.has('workspace')) {
            if (query.getAll('workspace').length !== 1 || query.get('workspace') !== 'tab') {
                throw new Error('The workspace surface is invalid. Close this tab manually.');
            }
            const current = await api.tabs.getCurrent();
            const currentUrl = new URL(current?.url || '');
            currentUrl.search = '';
            currentUrl.hash = '';
            if (!Number.isSafeInteger(current?.id) || current.id < 0
                || current.url !== root.location?.href
                || currentUrl.href !== api.runtime.getURL('sidepanel.html')) {
                throw new Error('The workspace tab could not be identified. Close this tab manually.');
            }
            await api.tabs.remove(current.id);
            return;
        }

        if (api.sidebarAction?.close) {
            await api.sidebarAction.close();
            return;
        }

        if (api.sidePanel?.close) {
            const tab = await activeTab();
            if (!tab?.windowId) throw new Error('No active browser window is available.');
            await api.sidePanel.close({windowId: tab.windowId});
            return;
        }

        if (api.sidePanel?.setOptions) {
            await api.sidePanel.setOptions({enabled: false});
        }
        root.close();
    }

    root.CaptionKeepBrowserCompat = Object.freeze({openWorkspace, closeWorkspace});
})(globalThis);
