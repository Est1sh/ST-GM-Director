import assert from 'node:assert/strict';
import test from 'node:test';
import { executeChapterArchitectRun as run } from '../src/architect-runner.js';
import { listBlueprints } from '../src/state-store.js';

function fixture() {
    const calls = [];
    return {
        ctx: {
            chatId: 'original',
            chatMetadata: {},
            chat: [
                { is_user: false, mes: 'opening' },
                { is_user: true, mes: 'earlier' },
                { is_user: false, mes: 'reply' },
                { is_user: true, mes: 'current' },
                { is_user: false, mes: 'reroll' },
            ],
        },
        type: 'regenerate',
        cfg: {
            enabled: true, chapterArchitectEnabled: true, applyStRegex: false,
            includeCharacterWorldbook: false, activeProfileId: 'p',
            apiProfiles: [{ id: 'p', model: 'test', apiUrl: 'https://example.invalid' }],
        },
        calls,
        callApiFn: async (_, messages) => {
            calls.push(messages);
            return { parsed: { blueprintText: `result-${calls.length}` } };
        },
    };
}

test('adaptive compares earlier history and expanded messages; explicit reuse stays independent', async () => {
    const opts = fixture();
    assert.equal((await run(opts)).status, 'saved');
    opts.ctx.chat.at(-1).mes = 'other reroll';
    assert.equal((await run(opts)).status, 'reused');
    opts.ctx.chat[1].mes = 'changed';
    assert.equal((await run(opts)).status, 'saved');
    opts.expandMacrosFn = text => `${text} (updated)`;
    assert.equal((await run(opts)).status, 'saved');
    opts.cfg.architectRegenMode = 'reuse';
    opts.expandMacrosFn = null;
    assert.equal((await run(opts)).status, 'reused');
    assert.equal(opts.calls.length, 3);
});

test('runner applies the configured prompt regex to the current user turn', async () => {
    const opts = fixture();
    opts.cfg.applyStRegex = true;
    opts.regexEngine = { getRegexedString: text => text.replace('current', 'cleaned') };
    assert.equal((await run(opts)).status, 'saved');
    assert.ok(opts.calls[0].findLast(message => message.role === 'user').content.endsWith('cleaned'));
    opts.cfg.applyStRegex = false;
    assert.equal((await run(opts)).status, 'saved');
    assert.ok(opts.calls[1].findLast(message => message.role === 'user').content.endsWith('current'));
});

test('runner forwards the configured blueprint retry count', async () => {
    const opts = fixture();
    opts.cfg.architectRetryCount = 2;
    let apiConfig;
    opts.callApiFn = async config => {
        apiConfig = config;
        return { parsed: { blueprintText: 'ready' } };
    };
    assert.equal((await run(opts)).status, 'saved');
    assert.equal(apiConfig.autoRetryCount, 2);
});

test('edited user turn never saves a late result', async () => {
    const opts = fixture();
    const send = opts.callApiFn;
    opts.callApiFn = async (...args) => {
        opts.ctx.chat[3].mes = 'edited';
        return send(...args);
    };
    assert.equal((await run(opts)).reason, 'turn_changed');
    assert.deepEqual(listBlueprints(opts.ctx.chatMetadata), []);
});

test('pre-cancelled reuse skips even when the previous blueprint matches', async () => {
    const opts = fixture();
    assert.equal((await run(opts)).status, 'saved');
    opts.cfg.architectRegenMode = 'reuse';
    const ctrl = new AbortController();
    ctrl.abort();
    assert.equal((await run({ ...opts, signal: ctrl.signal })).status, 'aborted');
    assert.equal(opts.calls.length, 1);
});

test('changing chat during worldbook lookup stops before API and UI callbacks', async () => {
    const opts = fixture();
    let active = opts.ctx.chatId;
    opts.cfg.extraWorldbookNames = ['book'];
    opts.loadWorldInfoFn = async () => {
        active = 'other';
        return { entries: {} };
    };
    opts.getLiveChatId = () => active;
    opts.onStart = opts.onSkipped = () => assert.fail('stale UI callback');
    assert.equal((await run(opts)).reason, 'chat_changed');
    assert.equal(opts.calls.length, 0);
});

test('abort releases a blocked worldbook lookup without waiting or starting an API call', async () => {
    const opts = fixture();
    const ctrl = new AbortController();
    opts.signal = ctrl.signal;
    opts.cfg.extraWorldbookNames = ['book'];
    let release;
    opts.loadWorldInfoFn = () => new Promise(resolve => {
        release = resolve;
        ctrl.abort();
    });
    const timer = setTimeout(() => release?.({ entries: {} }), 300);
    try {
        assert.equal((await run(opts)).status, 'aborted');
        assert.equal(opts.calls.length, 0);
    } finally {
        clearTimeout(timer);
        release?.({ entries: {} });
    }
});
