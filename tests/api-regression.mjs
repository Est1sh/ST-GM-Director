import assert from 'node:assert/strict';
import test from 'node:test';
import { callDirectorWithRetry, readSseDirectorStream, testDirectorConnection } from '../src/director-api.js';

const config = { apiUrl: 'https://example.invalid/v1', model: 'offline', autoRetryCount: 0 };
const messages = [{ role: 'user', content: 'test' }];

test('SSE handles heartbeats, split UTF-8 and DONE without waiting for socket close', async () => {
    let cancelled = false;
    const bytes = new TextEncoder().encode(': keepalive\r\n\r\ndata:\r\n\r\ndata: {"choices":[{"delta":{"content":"完成"},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]\r\n\r\ndata: {"error":"late frame"}\n\n');
    const body = new ReadableStream({
        start(controller) {
            const cut = bytes.indexOf(0xe5) + 1;
            controller.enqueue(bytes.slice(0, cut));
            controller.enqueue(bytes.slice(cut));
        },
        cancel() { cancelled = true; },
    });
    const result = await readSseDirectorStream({ body });
    assert.deepEqual(result, { content: '完成', reasoning: '', finishReason: 'stop' });
    assert.ok(cancelled && !body.locked);
});

test('connection check rejects HTML gateways and empty 200 responses', async () => {
    for (const body of ['<html>login required</html>', '{}', '']) {
        await assert.rejects(testDirectorConnection(config, { fetchImpl: async () => new Response(body) }));
    }
});

test('buffered WebView replies handle SSE and JSON even without a stream reader', async () => {
    const data = '{"choices":[{"message":{"content":"OK"}}]}';
    for (const body of [data, `data: ${data}\r\rdata: [DONE]`]) {
        const reply = await testDirectorConnection(config, {
            fetchImpl: async () => ({
                ok: true, headers: { get: () => 'text/event-stream' },
                body: {}, text: async () => body,
            }),
        });
        assert.equal(reply.replyPreview, 'OK');
    }
});

test('mislabelled SSE response still separates reasoning from final content', async () => {
    const finalXml = '<rebuild_verdict>KEEP_EVOLVE</rebuild_verdict><appeal_score>8</appeal_score>';
    const body = [
        `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: '先检查剧情因果。' }, finish_reason: null }] })}`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: finalXml }, finish_reason: null }] })}`,
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}`,
        'data: [DONE]',
    ].join('\n\n');
    const result = await callDirectorWithRetry({ ...config, stream: true }, messages, {
        fetchImpl: async () => new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } }),
    });
    assert.equal(result.rawContent, finalXml);
    assert.equal(result.rawReasoning, '先检查剧情因果。');
});

test('aborting while reading a JSON body cannot yield a successful result', async () => {
    const ctrl = new AbortController();
    await assert.rejects(callDirectorWithRetry(config, messages, {
        signal: ctrl.signal,
        fetchImpl: async () => ({
            ok: true,
            async text() {
                ctrl.abort();
                throw new Error('interrupted');
            },
        }),
    }), /已取消/);
});

test('skip interrupts backoff without another request', async () => {
    const ctrl = new AbortController();
    let calls = 0;
    const run = callDirectorWithRetry({ ...config, autoRetryCount: 1 }, messages, {
        signal: ctrl.signal, baseDelayMs: 400,
        onRetry: () => queueMicrotask(() => ctrl.abort()),
        fetchImpl: async () => { calls++; return new Response('busy', { status: 503 }); },
    });
    const nextTask = new Promise(resolve => setImmediate(() => resolve('blocked')));
    assert.equal(await Promise.race([run.catch(err => err.message), nextTask]), '请求已取消');
    assert.equal(calls, 1);
});

test('retry still accepts valid non-stream JSON from a streaming request', async () => {
    let calls = 0;
    const result = await callDirectorWithRetry({ ...config, autoRetryCount: 1 }, messages, {
        baseDelayMs: 1,
        fetchImpl: async () => ++calls === 1 ? new Response('busy', { status: 503 })
            : new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] })),
    });
    assert.equal(result.rawContent, 'OK');
    assert.equal(result.attempts, 2);
});

test('validation failures retry with protocol-specific correction feedback', async () => {
    let calls = 0;
    let retryMessages = null;
    const result = await callDirectorWithRetry({ ...config, autoRetryCount: 1 }, messages, {
        baseDelayMs: 1,
        sleepFn: async () => {},
        fetchImpl: async () => {
            calls++;
            return new Response(JSON.stringify({ choices: [{ message: { content: 'candidate' } }] }));
        },
        validateAndParse: content => {
            if (calls === 1) {
                const error = new Error('required JSON field missing');
                error.isValidationError = true;
                error.issues = ['missing field: score'];
                throw error;
            }
            return `accepted:${content}`;
        },
        onBuildRetryMessages: (_base, error, attempt) => {
            retryMessages = { issue: error.issues[0], attempt };
            return [{ role: 'system', content: 'Return the required JSON fields.' }];
        },
    });
    assert.equal(result.parsed, 'accepted:candidate');
    assert.equal(result.attempts, 2);
    assert.deepEqual(retryMessages, { issue: 'missing field: score', attempt: 1 });
});
