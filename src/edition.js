// Installation identity and optional integration hooks. The standard build is standalone.
export const edition = Object.freeze({
    settingsKey: 'st_gm_director_public',
    ui: 'st-gmdp',
    apiName: 'STGMDirectorPublicAPI',
    interceptor: 'stGmDirectorPublicInterceptor',
    runtime: 'st.gm-director-public.runtime',
    updates: true,
    installHooks({ ctx, scheduleAutoDirector, getSettings }) {
        const runAfterRewrite = payload => {
            if (!payload || payload.cancelled || payload.stopRequested || payload.skipped) return;
            if (!payload.completed && !payload.automatic) return;
            const settings = getSettings();
            if (!settings.enabled || !settings.autoRunAfterTurn) return;
            scheduleAutoDirector?.();
        };
        if (typeof ctx?.eventSource?.on === 'function') {
            ctx.eventSource.on('st-auto-rewrite:settled', runAfterRewrite);
        } else if (typeof window !== 'undefined') {
            window.addEventListener('st-auto-rewrite:settled', event => runAfterRewrite(event.detail));
        }
    },
});
