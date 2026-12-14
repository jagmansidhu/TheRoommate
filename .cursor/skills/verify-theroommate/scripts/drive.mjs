#!/usr/bin/env node
// Headless Chromium driver for the feature recipes, for when the Cursor IDE browser
// tools are not available. Speaks the DevTools protocol over Node's built-in WebSocket.
//
// Usage:
//   node drive.mjs --out <artifact-dir> [--web http://localhost:3100] step [step ...]
// Steps (run in order, stop at the first failure):
//   goto:/path            open a path on the web URL
//   click:Label           click the button or link whose text or aria-label is exactly Label
//   fill:Label=value      type into the input whose <label> text is Label
//   upload:Label=path     pick a local file in the file input whose <label> text is Label
//   check:Text            click the checkbox in the row (up to 3 parents) whose text includes Text
//   checked:Text          fail unless that checkbox is checked
//   wait:Text             wait up to 10 s for Text to appear on the page
//   absent:Text           fail if Text is on the page
//   url:/path             fail unless location.pathname + search equals /path
//   snap:name             save <out>/name.png and <out>/name.aria.txt (accessibility tree)
// Native confirm() dialogs are accepted.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
let out = null;
let web = 'http://localhost:3100';
const steps = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') out = args[++i];
    else if (args[i] === '--web') web = args[++i];
    else steps.push(args[i]);
}
if (!out || steps.length === 0) {
    console.error('usage: drive.mjs --out <dir> [--web url] step...');
    process.exit(2);
}
mkdirSync(out, { recursive: true });

const browserBin = process.env.CHROME_BIN || 'chromium-browser';
// Snap-packaged Chromium can only write under ~/snap/chromium, not /tmp or dot-dirs in $HOME.
const snapDir = join(process.env.HOME || '', 'snap', 'chromium', 'common');
const profileBase = process.env.CHROME_PROFILE_BASE || (existsSync(snapDir) ? snapDir : tmpdir());
const profile = mkdtempSync(join(profileBase, 'verify-theroommate-'));
const chrome = spawn(browserBin, [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,900', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chromium did not start')), 20000);
    chrome.stderr.on('data', (chunk) => {
        buf += chunk;
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    chrome.on('exit', (code) => reject(new Error(`Chromium exited (${code}): ${buf.slice(-500)}`)));
});

const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 0;
const pending = new Map();
let sessionId = null;
ws.onmessage = (msg) => {
    const data = JSON.parse(msg.data);
    if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message)); else resolve(data.result);
    } else if (data.method === 'Page.javascriptDialogOpening') {
        send('Page.handleJavaScriptDialog', { accept: true });
    }
};
const send = (method, params = {}, useSession = true) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    const payload = { id, method, params };
    if (useSession && sessionId) payload.sessionId = sessionId;
    ws.send(JSON.stringify(payload));
});

const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, false);
({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }, false));
await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || 'evaluate failed');
    return res.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// textContent, not innerText: innerText applies CSS text-transform (uppercase buttons).
const pageText = () => evaluate('document.body ? document.body.textContent : ""');

const waitFor = async (text, ms = 10000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if ((await pageText()).includes(text)) return;
        await sleep(200);
    }
    throw new Error(`timed out waiting for "${text}"`);
};

const axDump = async () => {
    const { nodes } = await send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const lines = [];
    const walk = (node, depth) => {
        const role = node.role?.value;
        const name = node.name?.value;
        const skip = node.ignored || role === 'none' || role === 'generic' || (role === 'StaticText' && !name);
        if (!skip && role !== 'InlineTextBox') lines.push(`${'  '.repeat(depth)}- ${role}${name ? ` "${name}"` : ''}`);
        (node.childIds || []).forEach((id) => byId.get(id) && walk(byId.get(id), skip ? depth : depth + 1));
    };
    walk(nodes[0], 0);
    return lines.join('\n');
};

const js = JSON.stringify;
let failed = null;
try {
    for (const step of steps) {
        const sep = step.indexOf(':');
        const op = step.slice(0, sep);
        const arg = step.slice(sep + 1);
        console.log(`> ${step}`);
        if (op === 'goto') {
            await send('Page.navigate', { url: new URL(arg, web).toString() });
            await sleep(300);
            for (let i = 0; i < 50 && (await evaluate('document.readyState')) !== 'complete'; i++) await sleep(200);
            await sleep(500);
        } else if (op === 'click') {
            const ok = await evaluate(`(() => {
                const want = ${js(arg)};
                const els = [...document.querySelectorAll('button, a, [role="button"]')];
                const el = els.find(e => e.textContent.trim() === want || e.getAttribute('aria-label') === want);
                if (!el) return false;
                el.click();
                return true;
            })()`);
            if (!ok) throw new Error(`no button or link named "${arg}"`);
            await sleep(500);
        } else if (op === 'fill') {
            const eq = arg.indexOf('=');
            const label = arg.slice(0, eq);
            const value = arg.slice(eq + 1);
            const ok = await evaluate(`(() => {
                const want = ${js(label)};
                const lab = [...document.querySelectorAll('label')].find(l => l.textContent.trim().replace(/\\s*\\*$/, '') === want);
                const input = lab && (lab.htmlFor ? document.getElementById(lab.htmlFor) : lab.querySelector('input, textarea, select'));
                if (!input) return false;
                const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, ${js(value)});
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            })()`);
            if (!ok) throw new Error(`no input labelled "${label}"`);
        } else if (op === 'upload') {
            const eq = arg.indexOf('=');
            const label = arg.slice(0, eq);
            const file = resolve(arg.slice(eq + 1));
            if (!existsSync(file)) throw new Error(`no file at ${file}`);
            const ok = await evaluate(`(() => {
                const want = ${js(label)};
                const lab = [...document.querySelectorAll('label')].find(l => l.textContent.trim() === want);
                const input = lab && (lab.htmlFor ? document.getElementById(lab.htmlFor) : lab.querySelector('input'));
                if (!input || input.type !== 'file') return false;
                input.setAttribute('data-drive-upload', '1');
                return true;
            })()`);
            if (!ok) throw new Error(`no file input labelled "${label}"`);
            const { root } = await send('DOM.getDocument', { depth: 0 });
            const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-drive-upload="1"]' });
            await send('DOM.setFileInputFiles', { nodeId, files: [file] });
            await evaluate(`document.querySelector('[data-drive-upload="1"]').removeAttribute('data-drive-upload')`);
            await sleep(300);
        } else if (op === 'check') {
            const ok = await evaluate(`(() => {
                const want = ${js(arg)};
                const box = [...document.querySelectorAll('input[type="checkbox"]')].find(b => {
                    let el = b;
                    for (let i = 0; i < 3 && el; i++) { el = el.parentElement; if (el && el.textContent.includes(want)) return true; }
                    return (b.getAttribute('aria-label') || '').includes(want);
                });
                if (!box) return false;
                box.click();
                return true;
            })()`);
            if (!ok) throw new Error(`no checkbox for "${arg}"`);
            await sleep(500);
        } else if (op === 'checked') {
            const state = await evaluate(`(() => {
                const want = ${js(arg)};
                const box = [...document.querySelectorAll('input[type="checkbox"]')].find(b => {
                    let el = b;
                    for (let i = 0; i < 3 && el; i++) { el = el.parentElement; if (el && el.textContent.includes(want)) return true; }
                    return (b.getAttribute('aria-label') || '').includes(want);
                });
                return box ? box.checked : null;
            })()`);
            if (state !== true) throw new Error(`checkbox for "${arg}" is ${state === null ? 'missing' : 'not checked'}`);
        } else if (op === 'wait') {
            await waitFor(arg);
        } else if (op === 'absent') {
            if ((await pageText()).includes(arg)) throw new Error(`"${arg}" is on the page`);
        } else if (op === 'url') {
            const here = await evaluate('location.pathname + location.search');
            if (here !== arg) throw new Error(`url is ${here}, expected ${arg}`);
        } else if (op === 'snap') {
            const { data } = await send('Page.captureScreenshot', { format: 'png' });
            writeFileSync(join(out, `${arg}.png`), Buffer.from(data, 'base64'));
            writeFileSync(join(out, `${arg}.aria.txt`), `${await axDump()}\n`);
        } else {
            throw new Error(`unknown step "${op}"`);
        }
    }
} catch (err) {
    failed = err;
    try {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(out, 'failure.png'), Buffer.from(data, 'base64'));
    } catch { /* best effort */ }
}

ws.close();
chrome.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });
if (failed) {
    console.error(`drive: FAILED: ${failed.message}`);
    process.exit(1);
}
console.log('drive: ok');
