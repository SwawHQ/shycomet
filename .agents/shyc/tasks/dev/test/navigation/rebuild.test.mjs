import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import {toolExecutable} from '../../../_shared/tools/operations.mjs';
import {extractElementText,extractStartTags,extractTagAttribute} from '../../../_shared/html/markup.mjs';
import {readNavigationResource} from '../../../_shared/html/breadcrumb.mjs';
import {listenOnLoopback} from '../../../check/browser/_shared/server.mjs';

import {referenceSiteEnvironment,fixtureSiteMounts,directoryPage} from '../fixtures/site.mjs';

const root = process.cwd();
const temporaryRoot=path.join(os.tmpdir(),'swaw/shycomet/nav-rebuild');
await fs.mkdir(temporaryRoot,{recursive:true});
const work = await fs.mkdtemp(path.join(temporaryRoot, 'run-'));

try {
    const relative = (value) => path.relative(root, value).replaceAll('\\', '/');
    const overlay = path.join(work, 'content');
    await fs.mkdir(path.join(overlay, 'd'), { recursive: true });
    const locales = [['', ''], ['.zh', '/zh'], ['.ar', '/ar']];
    for (const [suffix] of locales) {
        await fs.writeFile(path.join(overlay, `d/_index${suffix}.md`), directoryPage('Before rename', '', 'icon: appearance-light'));
        await fs.writeFile(path.join(overlay, `d/path-rebuild-probe${suffix}.md`),
            '---\ntitle: Path rebuild probe\nurl: d/shycomet-path-rebuild-probe/\ndate: 2026-01-01\n---\nSynthetic article for the ancestor title contract.\n');
    }
    const config = path.join(work, 'overlay.toml');
    await fs.writeFile(config, `[[module.mounts]]\nsource = "${relative(overlay)}"\ntarget = "content"\n[[module.mounts]]\nsource = "content"\ntarget = "content"\n`+fixtureSiteMounts);
    const portProbe = net.createServer();
    await listenOnLoopback(portProbe);
    const port = portProbe.address().port;
    await new Promise((resolve, reject) => portProbe.close((error) => error ? reject(error) : resolve()));
    const base = `http://127.0.0.1:${port}`;
    const env = {...referenceSiteEnvironment(work), HUGO_SHYC_SEARCH_SESSION:'preview-test'};
    const server = spawn(toolExecutable('hugo'), ['--noBuildLock',
        'server', '--config', `hugo.toml,${relative(config)}`, '--bind', '127.0.0.1',
        '--port', String(port), '--baseURL', base, '--disableLiveReload',
        '--enableGitInfo=false', '--destination', relative(path.join(work, 'public')),
    ], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let logs = '';
    let launchError;
    server.on('error', (error) => { launchError = error; });
    server.stdout.on('data', (chunk) => { logs += chunk; });
    server.stderr.on('data', (chunk) => { logs += chunk; });
    async function html(url) {
        const response = await fetch(base + url, {
            signal: AbortSignal.timeout(2000), headers: { Connection: 'close' },
        });
        assert.equal(response.status, 200, url);
        return response.text();
    }
    async function until(check) {
        const deadline = Date.now() + 20000;
        let lastError;
        while (Date.now() < deadline) {
            if (launchError) throw launchError;
            if (server.exitCode !== null) throw new Error(logs);
            try { if (await check()) return; } catch (error) { lastError = error; }
            await delay(200);
        }
        throw new Error(`Preview did not reach expected state. ${lastError || ''}\n${logs}`);
    }
    function directoryLabel(document) {
        const row = document.match(/<nav class="document-meta__row document-meta__row--breadcrumb"[\s\S]*?<\/nav>/)?.[0];
        const link = row?.match(/<a\b[^>]*href="(?:\/zh|\/ar)?\/d\/"[^>]*>[\s\S]*?<\/a>/)?.[0] || '';
        return extractElementText(link, 'a');
    }
    function checkRootLink(document, prefix, title, icon, current) {
        const nav = document.match(/<nav\b[^>]*data-root-navigation[^>]*>[\s\S]*?<\/nav>/)?.[0] || '';
        const link = [...nav.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)]
            .find(([tag]) => extractTagAttribute(tag, 'data-root-href') === prefix + '/d/')?.[0] || '';
        assert.equal(extractTagAttribute(link, 'aria-current'), current ? 'page' : '');
        assert.equal(extractElementText(link, 'a'), title);
        assert.ok(link.includes('#icon-' + icon));
        assert.ok(document.includes('<symbol id="icon-' + icon + '"'));
    }
    async function columnLabel(document) {
        const body=extractStartTags(document,'html')[0],navigation=JSON.parse(extractTagAttribute(body,'data-navigation'));
        return readNavigationResource(await html(navigation.resources+navigation.columns['/d/']+'.json')).label;
    }
    try {
        await until(async () => (await html('/zh/d/')).includes('Before rename'));
        assert.equal(JSON.parse(await html('/site/search-index.json')).previewSession, env.HUGO_SHYC_SEARCH_SESSION);
        for (const [, prefix] of locales) {
            const document=await html(`${prefix}/d/shycomet-path-rebuild-probe/`);
            checkRootLink(document, prefix, 'Before rename', 'appearance-light', true);
            checkRootLink(await html(prefix + '/search/'), prefix, 'Before rename', 'appearance-light', false);
            assert.equal(directoryLabel(document), 'Before rename');
            assert.equal(await columnLabel(document), 'Before rename');
        }
        for (const [suffix] of locales) {
            await fs.writeFile(path.join(overlay, `d/_index${suffix}.md`), directoryPage('After rename', '', 'icon: appearance-dark'));
        }
        for (const [, prefix] of locales) {
            await until(async () => {
                const document = await html(`${prefix}/d/shycomet-path-rebuild-probe/`);
                checkRootLink(document, prefix, 'After rename', 'appearance-dark', true);
                const search = await html(prefix + '/search/');
                checkRootLink(search, prefix, 'After rename', 'appearance-dark', false);
                assert.ok(!search.includes('<symbol id="icon-appearance-light"'), prefix + '/search/ retained the former menu icon');
                assert.equal(directoryLabel(document), 'After rename');
                return await columnLabel(document) === 'After rename';
            });
        }
        // The heading and aside share a model during one render. Rebuilding
        // with a different slot selection must replace the previous controls.
        const article = path.join(overlay, 'd/path-rebuild-probe.md');
        const original = await fs.readFile(article, 'utf8');
        for (const slots of ['breadcrumb', 'meta', 'breadcrumb, meta']) {
            await fs.writeFile(article, original.replace('\n---\n', '\nparams: {slots: [' + slots + ']}\n---\n'));
            await until(async () => {
                const document = await html('/d/shycomet-path-rebuild-probe/');
                const meta = slots.includes('meta');
                assert.equal(document.includes('id="document-aside-toggle"'), meta);
                assert.equal(document.includes('id="document-aside"'), meta);
                assert.equal(document.includes('"BlogPosting"'), meta);
                assert.equal(document.includes('data-has-breadcrumb-columns='), slots.includes('breadcrumb'));
                if (meta) assert.equal(directoryLabel(document), 'After rename');
                return true;
            });
        }
        console.log('PASS incremental rebuilds refresh root links, icons, metadata and columns in all three languages.');
    } finally {
        if (server.exitCode === null && server.pid) {
            const exited = new Promise((resolve) => server.once('exit', resolve));
            if (process.platform === 'win32') {
                // Package-manager launchers may spawn a separate Hugo executable.
                const stopped = spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], { windowsHide: true });
                assert.equal(stopped.status, 0, String(stopped.stderr || stopped.error || 'Could not stop test Hugo process tree.'));
            } else {
                server.kill();
            }
            await exited;
        }
    }
} finally {
    await fs.rm(work,{recursive:true,force:true});
}
