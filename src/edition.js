// Installation identity and optional integration hooks. The standard build is standalone.
export const edition = Object.freeze({
    settingsKey: 'st_gm_director_public',
    ui: 'st-gmdp',
    apiName: 'STGMDirectorPublicAPI',
    interceptor: 'stGmDirectorPublicInterceptor',
    runtime: 'st.gm-director-public.runtime',
    updates: true,
});
